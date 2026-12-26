import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { and, eq, gt } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { addresses, sessions, userPreferences, users } from '../db/schema.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { CITY_COORDINATES, type DietPreference } from '../lib/domain.ts';

export interface AuthenticatedUser {
  id: number;
  uid: string;
  email: string;
  name: string;
  authProvider: string;
  isEvalUser: boolean;
  isAdmin: boolean;
  onboardingComplete: boolean;
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
  } catch {
    return false;
  }
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function createSessionToken(userId: number, label = 'web', ttlHours = 72): Promise<string> {
  const rawToken = `tg_${crypto.randomBytes(32).toString('base64url')}`;
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);
  await db.insert(sessions).values({
    userId,
    tokenHash,
    label,
    expiresAt,
  });
  return rawToken;
}

export async function revokeSessionToken(rawToken: string): Promise<void> {
  const tokenHash = hashToken(rawToken);
  await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
}

export async function ensureUserDefaults(userId: number, city = 'Hyderabad', diet: DietPreference = 'veg', allergens: string[] = [], budgetInr = 500) {
  await db
    .insert(userPreferences)
    .values({
      userId,
      city,
      diet,
      allergens: allergens.map((a) => a.toLowerCase().trim()).filter(Boolean),
      defaultBudgetInr: budgetInr,
      preferredSpice: 'medium',
      favoriteCuisines: [],
      tasteNotes: '',
    })
    .onConflictDoNothing({ target: userPreferences.userId });

  const existingAddr = await db.select().from(addresses).where(eq(addresses.userId, userId));
  if (existingAddr.length === 0) {
    const coords = CITY_COORDINATES[city] ?? CITY_COORDINATES['Hyderabad'];
    await db.insert(addresses).values({
      userId,
      label: 'Home',
      line1: `12 Sample Road, ${coords.area}`,
      area: coords.area,
      city,
      pincode: city === 'Bengaluru' ? '560038' : city === 'Mumbai' ? '400050' : city === 'Delhi' ? '110016' : '500032',
      lat: coords.lat,
      lng: coords.lng,
      isDefault: true,
    });
  }
}

export async function verifyBearerToken(rawToken: string): Promise<AuthenticatedUser | null> {
  if (!rawToken) return null;

  // 1. Check server-issued opaque session/eval token first (prefixed tg_)
  if (rawToken.startsWith('tg_')) {
    const tokenHash = hashToken(rawToken);
    const now = new Date();
    const rows = await db
      .select({
        user: users,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
      .limit(1);

    if (rows.length === 0) return null;
    const u = rows[0].user;
    return {
      id: u.id,
      uid: u.uid,
      email: u.email,
      name: u.name,
      authProvider: u.authProvider,
      isEvalUser: u.isEvalUser,
      isAdmin: u.isAdmin,
      onboardingComplete: u.onboardingComplete,
    };
  }

  // 2. Otherwise verify Firebase ID token cryptographically
  try {
    const decoded = await adminAuth.verifyIdToken(rawToken);
    const email = (decoded.email ?? `${decoded.uid}@firebase.local`).toLowerCase();
    const name = decoded.name ?? email.split('@')[0] ?? 'Genie User';

    const existing = await db
      .insert(users)
      .values({
        uid: decoded.uid,
        email,
        name,
        authProvider: 'google',
        isEvalUser: false,
        isAdmin: false,
        onboardingComplete: false,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email, updatedAt: new Date() },
      })
      .returning();

    const u = existing[0];
    await ensureUserDefaults(u.id);
    return {
      id: u.id,
      uid: u.uid,
      email: u.email,
      name: u.name,
      authProvider: u.authProvider,
      isEvalUser: u.isEvalUser,
      isAdmin: u.isAdmin,
      onboardingComplete: u.onboardingComplete,
    };
  } catch {
    return null;
  }
}

function extractBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token || null;
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const token = extractBearer(req);
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Missing Bearer token' });
    return;
  }
  const user = await verifyBearerToken(token);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
    return;
  }
  req.authUser = user;
  next();
}

export async function optionalAuth(req: AuthRequest, _res: Response, next: NextFunction): Promise<void> {
  const token = extractBearer(req);
  if (token) {
    const user = await verifyBearerToken(token);
    if (user) req.authUser = user;
  }
  next();
}

export async function createIsolatedEvalUser(input: {
  diet: DietPreference;
  allergens: string[];
  city: string;
  budget: number;
}) {
  const suffix = crypto.randomBytes(6).toString('hex');
  const uid = `eval_${suffix}`;
  const email = `eval-${suffix}@twiggy-genie.local`;
  const [created] = await db
    .insert(users)
    .values({
      uid,
      email,
      name: `Eval User (${input.diet})`,
      authProvider: 'eval',
      isEvalUser: true,
      isAdmin: false,
      onboardingComplete: true,
    })
    .returning();

  const normalizedCity = CITY_COORDINATES[input.city] ? input.city : 'Hyderabad';
  const normalizedAllergens = input.allergens.map((a) => a.toLowerCase().trim()).filter(Boolean);

  await ensureUserDefaults(created.id, normalizedCity, input.diet, normalizedAllergens, input.budget);
  const token = await createSessionToken(created.id, 'eval_mcp', 24);

  return {
    token,
    userId: created.id,
    email,
    preferences: {
      diet: input.diet,
      allergens: normalizedAllergens,
      city: normalizedCity,
      budget: input.budget,
    },
  };
}
