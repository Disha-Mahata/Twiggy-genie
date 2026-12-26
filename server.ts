import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from './src/db/index.ts';
import {
  addresses,
  conversations,
  datasetMeta,
  dishes,
  evalIntents,
  evalRuns,
  groupOrderItems,
  groupOrderMembers,
  groupOrders,
  restaurants,
  userPreferences,
  users,
} from './src/db/schema.ts';
import { ensureDemoDataSeeded, importDatasetPayload } from './src/db/seed.ts';
import { CITY_COORDINATES, type DietPreference } from './src/lib/domain.ts';
import {
  createIsolatedEvalUser,
  createSessionToken,
  ensureUserDefaults,
  hashPassword,
  optionalAuth,
  requireAuth,
  revokeSessionToken,
  verifyBearerToken,
  verifyPassword,
  type AuthRequest,
} from './src/server/auth.ts';
import {
  addToCart,
  advanceSimulatedOrderStatus,
  applyVoucherToCart,
  cancelOrder,
  clearCart,
  getMenu,
  getTasteMemory,
  getUserContext,
  getVouchersWithRedemptions,
  listOrders,
  placeOrder,
  previewOrder,
  removeLastCartItem,
  searchDishes,
  searchRestaurants,
  trackOrder,
  updateCartItem,
  viewCart,
} from './src/server/commerce.ts';
import { handleMcpRequest } from './src/server/mcp.ts';
import { runGenieChatTurn } from './src/server/agent.ts';
import { runAutomatedEvaluation } from './src/server/evaluator.ts';
import { orderEvents, type OrderUpdateEvent } from './src/server/events.ts';

dotenv.config();

const app = express();
app.use(express.json({ limit: '15mb' }));

// Lazy one-time demo seed on first API or MCP request (no eager startup DB probe)
app.use(['/api', '/mcp'], async (_req, _res, next) => {
  try {
    await ensureDemoDataSeeded();
  } catch (err) {
    console.error('Seed check skipped due to DB error:', err);
  }
  next();
});

// ---------------------------------------------------------------------------
// Health & Metadata
// ---------------------------------------------------------------------------
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'Twiggy Genie API',
    mcpEndpoint: '/mcp',
    evalTokenEndpoint: '/api/eval/token',
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
  });
});

app.get('/api/meta', async (_req, res) => {
  try {
    const [{ restCount }] = await db.select({ restCount: sql<number>`count(*)::int` }).from(restaurants);
    const [{ dishCount }] = await db.select({ dishCount: sql<number>`count(*)::int` }).from(dishes);
    const [{ demoCount }] = await db
      .select({ demoCount: sql<number>`count(*)::int` })
      .from(restaurants)
      .where(eq(restaurants.isDemo, true));
    const [{ intentCount }] = await db.select({ intentCount: sql<number>`count(*)::int` }).from(evalIntents);
    const [meta] = await db.select().from(datasetMeta).where(eq(datasetMeta.key, 'active_dataset')).limit(1);

    res.json({
      restaurantsCount: restCount,
      dishesCount: dishCount,
      intentsCount: intentCount,
      isDemoCatalog: demoCount > 0,
      datasetMeta: meta?.valueJson ?? null,
      cities: Object.keys(CITY_COORDINATES),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  } catch (err) {
    console.error('Meta error:', err);
    res.status(500).json({ error: 'Failed to load catalog metadata' });
  }
});

// ---------------------------------------------------------------------------
// Mandatory Competition Eval Token Endpoint
// ---------------------------------------------------------------------------
const EvalTokenSchema = z.object({
  diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']),
  allergens: z.array(z.string()).default([]),
  city: z.string().default('Hyderabad'),
  budget: z.coerce.number().int().positive().max(50000).default(500),
});

app.post('/api/eval/token', async (req, res) => {
  const parsed = EvalTokenSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid eval token payload', issues: parsed.error.issues });
    return;
  }
  try {
    const created = await createIsolatedEvalUser(parsed.data);
    res.status(201).json(created);
  } catch (err) {
    console.error('Eval token error:', err);
    res.status(500).json({ error: 'Failed to create isolated eval token' });
  }
});

// ---------------------------------------------------------------------------
// Remote MCP Server (Streamable HTTP) at /mcp
// ---------------------------------------------------------------------------
app.all('/mcp', async (req, res) => {
  await handleMcpRequest(req, res);
});

// ---------------------------------------------------------------------------
// Authentication Routes (Email/Password + Firebase Google ID Token sync)
// ---------------------------------------------------------------------------
const SignupSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email(),
  password: z.string().min(6).max(128),
  city: z.string().optional().default('Hyderabad'),
  diet: z.enum(['veg', 'nonveg', 'jain', 'eggetarian']).optional().default('veg'),
});

app.post('/api/auth/signup', async (req, res) => {
  const parsed = SignupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid signup input' });
    return;
  }
  const email = parsed.data.email.toLowerCase().trim();
  try {
    const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (existing.length > 0) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    const uid = `usr_${crypto.randomBytes(8).toString('hex')}`;
    const [created] = await db
      .insert(users)
      .values({
        uid,
        email,
        name: parsed.data.name.trim(),
        passwordHash: hashPassword(parsed.data.password),
        authProvider: 'email',
        isEvalUser: false,
        isAdmin: false,
        onboardingComplete: false,
      })
      .returning();

    await ensureUserDefaults(created.id, parsed.data.city, parsed.data.diet);
    const token = await createSessionToken(created.id, 'web');
    const ctx = await getUserContext(created.id);

    res.status(201).json({
      token,
      user: {
        id: created.id,
        uid: created.uid,
        email: created.email,
        name: created.name,
        authProvider: created.authProvider,
        onboardingComplete: created.onboardingComplete,
      },
      preferences: ctx.prefs,
      addresses: ctx.addresses,
    });
  } catch (err) {
    console.error('Signup error:', err);
    res.status(500).json({ error: 'Signup failed. Please try again.' });
  }
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

app.post('/api/auth/login', async (req, res) => {
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid email and password.' });
    return;
  }
  const email = parsed.data.email.toLowerCase().trim();
  try {
    const [u] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!u || !verifyPassword(parsed.data.password, u.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    await ensureUserDefaults(u.id);
    const token = await createSessionToken(u.id, 'web');
    const ctx = await getUserContext(u.id);
    res.json({
      token,
      user: {
        id: u.id,
        uid: u.uid,
        email: u.email,
        name: u.name,
        authProvider: u.authProvider,
        onboardingComplete: u.onboardingComplete,
      },
      preferences: ctx.prefs,
      addresses: ctx.addresses,
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed. Please try again.' });
  }
});

app.post('/api/auth/logout', async (req, res) => {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    const token = header.slice('Bearer '.length).trim();
    if (token.startsWith('tg_')) {
      await revokeSessionToken(token);
    }
  }
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res) => {
  const u = req.authUser!;
  const ctx = await getUserContext(u.id);
  res.json({
    user: u,
    preferences: ctx.prefs,
    addresses: ctx.addresses,
  });
});

// Mint a dedicated MCP Bearer token for the authenticated user (useful for Inspector/Cursor/Claude Desktop)
app.post('/api/auth/mcp-token', requireAuth, async (req: AuthRequest, res) => {
  try {
    const token = await createSessionToken(req.authUser!.id, 'mcp_personal', 168);
    res.json({ token, expiresInHours: 168 });
  } catch (err) {
    console.error('MCP token mint error:', err);
    res.status(500).json({ error: 'Failed to generate MCP token' });
  }
});

// ---------------------------------------------------------------------------
// Profile, Preferences & Addresses
// ---------------------------------------------------------------------------
const PreferencesUpdateSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  diet: z.enum(['veg', 'nonveg', 'jain', 'eggetarian']).optional(),
  allergens: z.array(z.string()).optional(),
  defaultBudgetInr: z.coerce.number().int().min(100).max(50000).optional(),
  city: z.string().optional(),
  preferredSpice: z.enum(['mild', 'medium', 'spicy']).optional(),
  favoriteCuisines: z.array(z.string()).optional(),
  tasteNotes: z.string().max(400).optional(),
  onboardingComplete: z.boolean().optional(),
});

app.put('/api/profile', requireAuth, async (req: AuthRequest, res) => {
  const parsed = PreferencesUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid preferences input' });
    return;
  }
  const u = req.authUser!;
  try {
    await ensureUserDefaults(u.id);
    if (parsed.data.name !== undefined || parsed.data.onboardingComplete !== undefined) {
      await db
        .update(users)
        .set({
          ...(parsed.data.name ? { name: parsed.data.name.trim() } : {}),
          ...(parsed.data.onboardingComplete !== undefined
            ? { onboardingComplete: parsed.data.onboardingComplete }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(users.id, u.id));
    }
    const cleanAllergens = parsed.data.allergens?.map((a) => a.toLowerCase().trim()).filter(Boolean);
    await db
      .update(userPreferences)
      .set({
        ...(parsed.data.diet ? { diet: parsed.data.diet } : {}),
        ...(cleanAllergens !== undefined ? { allergens: cleanAllergens } : {}),
        ...(parsed.data.defaultBudgetInr !== undefined
          ? { defaultBudgetInr: parsed.data.defaultBudgetInr }
          : {}),
        ...(parsed.data.city && CITY_COORDINATES[parsed.data.city] ? { city: parsed.data.city } : {}),
        ...(parsed.data.preferredSpice ? { preferredSpice: parsed.data.preferredSpice } : {}),
        ...(parsed.data.favoriteCuisines !== undefined
          ? { favoriteCuisines: parsed.data.favoriteCuisines }
          : {}),
        ...(parsed.data.tasteNotes !== undefined ? { tasteNotes: parsed.data.tasteNotes } : {}),
        updatedAt: new Date(),
      })
      .where(eq(userPreferences.userId, u.id));

    const ctx = await getUserContext(u.id);
    const [freshUser] = await db.select().from(users).where(eq(users.id, u.id)).limit(1);
    res.json({
      user: {
        id: freshUser.id,
        uid: freshUser.uid,
        email: freshUser.email,
        name: freshUser.name,
        authProvider: freshUser.authProvider,
        onboardingComplete: freshUser.onboardingComplete,
      },
      preferences: ctx.prefs,
      addresses: ctx.addresses,
    });
  } catch (err) {
    console.error('Update profile error:', err);
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

const AddressSchema = z.object({
  label: z.string().min(1).max(40),
  line1: z.string().min(3).max(200),
  area: z.string().min(2).max(80),
  city: z.string().min(2).max(50),
  pincode: z.string().min(4).max(12),
  isDefault: z.boolean().optional().default(true),
});

app.post('/api/addresses', requireAuth, async (req: AuthRequest, res) => {
  const parsed = AddressSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please complete all address fields.' });
    return;
  }
  const u = req.authUser!;
  const coords = CITY_COORDINATES[parsed.data.city] ?? CITY_COORDINATES['Hyderabad'];
  if (parsed.data.isDefault) {
    await db.update(addresses).set({ isDefault: false }).where(eq(addresses.userId, u.id));
  }
  await db.insert(addresses).values({
    userId: u.id,
    label: parsed.data.label,
    line1: parsed.data.line1,
    area: parsed.data.area,
    city: parsed.data.city,
    pincode: parsed.data.pincode,
    lat: coords.lat,
    lng: coords.lng,
    isDefault: parsed.data.isDefault,
  });
  const ctx = await getUserContext(u.id);
  res.status(201).json({ addresses: ctx.addresses });
});

app.delete('/api/addresses/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    res.status(400).json({ error: 'Invalid address id' });
    return;
  }
  await db.delete(addresses).where(and(eq(addresses.id, id), eq(addresses.userId, req.authUser!.id)));
  const ctx = await getUserContext(req.authUser!.id);
  res.json({ addresses: ctx.addresses });
});

// ---------------------------------------------------------------------------
// Discovery APIs (Restaurants, Menus, Dishes)
// ---------------------------------------------------------------------------
app.get('/api/restaurants', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const results = await searchRestaurants(req.authUser?.id ?? null, {
      query: typeof req.query.q === 'string' ? req.query.q : undefined,
      city: typeof req.query.city === 'string' ? req.query.city : undefined,
      cuisine: typeof req.query.cuisine === 'string' ? req.query.cuisine : undefined,
      minRating: req.query.minRating ? Number(req.query.minRating) : undefined,
      maxPriceForTwo: req.query.maxPriceForTwo ? Number(req.query.maxPriceForTwo) : undefined,
      maxEtaMins: req.query.maxEtaMins ? Number(req.query.maxEtaMins) : undefined,
      openOnly: req.query.openOnly === 'true',
      jainOnly: req.query.jainOnly === 'true',
      diet: typeof req.query.diet === 'string' ? (req.query.diet as DietPreference) : undefined,
    });
    res.json({ restaurants: results });
  } catch (err) {
    console.error('Search restaurants error:', err);
    res.status(500).json({ error: 'Failed to search restaurants' });
  }
});

app.get('/api/restaurants/:id/menu', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const menu = await getMenu(req.authUser?.id ?? null, String(req.params.id));
    if (!menu) {
      res.status(404).json({ error: 'Restaurant not found' });
      return;
    }
    res.json(menu);
  } catch (err) {
    console.error('Get menu error:', err);
    res.status(500).json({ error: 'Failed to load menu' });
  }
});

app.get('/api/dishes', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const excludeAllergens =
      typeof req.query.excludeAllergens === 'string' && req.query.excludeAllergens.trim()
        ? req.query.excludeAllergens.split(',').map((s) => s.trim().toLowerCase())
        : undefined;
    const results = await searchDishes(req.authUser?.id ?? null, {
      query: typeof req.query.q === 'string' ? req.query.q : undefined,
      city: typeof req.query.city === 'string' ? req.query.city : undefined,
      cuisine: typeof req.query.cuisine === 'string' ? req.query.cuisine : undefined,
      diet: typeof req.query.diet === 'string' ? req.query.diet : undefined,
      jainOnly: req.query.jainOnly === 'true',
      spiceLevel: typeof req.query.spiceLevel === 'string' ? req.query.spiceLevel : undefined,
      maxPrice: req.query.maxPrice ? Number(req.query.maxPrice) : undefined,
      minRating: req.query.minRating ? Number(req.query.minRating) : undefined,
      maxEtaMins: req.query.maxEtaMins ? Number(req.query.maxEtaMins) : undefined,
      excludeAllergens,
      safeOnly: req.query.safeOnly === 'true',
    });
    res.json({ dishes: results });
  } catch (err) {
    console.error('Search dishes error:', err);
    res.status(500).json({ error: 'Failed to search dishes' });
  }
});

// ---------------------------------------------------------------------------
// Cart APIs
// ---------------------------------------------------------------------------
app.get('/api/cart', requireAuth, async (req: AuthRequest, res) => {
  const cart = await viewCart(req.authUser!.id);
  res.json(cart);
});

app.post('/api/cart/items', requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    dishId: z.string().min(1),
    quantity: z.coerce.number().int().min(1).max(20).optional().default(1),
    spicePreference: z.string().optional(),
    notes: z.string().max(240).optional(),
    acknowledgedUnknownAllergens: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid cart item payload' });
    return;
  }
  const result = await addToCart(req.authUser!.id, parsed.data);
  if (!result.ok) {
    res.status(422).json(result);
    return;
  }
  res.json(result);
});

app.patch('/api/cart/items/:id', requireAuth, async (req: AuthRequest, res) => {
  const itemId = Number(req.params.id);
  if (!Number.isFinite(itemId)) {
    res.status(400).json({ error: 'Invalid cart item ID' });
    return;
  }
  const result = await updateCartItem(req.authUser!.id, itemId, {
    quantity: req.body?.quantity !== undefined ? Number(req.body.quantity) : undefined,
    spicePreference: typeof req.body?.spicePreference === 'string' ? req.body.spicePreference : undefined,
    notes: typeof req.body?.notes === 'string' ? req.body.notes : undefined,
  });
  if (!result.ok) {
    res.status(404).json(result);
    return;
  }
  res.json(result);
});

app.post('/api/cart/remove-last', requireAuth, async (req: AuthRequest, res) => {
  const result = await removeLastCartItem(req.authUser!.id);
  res.json(result);
});

app.post('/api/cart/swap', requireAuth, async (req: AuthRequest, res) => {
  const cartItemId = Number(req.body?.cartItemId);
  const newDishId = String(req.body?.newDishId ?? '');
  if (!Number.isFinite(cartItemId) || !newDishId) {
    res.status(400).json({ error: 'cartItemId and newDishId are required' });
    return;
  }
  await updateCartItem(req.authUser!.id, cartItemId, { quantity: 0 });
  const added = await addToCart(req.authUser!.id, { dishId: newDishId, quantity: 1 });
  res.status(added.ok ? 200 : 422).json(added);
});

app.post('/api/cart/voucher', requireAuth, async (req: AuthRequest, res) => {
  const code = typeof req.body?.code === 'string' ? req.body.code : null;
  const cart = await applyVoucherToCart(req.authUser!.id, code);
  res.json(cart);
});

app.post('/api/cart/clear', requireAuth, async (req: AuthRequest, res) => {
  const cart = await clearCart(req.authUser!.id);
  res.json(cart);
});

// ---------------------------------------------------------------------------
// Order Preview, Confirmation, Placement, Tracking & SSE
// ---------------------------------------------------------------------------
app.post('/api/orders/preview', requireAuth, async (req: AuthRequest, res) => {
  const voucherCode = typeof req.body?.voucherCode === 'string' ? req.body.voucherCode : undefined;
  const result = await previewOrder(req.authUser!.id, voucherCode);
  if (!result.ok) {
    res.status(422).json(result);
    return;
  }
  res.json(result);
});

app.post('/api/orders/place', requireAuth, async (req: AuthRequest, res) => {
  const confirmationId = String(req.body?.confirmationId ?? '');
  const highValueApproved = Boolean(req.body?.highValueApproved);
  const result = await placeOrder(req.authUser!.id, { confirmationId, highValueApproved });
  if (!result.ok) {
    res.status(result.code === 'FORBIDDEN_CONFIRMATION' ? 403 : 422).json(result);
    return;
  }
  res.status(201).json(result);
});

app.get('/api/orders', requireAuth, async (req: AuthRequest, res) => {
  const rows = await listOrders(req.authUser!.id);
  res.json({ orders: rows });
});

app.get('/api/orders/:id', requireAuth, async (req: AuthRequest, res) => {
  const tracked = await trackOrder(req.authUser!.id, String(req.params.id));
  if (!tracked) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }
  res.json(tracked);
});

app.post('/api/orders/:id/cancel', requireAuth, async (req: AuthRequest, res) => {
  const reason = typeof req.body?.reason === 'string' ? req.body.reason : 'Cancelled by user';
  const result = await cancelOrder(req.authUser!.id, String(req.params.id), reason);
  if (!result.ok) {
    res.status(422).json(result);
    return;
  }
  res.json(result);
});

app.post('/api/orders/:id/simulate-next', requireAuth, async (req: AuthRequest, res) => {
  const result = await advanceSimulatedOrderStatus(req.authUser!.id, String(req.params.id));
  if (!result.ok) {
    res.status(404).json(result);
    return;
  }
  res.json(result);
});

// Server-Sent Events (SSE) for live order tracking updates
app.get('/api/orders/:id/stream', async (req, res) => {
  const token =
    typeof req.query.token === 'string'
      ? req.query.token
      : req.headers.authorization?.startsWith('Bearer ')
        ? req.headers.authorization.slice('Bearer '.length).trim()
        : '';
  const user = await verifyBearerToken(token);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  const orderId = String(req.params.id);
  const initial = await trackOrder(user.id, orderId);
  if (!initial) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write(`data: ${JSON.stringify({ orderId, status: initial.status, etaMinutes: initial.etaMinutes })}\n\n`);

  const onUpdate = (evt: OrderUpdateEvent) => {
    if (evt.userId === user.id) {
      res.write(`data: ${JSON.stringify(evt)}\n\n`);
    }
  };
  orderEvents.on(`order:${orderId}`, onUpdate);

  req.on('close', () => {
    orderEvents.off(`order:${orderId}`, onUpdate);
    res.end();
  });
});

// ---------------------------------------------------------------------------
// Vouchers & Taste Memory
// ---------------------------------------------------------------------------
app.get('/api/vouchers', requireAuth, async (req: AuthRequest, res) => {
  const data = await getVouchersWithRedemptions(req.authUser!.id);
  res.json(data);
});

app.get('/api/taste-memory', requireAuth, async (req: AuthRequest, res) => {
  const mem = await getTasteMemory(req.authUser!.id);
  res.json(mem);
});

// ---------------------------------------------------------------------------
// Genie AI Chat
// ---------------------------------------------------------------------------
app.get('/api/chat/conversations', requireAuth, async (req: AuthRequest, res) => {
  const rows = await db
    .select()
    .from(conversations)
    .where(eq(conversations.userId, req.authUser!.id))
    .orderBy(desc(conversations.updatedAt))
    .limit(10);
  res.json({ conversations: rows });
});

app.post('/api/chat', requireAuth, async (req: AuthRequest, res) => {
  const message = String(req.body?.message ?? '').trim();
  const language = req.body?.language === 'hinglish' ? 'hinglish' : 'en';
  const conversationId =
    typeof req.body?.conversationId === 'string' && req.body.conversationId
      ? req.body.conversationId
      : `conv_${crypto.randomBytes(6).toString('hex')}`;

  if (!message) {
    res.status(400).json({ error: 'Message cannot be empty.' });
    return;
  }

  try {
    const [existingConv] = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, conversationId), eq(conversations.userId, req.authUser!.id)))
      .limit(1);

    const turn = await runGenieChatTurn({
      userId: req.authUser!.id,
      message,
      previousInteractionId: existingConv?.previousInteractionId ?? null,
      language,
    });

    const history = Array.isArray(existingConv?.messagesJson) ? existingConv.messagesJson : [];
    const nextHistory = [
      ...history,
      { role: 'user', text: message, ts: new Date().toISOString() },
      {
        role: 'assistant',
        text: turn.reply,
        toolTraces: turn.toolTraces,
        orderPreview: turn.orderPreview,
        ts: new Date().toISOString(),
      },
    ];

    if (existingConv) {
      await db
        .update(conversations)
        .set({
          previousInteractionId: turn.interactionId ?? existingConv.previousInteractionId,
          messagesJson: nextHistory,
          updatedAt: new Date(),
        })
        .where(eq(conversations.id, existingConv.id));
    } else {
      await db.insert(conversations).values({
        id: conversationId,
        userId: req.authUser!.id,
        title: message.slice(0, 48),
        previousInteractionId: turn.interactionId ?? null,
        messagesJson: nextHistory,
      });
    }

    res.json({
      conversationId,
      reply: turn.reply,
      toolTraces: turn.toolTraces,
      cart: turn.cart,
      orderPreview: turn.orderPreview,
      model: turn.model,
    });
  } catch (err) {
    console.error('Genie chat error:', err);
    res.status(502).json({
      error:
        err instanceof Error
          ? err.message
          : 'Genie AI could not respond right now. Check GEMINI_API_KEY in Settings -> Secrets.',
    });
  }
});

// ---------------------------------------------------------------------------
// Group Ordering
// ---------------------------------------------------------------------------
async function hydrateGroupOrder(shareCode: string) {
  const [group] = await db.select().from(groupOrders).where(eq(groupOrders.shareCode, shareCode.toUpperCase())).limit(1);
  if (!group) return null;
  const members = await db.select().from(groupOrderMembers).where(eq(groupOrderMembers.groupOrderId, group.id));
  const items = await db.select().from(groupOrderItems).where(eq(groupOrderItems.groupOrderId, group.id));
  const rest = group.restaurantId
    ? (await db.select().from(restaurants).where(eq(restaurants.id, group.restaurantId)).limit(1))[0] ?? null
    : null;

  const subtotal = items.reduce((s, i) => s + i.unitPriceInr * i.quantity, 0);
  const perPerson = new Map<string, { userId: number; name: string; amountInr: number; itemsCount: number }>();
  for (const m of members) {
    perPerson.set(String(m.userId), { userId: m.userId, name: m.displayName, amountInr: 0, itemsCount: 0 });
  }
  for (const it of items) {
    const entry = perPerson.get(String(it.userId)) ?? {
      userId: it.userId,
      name: it.addedByName,
      amountInr: 0,
      itemsCount: 0,
    };
    entry.amountInr += it.unitPriceInr * it.quantity;
    entry.itemsCount += it.quantity;
    perPerson.set(String(it.userId), entry);
  }

  return {
    ...group,
    restaurant: rest,
    members,
    items,
    subtotalInr: subtotal,
    splitSummary: Array.from(perPerson.values()),
  };
}

app.get('/api/groups', requireAuth, async (req: AuthRequest, res) => {
  const memberships = await db
    .select({ groupOrderId: groupOrderMembers.groupOrderId })
    .from(groupOrderMembers)
    .where(eq(groupOrderMembers.userId, req.authUser!.id));
  const results = [];
  for (const m of memberships) {
    const [g] = await db.select().from(groupOrders).where(eq(groupOrders.id, m.groupOrderId)).limit(1);
    if (g) {
      const hydrated = await hydrateGroupOrder(g.shareCode);
      if (hydrated) results.push(hydrated);
    }
  }
  res.json({ groups: results });
});

app.post('/api/groups', requireAuth, async (req: AuthRequest, res) => {
  const title = String(req.body?.title ?? 'Team Lunch Order').trim().slice(0, 80);
  const restaurantId = typeof req.body?.restaurantId === 'string' ? req.body.restaurantId : 'demo_hyd_01';
  const id = `grp_${crypto.randomBytes(6).toString('hex')}`;
  const shareCode = crypto.randomBytes(3).toString('hex').toUpperCase();

  await db.insert(groupOrders).values({
    id,
    shareCode,
    hostUserId: req.authUser!.id,
    restaurantId,
    title,
    status: 'OPEN',
  });
  await db.insert(groupOrderMembers).values({
    groupOrderId: id,
    userId: req.authUser!.id,
    displayName: req.authUser!.name,
    role: 'host',
  });
  const hydrated = await hydrateGroupOrder(shareCode);
  res.status(201).json(hydrated);
});

app.post('/api/groups/join', requireAuth, async (req: AuthRequest, res) => {
  const shareCode = String(req.body?.shareCode ?? '').trim().toUpperCase();
  const [group] = await db.select().from(groupOrders).where(eq(groupOrders.shareCode, shareCode)).limit(1);
  if (!group) {
    res.status(404).json({ error: 'Group order code not found.' });
    return;
  }
  const existing = await db
    .select()
    .from(groupOrderMembers)
    .where(and(eq(groupOrderMembers.groupOrderId, group.id), eq(groupOrderMembers.userId, req.authUser!.id)))
    .limit(1);
  if (existing.length === 0) {
    await db.insert(groupOrderMembers).values({
      groupOrderId: group.id,
      userId: req.authUser!.id,
      displayName: req.authUser!.name,
      role: 'member',
    });
  }
  res.json(await hydrateGroupOrder(shareCode));
});

app.post('/api/groups/:shareCode/items', requireAuth, async (req: AuthRequest, res) => {
  const shareCode = String(req.params.shareCode).toUpperCase();
  const [group] = await db.select().from(groupOrders).where(eq(groupOrders.shareCode, shareCode)).limit(1);
  if (!group) {
    res.status(404).json({ error: 'Group not found' });
    return;
  }
  const membership = await db
    .select()
    .from(groupOrderMembers)
    .where(and(eq(groupOrderMembers.groupOrderId, group.id), eq(groupOrderMembers.userId, req.authUser!.id)))
    .limit(1);
  if (membership.length === 0) {
    res.status(403).json({ error: 'Join this group before adding items.' });
    return;
  }
  const dishId = String(req.body?.dishId ?? '');
  const qty = Math.max(1, Math.min(10, Number(req.body?.quantity ?? 1)));
  const [dish] = await db.select().from(dishes).where(eq(dishes.id, dishId)).limit(1);
  if (!dish) {
    res.status(404).json({ error: 'Dish not found' });
    return;
  }
  await db.insert(groupOrderItems).values({
    groupOrderId: group.id,
    userId: req.authUser!.id,
    dishId: dish.id,
    dishName: dish.name,
    unitPriceInr: dish.priceInr,
    quantity: qty,
    addedByName: req.authUser!.name,
    notes: String(req.body?.notes ?? '').slice(0, 140),
  });
  res.status(201).json(await hydrateGroupOrder(shareCode));
});

app.delete('/api/groups/:shareCode/items/:itemId', requireAuth, async (req: AuthRequest, res) => {
  const shareCode = String(req.params.shareCode).toUpperCase();
  const itemId = Number(req.params.itemId);
  const [group] = await db.select().from(groupOrders).where(eq(groupOrders.shareCode, shareCode)).limit(1);
  if (!group) {
    res.status(404).json({ error: 'Group not found' });
    return;
  }
  const [item] = await db.select().from(groupOrderItems).where(eq(groupOrderItems.id, itemId)).limit(1);
  if (!item || (item.userId !== req.authUser!.id && group.hostUserId !== req.authUser!.id)) {
    res.status(403).json({ error: 'You can only remove your own items unless you are the group host.' });
    return;
  }
  await db.delete(groupOrderItems).where(eq(groupOrderItems.id, item.id));
  res.json(await hydrateGroupOrder(shareCode));
});

// ---------------------------------------------------------------------------
// Developer Diagnostics, Dataset Importer & Automated Evaluations
// ---------------------------------------------------------------------------
app.get('/api/diagnostics/status', optionalAuth, async (_req, res) => {
  const [{ restCount }] = await db.select({ restCount: sql<number>`count(*)::int` }).from(restaurants);
  const [{ dishCount }] = await db.select({ dishCount: sql<number>`count(*)::int` }).from(dishes);
  const [{ intentCount }] = await db.select({ intentCount: sql<number>`count(*)::int` }).from(evalIntents);
  const [meta] = await db.select().from(datasetMeta).where(eq(datasetMeta.key, 'active_dataset')).limit(1);
  const runs = await db.select().from(evalRuns).orderBy(desc(evalRuns.createdAt)).limit(5);

  res.json({
    database: 'Cloud SQL PostgreSQL (Drizzle ORM)',
    mcpEndpoint: '/mcp',
    evalTokenEndpoint: '/api/eval/token',
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    appUrl: process.env.APP_URL || '',
    counts: { restaurants: restCount, dishes: dishCount, intents: intentCount },
    datasetMeta: meta?.valueJson ?? null,
    recentEvalRuns: runs,
  });
});

app.post('/api/dataset/import', requireAuth, async (req: AuthRequest, res) => {
  try {
    const result = await importDatasetPayload({
      restaurants: Array.isArray(req.body?.restaurants) ? req.body.restaurants : undefined,
      dishes: Array.isArray(req.body?.dishes) ? req.body.dishes : undefined,
      intents: Array.isArray(req.body?.intents) ? req.body.intents : undefined,
      replaceDemo: Boolean(req.body?.replaceDemo),
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    console.error('Dataset import error:', err);
    res.status(500).json({ error: err instanceof Error ? err.message : 'Dataset import failed' });
  }
});

app.post('/api/eval/run', optionalAuth, async (req: AuthRequest, res) => {
  try {
    const report = await runAutomatedEvaluation(req.authUser?.id ?? null);
    res.json(report);
  } catch (err) {
    console.error('Eval run error:', err);
    res.status(500).json({ error: err instanceof Error ? err.message : 'Evaluation run failed' });
  }
});

app.get('/api/eval/runs', async (_req, res) => {
  const runs = await db.select().from(evalRuns).orderBy(desc(evalRuns.createdAt)).limit(10);
  res.json({ runs });
});

// ---------------------------------------------------------------------------
// Frontend Hosting (Vite dev middleware or built dist/)
// ---------------------------------------------------------------------------
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const port = Number(process.env.PORT || 3000);

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api') || req.path.startsWith('/mcp')) return next();
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Twiggy Genie listening on http://0.0.0.0:${port}`);
    console.log(`MCP Streamable HTTP endpoint: http://0.0.0.0:${port}/mcp`);
  });
}

void startServer();
