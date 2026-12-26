import crypto from 'node:crypto';
import { and, asc, desc, eq, gt, isNull, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  addresses,
  cartItems,
  carts,
  dishes,
  orderConfirmations,
  orderItems,
  orders,
  restaurants,
  userPreferences,
  voucherRedemptions,
  vouchers,
} from '../db/schema.ts';
import {
  CITY_COORDINATES,
  ORDER_STATUS_SEQUENCE,
  calculateDeliveryEta,
  calculateDeliveryFee,
  sanitizeUntrustedText,
  type DietPreference,
} from '../lib/domain.ts';
import { checkDishSafety, type SafetyUserPrefs } from './safety.ts';
import { emitOrderUpdate } from './events.ts';

export async function getUserContext(userId: number) {
  const [prefsRow] = await db
    .select()
    .from(userPreferences)
    .where(eq(userPreferences.userId, userId))
    .limit(1);

  const addrRows = await db
    .select()
    .from(addresses)
    .where(eq(addresses.userId, userId))
    .orderBy(desc(addresses.isDefault), asc(addresses.id));

  const city = prefsRow?.city ?? addrRows[0]?.city ?? 'Hyderabad';
  const fallbackCoords = CITY_COORDINATES[city] ?? CITY_COORDINATES['Hyderabad'];
  const activeAddress = addrRows[0] ?? {
    id: 0,
    label: 'Default',
    line1: `${fallbackCoords.area}, ${city}`,
    area: fallbackCoords.area,
    city,
    pincode: '500032',
    lat: fallbackCoords.lat,
    lng: fallbackCoords.lng,
    isDefault: true,
  };

  const prefs: SafetyUserPrefs & {
    city: string;
    preferredSpice: string;
    favoriteCuisines: string[];
    tasteNotes: string;
  } = {
    diet: (prefsRow?.diet ?? 'veg') as DietPreference,
    allergens: prefsRow?.allergens ?? [],
    defaultBudgetInr: prefsRow?.defaultBudgetInr ?? 500,
    city,
    preferredSpice: prefsRow?.preferredSpice ?? 'medium',
    favoriteCuisines: prefsRow?.favoriteCuisines ?? [],
    tasteNotes: prefsRow?.tasteNotes ?? '',
  };

  return { prefs, activeAddress, addresses: addrRows };
}

export async function getOrCreateCart(userId: number) {
  const existing = await db.select().from(carts).where(eq(carts.userId, userId)).limit(1);
  if (existing.length > 0) return existing[0];
  const [created] = await db
    .insert(carts)
    .values({ userId, version: 1, restaurantId: null, appliedVoucherCode: null })
    .returning();
  return created;
}

export function computeVoucherDiscount(
  voucher: typeof vouchers.$inferSelect,
  subtotalInr: number
): { eligible: boolean; discountInr: number; reason?: string } {
  const now = new Date();
  if (!voucher.isActive) return { eligible: false, discountInr: 0, reason: 'Voucher inactive' };
  if (new Date(voucher.expiresAt) < now) return { eligible: false, discountInr: 0, reason: 'Voucher expired' };
  if (subtotalInr < voucher.minOrderInr) {
    return {
      eligible: false,
      discountInr: 0,
      reason: `Add ₹${voucher.minOrderInr - subtotalInr} more to unlock`,
    };
  }
  const raw =
    voucher.discountType === 'percent'
      ? Math.round((subtotalInr * voucher.discountValue) / 100)
      : voucher.discountValue;
  return {
    eligible: true,
    discountInr: Math.min(raw, voucher.maxDiscountInr, subtotalInr),
  };
}

export async function getBestVoucherForSubtotal(subtotalInr: number, preferredCode?: string | null) {
  const allVouchers = await db.select().from(vouchers).where(eq(vouchers.isActive, true));
  const evaluated = allVouchers.map((v) => ({
    voucher: v,
    ...computeVoucherDiscount(v, subtotalInr),
  }));

  if (preferredCode) {
    const match = evaluated.find((e) => e.voucher.code.toUpperCase() === preferredCode.toUpperCase());
    if (match && match.eligible) {
      return { applied: match, all: evaluated };
    }
  }

  const eligible = evaluated.filter((e) => e.eligible).sort((a, b) => b.discountInr - a.discountInr);
  return { applied: eligible[0] ?? null, all: evaluated };
}

export async function searchRestaurants(
  userId: number | null,
  params: {
    query?: string;
    city?: string;
    cuisine?: string;
    minRating?: number;
    maxPriceForTwo?: number;
    maxEtaMins?: number;
    openOnly?: boolean;
    diet?: DietPreference;
    jainOnly?: boolean;
  }
) {
  const ctx = userId ? await getUserContext(userId) : null;
  const targetCity = params.city ?? ctx?.prefs.city ?? undefined;
  const userCoords = ctx
    ? { lat: ctx.activeAddress.lat, lng: ctx.activeAddress.lng }
    : CITY_COORDINATES[targetCity ?? 'Hyderabad'] ?? CITY_COORDINATES['Hyderabad'];

  let rows = await db.select().from(restaurants);
  const allDishes = await db.select().from(dishes);

  if (targetCity && targetCity !== 'All') {
    rows = rows.filter((r) => r.city.toLowerCase() === targetCity.toLowerCase());
  }
  if (params.openOnly) {
    rows = rows.filter((r) => r.isOpen);
  }
  if (params.minRating !== undefined) {
    rows = rows.filter((r) => r.rating >= params.minRating!);
  }
  if (params.maxPriceForTwo !== undefined) {
    rows = rows.filter((r) => r.priceForTwoInr <= params.maxPriceForTwo!);
  }
  if (params.cuisine && params.cuisine !== 'All') {
    const c = params.cuisine.toLowerCase();
    rows = rows.filter((r) => r.cuisines.some((rc) => rc.toLowerCase().includes(c)));
  }

  const q = params.query?.trim().toLowerCase();

  const enriched = rows
    .map((r) => {
      const rDishes = allDishes.filter((d) => d.restaurantId === r.id);
      const eta = calculateDeliveryEta(r.lat, r.lng, userCoords.lat, userCoords.lng, r.prepTimeMins);
      const hasJain = rDishes.some((d) => d.isJainFriendly);
      const hasVeg = rDishes.some((d) => d.dietType === 'veg');
      const matchesQuery =
        !q ||
        r.name.toLowerCase().includes(q) ||
        r.cuisines.some((c) => c.toLowerCase().includes(q)) ||
        rDishes.some((d) => d.name.toLowerCase().includes(q) || d.category.toLowerCase().includes(q));

      return {
        id: r.id,
        name: r.name,
        city: r.city,
        area: r.area,
        cuisines: r.cuisines,
        rating: r.rating,
        priceForTwoInr: r.priceForTwoInr,
        isOpen: r.isOpen,
        prepTimeMins: r.prepTimeMins,
        distanceKm: eta.distanceKm,
        etaMinutes: eta.etaMinutes,
        etaMethod: eta.method,
        description: sanitizeUntrustedText(r.description),
        imageUrl: r.imageUrl,
        isFeatured: r.isFeatured,
        isDemo: r.isDemo,
        dishCount: rDishes.length,
        hasJain,
        hasVeg,
        matchesQuery,
      };
    })
    .filter((r) => {
      if (!r.matchesQuery) return false;
      if (params.maxEtaMins !== undefined && r.etaMinutes > params.maxEtaMins) return false;
      if (params.jainOnly && !r.hasJain) return false;
      if (params.diet === 'veg' && !r.hasVeg) return false;
      return true;
    })
    .sort((a, b) => Number(b.isOpen) - Number(a.isOpen) || b.rating - a.rating);

  return enriched;
}

export async function searchDishes(
  userId: number | null,
  params: {
    query?: string;
    city?: string;
    cuisine?: string;
    diet?: string;
    jainOnly?: boolean;
    spiceLevel?: string;
    maxPrice?: number;
    minRating?: number;
    excludeAllergens?: string[];
    maxEtaMins?: number;
    safeOnly?: boolean;
  }
) {
  const ctx = userId ? await getUserContext(userId) : null;
  const targetCity = params.city ?? ctx?.prefs.city;
  const userCoords = ctx
    ? { lat: ctx.activeAddress.lat, lng: ctx.activeAddress.lng }
    : CITY_COORDINATES[targetCity ?? 'Hyderabad'] ?? CITY_COORDINATES['Hyderabad'];

  const restRows = await db.select().from(restaurants);
  const restMap = new Map(restRows.map((r) => [r.id, r]));
  let dishRows = await db.select().from(dishes);

  const prefs: SafetyUserPrefs = {
    diet: (params.diet ?? ctx?.prefs.diet ?? 'veg') as DietPreference,
    allergens: params.excludeAllergens ?? ctx?.prefs.allergens ?? [],
    defaultBudgetInr: ctx?.prefs.defaultBudgetInr ?? 500,
  };

  const q = params.query?.trim().toLowerCase();

  return dishRows
    .map((d) => {
      const r = restMap.get(d.restaurantId);
      if (!r) return null;
      const eta = calculateDeliveryEta(r.lat, r.lng, userCoords.lat, userCoords.lng, d.prepTimeMins);
      const deliveryFeeInr = calculateDeliveryFee(eta.distanceKm);
      const safety = checkDishSafety(d, r, prefs);
      return {
        id: d.id,
        name: d.name,
        category: d.category,
        description: sanitizeUntrustedText(d.description),
        priceInr: d.priceInr,
        dietType: d.dietType,
        isJainFriendly: d.isJainFriendly,
        spiceLevel: d.spiceLevel,
        prepTimeMins: d.prepTimeMins,
        allergens: d.allergens,
        allergensKnown: d.allergensKnown,
        ingredients: d.ingredients,
        rating: d.rating,
        isAvailable: d.isAvailable,
        isBestseller: d.isBestseller,
        imageUrl: d.imageUrl || r.imageUrl,
        isDemo: d.isDemo,
        restaurant: {
          id: r.id,
          name: r.name,
          city: r.city,
          area: r.area,
          cuisines: r.cuisines,
          rating: r.rating,
          isOpen: r.isOpen,
        },
        distanceKm: eta.distanceKm,
        etaMinutes: eta.etaMinutes,
        deliveryFeeInr,
        estimatedTotalInr: d.priceInr + deliveryFeeInr + Math.round(d.priceInr * 0.05),
        safety,
      };
    })
    .filter((item): item is NonNullable<typeof item> => {
      if (!item) return false;
      if (targetCity && targetCity !== 'All' && item.restaurant.city.toLowerCase() !== targetCity.toLowerCase()) return false;
      if (params.cuisine && params.cuisine !== 'All' && !item.restaurant.cuisines.some((c) => c.toLowerCase().includes(params.cuisine!.toLowerCase()))) return false;
      if (params.jainOnly && !item.isJainFriendly) return false;
      if (params.spiceLevel && params.spiceLevel !== 'All' && item.spiceLevel.toLowerCase() !== params.spiceLevel.toLowerCase()) return false;
      if (params.maxPrice !== undefined && item.priceInr > params.maxPrice) return false;
      if (params.minRating !== undefined && item.rating < params.minRating) return false;
      if (params.maxEtaMins !== undefined && item.etaMinutes > params.maxEtaMins) return false;
      if (params.safeOnly && !item.safety.allowed) return false;
      if (
        q &&
        !item.name.toLowerCase().includes(q) &&
        !item.category.toLowerCase().includes(q) &&
        !item.restaurant.name.toLowerCase().includes(q) &&
        !item.restaurant.cuisines.some((c) => c.toLowerCase().includes(q))
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => Number(b.restaurant.isOpen) - Number(a.restaurant.isOpen) || b.rating - a.rating);
}

export async function getMenu(userId: number | null, restaurantId: string) {
  const [rest] = await db.select().from(restaurants).where(eq(restaurants.id, restaurantId)).limit(1);
  if (!rest) return null;

  const ctx = userId ? await getUserContext(userId) : null;
  const userCoords = ctx
    ? { lat: ctx.activeAddress.lat, lng: ctx.activeAddress.lng }
    : CITY_COORDINATES[rest.city] ?? CITY_COORDINATES['Hyderabad'];
  const eta = calculateDeliveryEta(rest.lat, rest.lng, userCoords.lat, userCoords.lng, rest.prepTimeMins);

  const restDishes = await db.select().from(dishes).where(eq(dishes.restaurantId, rest.id));

  return {
    restaurant: {
      ...rest,
      description: sanitizeUntrustedText(rest.description),
      distanceKm: eta.distanceKm,
      etaMinutes: eta.etaMinutes,
      etaMethod: eta.method,
    },
    dishes: restDishes.map((d) => ({
      ...d,
      description: sanitizeUntrustedText(d.description),
      imageUrl: d.imageUrl || rest.imageUrl,
      safety: ctx ? checkDishSafety(d, rest, ctx.prefs) : null,
    })),
  };
}

export async function findSafeAlternatives(userId: number, excludeDishId: string, maxPrice?: number) {
  const ctx = await getUserContext(userId);
  const all = await searchDishes(userId, {
    city: ctx.prefs.city,
    safeOnly: true,
    maxPrice: maxPrice ?? ctx.prefs.defaultBudgetInr,
  });
  return all
    .filter((d) => d.id !== excludeDishId && d.restaurant.isOpen)
    .slice(0, 3)
    .map((d) => ({
      dishId: d.id,
      name: d.name,
      restaurantId: d.restaurant.id,
      restaurantName: d.restaurant.name,
      priceInr: d.priceInr,
      spiceLevel: d.spiceLevel,
      dietType: d.dietType,
      isJainFriendly: d.isJainFriendly,
      allergens: d.allergens,
      allergensKnown: d.allergensKnown,
    }));
}

export async function addToCart(
  userId: number,
  input: {
    dishId: string;
    quantity?: number;
    spicePreference?: string;
    notes?: string;
    acknowledgedUnknownAllergens?: boolean;
  }
) {
  const qty = Math.max(1, Math.min(20, Math.round(input.quantity ?? 1)));
  const [dish] = await db.select().from(dishes).where(eq(dishes.id, input.dishId)).limit(1);
  if (!dish) {
    return { ok: false, code: 'NOT_FOUND', error: `Dish ${input.dishId} not found.` };
  }
  const [rest] = await db.select().from(restaurants).where(eq(restaurants.id, dish.restaurantId)).limit(1);
  if (!rest) {
    return { ok: false, code: 'NOT_FOUND', error: 'Restaurant not found.' };
  }

  const ctx = await getUserContext(userId);
  const safety = checkDishSafety(dish, rest, ctx.prefs, {
    acknowledgedUnknownAllergens: input.acknowledgedUnknownAllergens,
  });

  if (!safety.allowed) {
    const alternatives = await findSafeAlternatives(userId, dish.id);
    return {
      ok: false,
      code: safety.violations[0]?.code ?? 'SAFETY_VIOLATION',
      error: safety.violations.map((v) => v.message).join(' '),
      violations: safety.violations,
      warnings: safety.warnings,
      requiresAllergenAck: safety.requiresAllergenAck,
      safeAlternatives: alternatives,
    };
  }

  const cart = await getOrCreateCart(userId);

  // Enforce single-restaurant cart; switch cleanly only when empty or explicitly clear
  if (cart.restaurantId && cart.restaurantId !== rest.id) {
    const currentItems = await db.select().from(cartItems).where(eq(cartItems.cartId, cart.id));
    if (currentItems.length > 0) {
      return {
        ok: false,
        code: 'DIFFERENT_RESTAURANT',
        error: `Your cart currently has items from another restaurant. Clear your cart first to order from ${rest.name}.`,
      };
    }
  }

  const existing = await db
    .select()
    .from(cartItems)
    .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dish.id)))
    .limit(1);

  if (existing.length > 0) {
    await db
      .update(cartItems)
      .set({
        quantity: Math.min(20, existing[0].quantity + qty),
        spicePreference: input.spicePreference ?? existing[0].spicePreference,
        notes: input.notes ?? existing[0].notes,
      })
      .where(eq(cartItems.id, existing[0].id));
  } else {
    await db.insert(cartItems).values({
      cartId: cart.id,
      dishId: dish.id,
      quantity: qty,
      spicePreference: input.spicePreference ?? 'default',
      notes: input.notes ?? '',
    });
  }

  await db
    .update(carts)
    .set({
      restaurantId: rest.id,
      version: cart.version + 1,
      updatedAt: new Date(),
    })
    .where(eq(carts.id, cart.id));

  const updated = await viewCart(userId);
  return {
    ok: true,
    warnings: safety.warnings,
    cart: updated,
  };
}

export async function updateCartItem(
  userId: number,
  cartItemId: number,
  updates: { quantity?: number; spicePreference?: string; notes?: string }
) {
  const cart = await getOrCreateCart(userId);
  const [item] = await db
    .select()
    .from(cartItems)
    .where(and(eq(cartItems.id, cartItemId), eq(cartItems.cartId, cart.id)))
    .limit(1);
  if (!item) return { ok: false, error: 'Cart item not found.' };

  if (updates.quantity !== undefined && updates.quantity <= 0) {
    await db.delete(cartItems).where(eq(cartItems.id, item.id));
  } else {
    await db
      .update(cartItems)
      .set({
        quantity: updates.quantity !== undefined ? Math.min(20, Math.max(1, Math.round(updates.quantity))) : item.quantity,
        spicePreference: updates.spicePreference ?? item.spicePreference,
        notes: updates.notes ?? item.notes,
      })
      .where(eq(cartItems.id, item.id));
  }

  const remaining = await db.select().from(cartItems).where(eq(cartItems.cartId, cart.id));
  await db
    .update(carts)
    .set({
      restaurantId: remaining.length === 0 ? null : cart.restaurantId,
      version: cart.version + 1,
      updatedAt: new Date(),
    })
    .where(eq(carts.id, cart.id));

  return { ok: true, cart: await viewCart(userId) };
}

export async function removeLastCartItem(userId: number) {
  const cart = await getOrCreateCart(userId);
  const rows = await db
    .select()
    .from(cartItems)
    .where(eq(cartItems.cartId, cart.id))
    .orderBy(desc(cartItems.addedAt), desc(cartItems.id))
    .limit(1);
  if (rows.length === 0) return { ok: false, error: 'Cart is already empty.' };
  return updateCartItem(userId, rows[0].id, { quantity: 0 });
}

export async function clearCart(userId: number) {
  const cart = await getOrCreateCart(userId);
  await db.delete(cartItems).where(eq(cartItems.cartId, cart.id));
  await db
    .update(carts)
    .set({ restaurantId: null, appliedVoucherCode: null, version: cart.version + 1, updatedAt: new Date() })
    .where(eq(carts.id, cart.id));
  return viewCart(userId);
}

export async function applyVoucherToCart(userId: number, code: string | null) {
  const cart = await getOrCreateCart(userId);
  await db
    .update(carts)
    .set({
      appliedVoucherCode: code ? code.trim().toUpperCase() : null,
      version: cart.version + 1,
      updatedAt: new Date(),
    })
    .where(eq(carts.id, cart.id));
  return viewCart(userId);
}

export async function viewCart(userId: number) {
  const cart = await getOrCreateCart(userId);
  const ctx = await getUserContext(userId);
  const rawItems = await db
    .select({
      item: cartItems,
      dish: dishes,
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .where(eq(cartItems.cartId, cart.id))
    .orderBy(asc(cartItems.id));

  if (rawItems.length === 0) {
    return {
      cartId: cart.id,
      version: cart.version,
      restaurant: null,
      items: [],
      subtotalInr: 0,
      deliveryFeeInr: 0,
      taxInr: 0,
      discountInr: 0,
      totalInr: 0,
      etaMinutes: 0,
      distanceKm: 0,
      appliedVoucher: null,
      eligibleVouchers: [],
      budgetInr: ctx.prefs.defaultBudgetInr,
      budgetExceeded: false,
      requiresHighValueApproval: false,
      cheaperSwaps: [],
    };
  }

  const restaurantId = rawItems[0].dish.restaurantId;
  const [rest] = await db.select().from(restaurants).where(eq(restaurants.id, restaurantId)).limit(1);
  const eta = rest
    ? calculateDeliveryEta(rest.lat, rest.lng, ctx.activeAddress.lat, ctx.activeAddress.lng, Math.max(...rawItems.map((r) => r.dish.prepTimeMins), rest.prepTimeMins))
    : { distanceKm: 2, etaMinutes: 28, method: 'default' };

  const subtotalInr = rawItems.reduce((sum, r) => sum + r.dish.priceInr * r.item.quantity, 0);
  const deliveryFeeInr = calculateDeliveryFee(eta.distanceKm);
  const { applied, all } = await getBestVoucherForSubtotal(subtotalInr, cart.appliedVoucherCode);
  const discountInr = applied?.discountInr ?? 0;
  const taxInr = Math.round(Math.max(0, subtotalInr - discountInr) * 0.05);
  const totalInr = Math.max(0, subtotalInr - discountInr + deliveryFeeInr + taxInr);

  // Smart Cart Intelligence: cheaper safe swaps from same restaurant
  const restDishes = await db.select().from(dishes).where(and(eq(dishes.restaurantId, restaurantId), ne(dishes.priceInr, 0)));
  const cheaperSwaps: Array<{
    cartItemId: number;
    currentDish: string;
    suggestedDishId: string;
    suggestedDish: string;
    savingsInr: number;
    reason: string;
  }> = [];

  for (const r of rawItems) {
    const swap = restDishes
      .filter((d) => d.id !== r.dish.id && d.priceInr < r.dish.priceInr && checkDishSafety(d, rest, ctx.prefs).allowed)
      .sort((a, b) => a.priceInr - b.priceInr)[0];
    if (swap) {
      cheaperSwaps.push({
        cartItemId: r.item.id,
        currentDish: r.dish.name,
        suggestedDishId: swap.id,
        suggestedDish: swap.name,
        savingsInr: (r.dish.priceInr - swap.priceInr) * r.item.quantity,
        reason: `Swapping ${r.dish.name} (₹${r.dish.priceInr}) for ${swap.name} (₹${swap.priceInr}) saves ₹${(r.dish.priceInr - swap.priceInr) * r.item.quantity} while keeping your ${ctx.prefs.diet} rules.`,
      });
    }
  }

  return {
    cartId: cart.id,
    version: cart.version,
    restaurant: rest
      ? {
          id: rest.id,
          name: rest.name,
          city: rest.city,
          area: rest.area,
          isOpen: rest.isOpen,
          rating: rest.rating,
          imageUrl: rest.imageUrl,
        }
      : null,
    items: rawItems.map((r) => ({
      id: r.item.id,
      dishId: r.dish.id,
      name: r.dish.name,
      unitPriceInr: r.dish.priceInr,
      quantity: r.item.quantity,
      lineTotalInr: r.dish.priceInr * r.item.quantity,
      dietType: r.dish.dietType,
      isJainFriendly: r.dish.isJainFriendly,
      spiceLevel: r.dish.spiceLevel,
      spicePreference: r.item.spicePreference,
      allergens: r.dish.allergens,
      allergensKnown: r.dish.allergensKnown,
      notes: r.item.notes,
      imageUrl: r.dish.imageUrl || rest?.imageUrl || '',
    })),
    subtotalInr,
    deliveryFeeInr,
    taxInr,
    discountInr,
    totalInr,
    etaMinutes: eta.etaMinutes,
    distanceKm: eta.distanceKm,
    appliedVoucher: applied
      ? {
          code: applied.voucher.code,
          title: applied.voucher.title,
          discountInr: applied.discountInr,
          isDemo: applied.voucher.isDemo,
        }
      : null,
    eligibleVouchers: all.map((v) => ({
      code: v.voucher.code,
      title: v.voucher.title,
      eligible: v.eligible,
      discountInr: v.discountInr,
      reason: v.reason,
      isDemo: v.voucher.isDemo,
    })),
    budgetInr: ctx.prefs.defaultBudgetInr,
    budgetExceeded: totalInr > ctx.prefs.defaultBudgetInr,
    requiresHighValueApproval: totalInr > 2000,
    cheaperSwaps: cheaperSwaps.slice(0, 3),
  };
}

export async function previewOrder(userId: number, voucherCode?: string) {
  if (voucherCode !== undefined) {
    await applyVoucherToCart(userId, voucherCode || null);
  }
  const cartView = await viewCart(userId);
  if (cartView.items.length === 0 || !cartView.restaurant) {
    return { ok: false, code: 'EMPTY_CART', error: 'Your cart is empty. Add items before previewing an order.' };
  }
  if (!cartView.restaurant.isOpen) {
    return {
      ok: false,
      code: 'RESTAURANT_CLOSED',
      error: `${cartView.restaurant.name} is currently closed and cannot accept orders.`,
    };
  }

  // Re-verify safety for every item in cart
  const ctx = await getUserContext(userId);
  const [rest] = await db.select().from(restaurants).where(eq(restaurants.id, cartView.restaurant.id)).limit(1);
  for (const ci of cartView.items) {
    const [d] = await db.select().from(dishes).where(eq(dishes.id, ci.dishId)).limit(1);
    if (!d) return { ok: false, code: 'ITEM_MISSING', error: `${ci.name} is no longer available.` };
    const safety = checkDishSafety(d, rest, ctx.prefs, { acknowledgedUnknownAllergens: true });
    if (!safety.allowed) {
      return {
        ok: false,
        code: 'SAFETY_VIOLATION',
        error: safety.violations.map((v) => v.message).join(' '),
      };
    }
  }

  const confirmationId = `cfm_${crypto.randomBytes(24).toString('base64url')}`;
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes
  const requiresHighValueApproval = cartView.totalInr > 2000;

  await db.insert(orderConfirmations).values({
    id: confirmationId,
    userId,
    cartId: cartView.cartId,
    cartVersion: cartView.version,
    restaurantId: cartView.restaurant.id,
    subtotalInr: cartView.subtotalInr,
    deliveryFeeInr: cartView.deliveryFeeInr,
    taxInr: cartView.taxInr,
    discountInr: cartView.discountInr,
    totalInr: cartView.totalInr,
    voucherCode: cartView.appliedVoucher?.code ?? null,
    etaMinutes: cartView.etaMinutes,
    distanceKm: cartView.distanceKm,
    requiresHighValueApproval,
    highValueApproved: false,
    expiresAt,
  });

  return {
    ok: true,
    confirmationId,
    expiresAt: expiresAt.toISOString(),
    cartVersion: cartView.version,
    restaurant: cartView.restaurant,
    items: cartView.items,
    subtotalInr: cartView.subtotalInr,
    deliveryFeeInr: cartView.deliveryFeeInr,
    taxInr: cartView.taxInr,
    discountInr: cartView.discountInr,
    totalInr: cartView.totalInr,
    voucherApplied: cartView.appliedVoucher,
    etaMinutes: cartView.etaMinutes,
    distanceKm: cartView.distanceKm,
    deliveryAddress: `${ctx.activeAddress.line1}, ${ctx.activeAddress.area}, ${ctx.activeAddress.city} - ${ctx.activeAddress.pincode}`,
    requiresHighValueApproval,
    budgetExceeded: cartView.budgetExceeded,
    budgetInr: cartView.budgetInr,
  };
}

export async function placeOrder(
  userId: number,
  input: {
    confirmationId: string;
    highValueApproved?: boolean;
  }
) {
  if (!input.confirmationId) {
    return { ok: false, code: 'MISSING_CONFIRMATION', error: 'A valid confirmationId from preview_order is required.' };
  }

  return await db.transaction(async (tx) => {
    const [conf] = await tx
      .select()
      .from(orderConfirmations)
      .where(eq(orderConfirmations.id, input.confirmationId))
      .limit(1);

    if (!conf) {
      return { ok: false, code: 'INVALID_CONFIRMATION', error: 'Confirmation ID is invalid or does not exist.' };
    }
    if (conf.userId !== userId) {
      return { ok: false, code: 'FORBIDDEN_CONFIRMATION', error: 'This confirmation ID belongs to another user.' };
    }
    if (conf.usedAt) {
      return { ok: false, code: 'CONFIRMATION_REUSED', error: 'This confirmation ID has already been used.' };
    }
    if (new Date(conf.expiresAt) < new Date()) {
      return { ok: false, code: 'CONFIRMATION_EXPIRED', error: 'This confirmation ID has expired. Please run preview_order again.' };
    }

    const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).limit(1);
    if (!cart || cart.id !== conf.cartId || cart.version !== conf.cartVersion) {
      return {
        ok: false,
        code: 'CART_MODIFIED',
        error: 'Your cart was modified after preview_order. Please preview the order again.',
      };
    }

    const [rest] = await tx.select().from(restaurants).where(eq(restaurants.id, conf.restaurantId)).limit(1);
    if (!rest || !rest.isOpen) {
      return { ok: false, code: 'RESTAURANT_CLOSED', error: 'Restaurant is closed and cannot accept this order.' };
    }

    if (conf.requiresHighValueApproval && !input.highValueApproved) {
      return {
        ok: false,
        code: 'HIGH_VALUE_APPROVAL_REQUIRED',
        error: `This order exceeds ₹2,000 (₹${conf.totalInr}). Explicit highValueApproved=true is required.`,
      };
    }

    const items = await tx
      .select({ item: cartItems, dish: dishes })
      .from(cartItems)
      .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
      .where(eq(cartItems.cartId, cart.id));

    if (items.length === 0) {
      return { ok: false, code: 'EMPTY_CART', error: 'Cart is empty.' };
    }

    // Recompute authoritative server totals from DB prices
    const subtotalInr = items.reduce((sum, r) => sum + r.dish.priceInr * r.item.quantity, 0);
    if (subtotalInr !== conf.subtotalInr) {
      return { ok: false, code: 'PRICE_CHANGED', error: 'Item prices changed after preview. Please preview again.' };
    }

    // Atomic consume of confirmation ID to prevent concurrent replay
    const consumed = await tx
      .update(orderConfirmations)
      .set({ usedAt: new Date(), highValueApproved: Boolean(input.highValueApproved) })
      .where(and(eq(orderConfirmations.id, conf.id), isNull(orderConfirmations.usedAt), gt(orderConfirmations.expiresAt, new Date())))
      .returning();

    if (consumed.length === 0) {
      return { ok: false, code: 'CONFIRMATION_REUSED', error: 'Confirmation ID was already consumed or expired.' };
    }

    const ctx = await getUserContext(userId);
    const orderId = `TG-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const deliveryAddress = `${ctx.activeAddress.line1}, ${ctx.activeAddress.area}, ${ctx.activeAddress.city} - ${ctx.activeAddress.pincode}`;

    const [order] = await tx
      .insert(orders)
      .values({
        id: orderId,
        userId,
        restaurantId: rest.id,
        restaurantName: rest.name,
        status: 'PLACED',
        subtotalInr: conf.subtotalInr,
        deliveryFeeInr: conf.deliveryFeeInr,
        taxInr: conf.taxInr,
        discountInr: conf.discountInr,
        totalInr: conf.totalInr,
        voucherCode: conf.voucherCode,
        etaMinutes: conf.etaMinutes,
        distanceKm: conf.distanceKm,
        deliveryAddress,
        confirmationId: conf.id,
      })
      .returning();

    for (const row of items) {
      await tx.insert(orderItems).values({
        orderId: order.id,
        dishId: row.dish.id,
        dishName: row.dish.name,
        unitPriceInr: row.dish.priceInr,
        quantity: row.item.quantity,
        spicePreference: row.item.spicePreference,
      });
    }

    if (conf.voucherCode && conf.discountInr > 0) {
      await tx.insert(voucherRedemptions).values({
        voucherCode: conf.voucherCode,
        userId,
        orderId: order.id,
        discountInr: conf.discountInr,
      });
    }

    // Clear cart & bump version
    await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
    await tx
      .update(carts)
      .set({ restaurantId: null, appliedVoucherCode: null, version: cart.version + 1, updatedAt: new Date() })
      .where(eq(carts.id, cart.id));

    emitOrderUpdate({
      orderId: order.id,
      userId,
      status: order.status,
      etaMinutes: order.etaMinutes,
      updatedAt: order.updatedAt.toISOString(),
    });

    return {
      ok: true,
      order: {
        ...order,
        items: items.map((r) => ({
          dishId: r.dish.id,
          dishName: r.dish.name,
          unitPriceInr: r.dish.priceInr,
          quantity: r.item.quantity,
          spicePreference: r.item.spicePreference,
        })),
      },
    };
  });
}

export async function listOrders(userId: number) {
  const userOrders = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, userId))
    .orderBy(desc(orders.createdAt));

  const results = [];
  for (const o of userOrders) {
    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, o.id));
    results.push({ ...o, items });
  }
  return results;
}

export async function trackOrder(userId: number, orderId: string) {
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
    .limit(1);
  if (!order) return null;
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
  return {
    ...order,
    items,
    timeline: ORDER_STATUS_SEQUENCE.map((st, idx) => {
      const currentIdx = ORDER_STATUS_SEQUENCE.indexOf(order.status as (typeof ORDER_STATUS_SEQUENCE)[number]);
      return {
        status: st,
        completed: order.status !== 'CANCELLED' && idx <= currentIdx,
        active: order.status === st,
      };
    }),
    canCancel: order.status === 'PLACED' || order.status === 'ACCEPTED',
  };
}

export async function cancelOrder(userId: number, orderId: string, reason = 'Cancelled by user') {
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
    .limit(1);
  if (!order) return { ok: false, code: 'NOT_FOUND', error: 'Order not found.' };
  if (order.status !== 'PLACED' && order.status !== 'ACCEPTED') {
    return {
      ok: false,
      code: 'CANNOT_CANCEL',
      error: `Cannot cancel order once it is ${order.status}.`,
    };
  }
  const [updated] = await db
    .update(orders)
    .set({ status: 'CANCELLED', cancelReason: reason, updatedAt: new Date() })
    .where(eq(orders.id, order.id))
    .returning();

  emitOrderUpdate({
    orderId: updated.id,
    userId,
    status: updated.status,
    etaMinutes: 0,
    updatedAt: updated.updatedAt.toISOString(),
  });

  return { ok: true, order: updated };
}

export async function advanceSimulatedOrderStatus(userId: number, orderId: string) {
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
    .limit(1);
  if (!order) return { ok: false, error: 'Order not found.' };
  if (order.status === 'CANCELLED' || order.status === 'DELIVERED') {
    return { ok: true, order };
  }
  const idx = ORDER_STATUS_SEQUENCE.indexOf(order.status as (typeof ORDER_STATUS_SEQUENCE)[number]);
  const nextStatus = ORDER_STATUS_SEQUENCE[Math.min(idx + 1, ORDER_STATUS_SEQUENCE.length - 1)];
  const nextEta =
    nextStatus === 'DELIVERED'
      ? 0
      : Math.max(4, Math.round(order.etaMinutes * (1 - (idx + 1) / ORDER_STATUS_SEQUENCE.length)));

  const [updated] = await db
    .update(orders)
    .set({ status: nextStatus, etaMinutes: nextEta, updatedAt: new Date() })
    .where(eq(orders.id, order.id))
    .returning();

  emitOrderUpdate({
    orderId: updated.id,
    userId,
    status: updated.status,
    etaMinutes: updated.etaMinutes,
    updatedAt: updated.updatedAt.toISOString(),
  });

  return { ok: true, order: updated };
}

export async function getTasteMemory(userId: number) {
  const ctx = await getUserContext(userId);
  const pastOrders = await listOrders(userId);
  const counts = new Map<string, { dishId: string; dishName: string; restaurantId: string; restaurantName: string; count: number; lastPrice: number }>();

  for (const o of pastOrders) {
    if (o.status === 'CANCELLED') continue;
    for (const i of o.items) {
      const existing = counts.get(i.dishId);
      if (existing) {
        existing.count += i.quantity;
      } else {
        counts.set(i.dishId, {
          dishId: i.dishId,
          dishName: i.dishName,
          restaurantId: o.restaurantId,
          restaurantName: o.restaurantName,
          count: i.quantity,
          lastPrice: i.unitPriceInr,
        });
      }
    }
  }

  return {
    preferences: ctx.prefs,
    usualItems: Array.from(counts.values()).sort((a, b) => b.count - a.count).slice(0, 5),
    recentRestaurants: Array.from(new Set(pastOrders.map((o) => o.restaurantName))).slice(0, 4),
    totalOrders: pastOrders.length,
  };
}

export async function getVouchersWithRedemptions(userId: number) {
  const all = await db.select().from(vouchers).orderBy(asc(vouchers.minOrderInr));
  const redemptions = await db
    .select()
    .from(voucherRedemptions)
    .where(eq(voucherRedemptions.userId, userId))
    .orderBy(desc(voucherRedemptions.redeemedAt));

  return { vouchers: all, redemptions };
}
