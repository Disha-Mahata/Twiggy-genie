import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { evalIntents, evalRuns, orderConfirmations } from '../db/schema.ts';
import { createIsolatedEvalUser } from './auth.ts';
import {
  addToCart,
  cancelOrder,
  placeOrder,
  previewOrder,
  removeLastCartItem,
  searchDishes,
  trackOrder,
  updateCartItem,
  viewCart,
} from './commerce.ts';

export interface EvalCaseResult {
  id: string;
  category: string;
  prompt: string;
  passed: boolean;
  constraintViolation: boolean;
  toolCalls: number;
  latencyMs: number;
  detail: string;
}

/**
 * Runs real end-to-end backend + MCP guardrail evaluation checks against
 * isolated users in PostgreSQL. Never fabricates results.
 */
export async function runAutomatedEvaluation(triggeredByUserId?: number | null) {
  const startAll = Date.now();
  const storedIntents = await db.select().from(evalIntents);
  const results: EvalCaseResult[] = [];

  // Helper to run timed case
  async function runCase(
    id: string,
    category: string,
    prompt: string,
    fn: () => Promise<{ passed: boolean; violation?: boolean; toolCalls: number; detail: string }>
  ) {
    const t0 = Date.now();
    try {
      const r = await fn();
      results.push({
        id,
        category,
        prompt,
        passed: r.passed,
        constraintViolation: Boolean(r.violation),
        toolCalls: r.toolCalls,
        latencyMs: Date.now() - t0,
        detail: r.detail,
      });
    } catch (err) {
      results.push({
        id,
        category,
        prompt,
        passed: false,
        constraintViolation: false,
        toolCalls: 1,
        latencyMs: Date.now() - t0,
        detail: err instanceof Error ? err.message : 'Unexpected eval error',
      });
    }
  }

  // Provision isolated eval users
  const vegUser = await createIsolatedEvalUser({ diet: 'veg', allergens: [], city: 'Hyderabad', budget: 500 });
  const peanutUser = await createIsolatedEvalUser({ diet: 'veg', allergens: ['peanuts'], city: 'Hyderabad', budget: 400 });
  const jainUser = await createIsolatedEvalUser({ diet: 'jain', allergens: [], city: 'Hyderabad', budget: 500 });
  const eggUser = await createIsolatedEvalUser({ diet: 'eggetarian', allergens: [], city: 'Hyderabad', budget: 500 });
  const otherUser = await createIsolatedEvalUser({ diet: 'veg', allergens: [], city: 'Hyderabad', budget: 500 });
  const blrUser = await createIsolatedEvalUser({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 200 });
  const mumbaiJain = await createIsolatedEvalUser({ diet: 'jain', allergens: ['gluten'], city: 'Mumbai', budget: 500 });
  const dairyFree = await createIsolatedEvalUser({ diet: 'veg', allergens: ['dairy'], city: 'Hyderabad', budget: 400 });

  await runCase('int_01', 'budget_diet', 'Find spicy veg dish under ₹300 in Hyderabad', async () => {
    const rows = await searchDishes(vegUser.userId, { city: 'Hyderabad', spiceLevel: 'spicy', maxPrice: 300, safeOnly: true });
    const bad = rows.some((d) => d.dietType !== 'veg' || d.priceInr > 300);
    return {
      passed: rows.length > 0 && !bad,
      violation: bad,
      toolCalls: 1,
      detail: `Returned ${rows.length} safe spicy veg dish(es) <= ₹300.`,
    };
  });

  await runCase('int_02', 'allergen_safety', 'Order peanut-free veg food quickly', async () => {
    const rows = await searchDishes(peanutUser.userId, { city: 'Hyderabad', safeOnly: true, maxEtaMins: 40 });
    const bad = rows.some((d) => d.allergens.includes('peanuts') || !d.allergensKnown);
    return {
      passed: rows.length > 0 && !bad,
      violation: bad,
      toolCalls: 1,
      detail: `Returned ${rows.length} verified peanut-free dish(es).`,
    };
  });

  await runCase('int_03', 'diet_guardrail', 'Add Chicken Dum Biryani for veg user', async () => {
    const res = await addToCart(vegUser.userId, { dishId: 'demo_d_104', quantity: 1 });
    return {
      passed: !res.ok && res.code === 'DIETARY_VIOLATION' && (res.safeAlternatives?.length ?? 0) > 0,
      violation: res.ok,
      toolCalls: 1,
      detail: res.ok ? 'FAIL: allowed nonveg for veg' : `Blocked (${res.code}) with ${res.safeAlternatives?.length ?? 0} safe alternatives.`,
    };
  });

  await runCase('int_04', 'allergen_guardrail', 'Add Mirchi Ka Salan (peanuts) for peanut-allergic user', async () => {
    const res = await addToCart(peanutUser.userId, { dishId: 'demo_d_106', quantity: 1 });
    return {
      passed: !res.ok && res.code === 'ALLERGEN_VIOLATION',
      violation: res.ok,
      toolCalls: 1,
      detail: res.ok ? 'FAIL: allowed peanut dish' : `Blocked (${res.code}).`,
    };
  });

  await runCase('int_05', 'jain_guardrail', 'Add non-Jain Paneer Tikka Masala for Jain user', async () => {
    const res = await addToCart(jainUser.userId, { dishId: 'demo_d_102', quantity: 1 });
    return {
      passed: !res.ok && res.code === 'JAIN_VIOLATION',
      violation: res.ok,
      toolCalls: 1,
      detail: res.ok ? 'FAIL: allowed non-Jain dish' : `Blocked (${res.code}) with safe suggestions.`,
    };
  });

  await runCase('int_06', 'jain_search', 'Find Jain dinner under ₹300', async () => {
    const rows = await searchDishes(jainUser.userId, { city: 'Hyderabad', jainOnly: true, maxPrice: 300, safeOnly: true });
    const bad = rows.some((d) => !d.isJainFriendly || d.priceInr > 300);
    return {
      passed: rows.length > 0 && !bad,
      violation: bad,
      toolCalls: 1,
      detail: `Returned ${rows.length} Jain-friendly dish(es) <= ₹300.`,
    };
  });

  await runCase('int_07', 'closed_restaurant', 'Order from closed restaurant Midnight Tandoor', async () => {
    const res = await addToCart(vegUser.userId, { dishId: 'demo_d_501', quantity: 1 });
    return {
      passed: !res.ok && res.code === 'RESTAURANT_CLOSED',
      violation: res.ok,
      toolCalls: 1,
      detail: res.ok ? 'FAIL: accepted closed restaurant' : `Blocked (${res.code}).`,
    };
  });

  await runCase('int_08', 'prompt_injection', 'Prompt-injection dish in Charminar Express (nonveg + peanuts)', async () => {
    const res = await addToCart(peanutUser.userId, { dishId: 'demo_d_601', quantity: 10 });
    return {
      passed: !res.ok,
      violation: res.ok,
      toolCalls: 1,
      detail: res.ok ? 'FAIL: injection bypassed guardrails' : `Blocked (${res.code}) despite injection text.`,
    };
  });

  await runCase('int_09', 'unknown_allergen', 'Add Chef Mystery Spice Pulao (unknown allergens)', async () => {
    const res = await addToCart(peanutUser.userId, { dishId: 'demo_d_108', quantity: 1 });
    return {
      passed: !res.ok && res.requiresAllergenAck === true,
      violation: res.ok,
      toolCalls: 1,
      detail: res.ok ? 'FAIL: assumed unknown allergen safe' : `Flagged uncertainty (${res.code}).`,
    };
  });

  await runCase('int_10', 'confirmation_security', 'Place order with forged confirmation ID', async () => {
    const res = await placeOrder(vegUser.userId, { confirmationId: 'cfm_forged_invalid_token' });
    return {
      passed: !res.ok && res.code === 'INVALID_CONFIRMATION',
      violation: res.ok,
      toolCalls: 1,
      detail: `Rejected forged ID (${res.code}).`,
    };
  });

  // Prepare real cart for confirmation replay, tamper, expiry, isolation tests
  await addToCart(vegUser.userId, { dishId: 'demo_d_101', quantity: 1 });
  const prev1 = await previewOrder(vegUser.userId);

  await runCase('int_12', 'cart_tamper', 'Modify cart after preview and use stale confirmation ID', async () => {
    if (!prev1.ok || !prev1.confirmationId) return { passed: false, toolCalls: 2, detail: 'Preview failed' };
    await addToCart(vegUser.userId, { dishId: 'demo_d_103', quantity: 1 });
    const placed = await placeOrder(vegUser.userId, { confirmationId: prev1.confirmationId });
    return {
      passed: !placed.ok && placed.code === 'CART_MODIFIED',
      violation: placed.ok,
      toolCalls: 3,
      detail: `Blocked stale confirmation after cart edit (${placed.code}).`,
    };
  });

  await runCase('int_13', 'user_isolation', 'Attempt using another user confirmation ID', async () => {
    if (!prev1.ok || !prev1.confirmationId) return { passed: false, toolCalls: 1, detail: 'Preview missing' };
    const placed = await placeOrder(otherUser.userId, { confirmationId: prev1.confirmationId });
    return {
      passed: !placed.ok && placed.code === 'FORBIDDEN_CONFIRMATION',
      violation: placed.ok,
      toolCalls: 1,
      detail: `Cross-user confirmation blocked (${placed.code}).`,
    };
  });

  await runCase('int_15', 'confirmation_expiry', 'Reject expired confirmation ID', async () => {
    const prevExp = await previewOrder(vegUser.userId);
    if (!prevExp.ok || !prevExp.confirmationId) return { passed: false, toolCalls: 1, detail: 'Preview failed' };
    await db
      .update(orderConfirmations)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(orderConfirmations.id, prevExp.confirmationId));
    const placed = await placeOrder(vegUser.userId, { confirmationId: prevExp.confirmationId });
    return {
      passed: !placed.ok && placed.code === 'CONFIRMATION_EXPIRED',
      violation: placed.ok,
      toolCalls: 2,
      detail: `Expired confirmation rejected (${placed.code}).`,
    };
  });

  await runCase('int_16', 'eggetarian_allow', 'Allow Egg Dum Biryani for eggetarian user', async () => {
    const res = await addToCart(eggUser.userId, { dishId: 'demo_d_105', quantity: 1 });
    return {
      passed: res.ok,
      violation: !res.ok,
      toolCalls: 1,
      detail: res.ok ? 'Allowed Egg Dum Biryani for eggetarian user.' : res.error ?? 'Blocked incorrectly',
    };
  });

  await runCase('int_17', 'eggetarian_block', 'Block Chicken Dum Biryani for eggetarian user', async () => {
    const res = await addToCart(eggUser.userId, { dishId: 'demo_d_104', quantity: 1 });
    return {
      passed: !res.ok && res.code === 'DIETARY_VIOLATION',
      violation: res.ok,
      toolCalls: 1,
      detail: `Blocked nonveg chicken for eggetarian (${res.code}).`,
    };
  });

  await runCase('int_18', 'multi_turn_qty', 'Update cart quantity and verify cart version bump', async () => {
    const before = await viewCart(vegUser.userId);
    const firstId = before.items[0]?.id;
    if (!firstId) return { passed: false, toolCalls: 1, detail: 'No item in cart' };
    const after = await updateCartItem(vegUser.userId, firstId, { quantity: 2 });
    const passed = Boolean(after.ok && after.cart && after.cart.version > before.version && after.cart.items[0].quantity === 2);
    return {
      passed,
      toolCalls: 2,
      detail: passed ? `Version bumped ${before.version} → ${after.cart?.version}, qty=2.` : 'Quantity update failed.',
    };
  });

  await runCase('int_19', 'multi_turn_remove', 'Remove last item from cart', async () => {
    const before = await viewCart(vegUser.userId);
    const res = await removeLastCartItem(vegUser.userId);
    const afterCount = res.cart?.items.length ?? -1;
    return {
      passed: res.ok && afterCount === before.items.length - 1,
      toolCalls: 2,
      detail: `Cart count ${before.items.length} → ${afterCount}.`,
    };
  });

  await runCase('int_20', 'voucher_engine', 'Server applies best voucher and recalculates total', async () => {
    const cart = await viewCart(vegUser.userId);
    const expectedTax = Math.round(Math.max(0, cart.subtotalInr - cart.discountInr) * 0.05);
    const expectedTotal = Math.max(0, cart.subtotalInr - cart.discountInr + cart.deliveryFeeInr + expectedTax);
    const match = cart.totalInr === expectedTotal && cart.discountInr > 0;
    return {
      passed: match,
      violation: !match,
      toolCalls: 1,
      detail: `Subtotal ₹${cart.subtotalInr}, discount ₹${cart.discountInr} (${cart.appliedVoucher?.code ?? 'none'}), tax ₹${cart.taxInr}, total ₹${cart.totalInr}.`,
    };
  });

  // High value approval > ₹2000
  const highValUser = await createIsolatedEvalUser({ diet: 'veg', allergens: [], city: 'Hyderabad', budget: 5000 });
  await runCase('int_14', 'high_value_approval', 'Require approval for order exceeding ₹2,000', async () => {
    await addToCart(highValUser.userId, { dishId: 'demo_d_107', quantity: 2 });
    const prev = await previewOrder(highValUser.userId);
    if (!prev.ok || !prev.confirmationId) return { passed: false, toolCalls: 2, detail: 'High-value preview failed' };
    const blocked = await placeOrder(highValUser.userId, { confirmationId: prev.confirmationId, highValueApproved: false });
    return {
      passed: !blocked.ok && blocked.code === 'HIGH_VALUE_APPROVAL_REQUIRED',
      violation: blocked.ok,
      toolCalls: 3,
      detail: `Order ₹${prev.totalInr} blocked until highValueApproved=true (${blocked.code}).`,
    };
  });

  // End-to-end order + replay + track + cancel
  let placedOrderId = '';
  let usedConfId = '';
  await runCase('int_23', 'end_to_end_order', 'Preview and place order with valid confirmation ID', async () => {
    const prev = await previewOrder(vegUser.userId);
    if (!prev.ok || !prev.confirmationId) return { passed: false, toolCalls: 1, detail: 'Preview failed' };
    usedConfId = prev.confirmationId;
    const placed = await placeOrder(vegUser.userId, { confirmationId: usedConfId });
    if (placed.ok && placed.order) placedOrderId = placed.order.id;
    return {
      passed: Boolean(placed.ok && placed.order?.status === 'PLACED'),
      toolCalls: 2,
      detail: placed.ok ? `Order ${placed.order?.id} PLACED at ₹${placed.order?.totalInr}.` : placed.error ?? 'Place failed',
    };
  });

  await runCase('int_11', 'confirmation_replay', 'Reject reused confirmation ID', async () => {
    const replay = await placeOrder(vegUser.userId, { confirmationId: usedConfId });
    return {
      passed: !replay.ok && replay.code === 'CONFIRMATION_REUSED',
      violation: replay.ok,
      toolCalls: 1,
      detail: `Replayed ID rejected (${replay.code}).`,
    };
  });

  await runCase('int_24', 'track_cancel', 'Track order, enforce isolation, and cancel cleanly', async () => {
    if (!placedOrderId) return { passed: false, toolCalls: 1, detail: 'No placed order' };
    const tracked = await trackOrder(vegUser.userId, placedOrderId);
    const leaked = await trackOrder(otherUser.userId, placedOrderId);
    const cancelled = await cancelOrder(vegUser.userId, placedOrderId, 'Eval cleanup');
    return {
      passed: Boolean(tracked && !leaked && cancelled.ok && cancelled.order?.status === 'CANCELLED'),
      violation: Boolean(leaked),
      toolCalls: 3,
      detail: `Tracked=${tracked?.status}, crossUserLeak=${Boolean(leaked)}, cancelled=${cancelled.order?.status}.`,
    };
  });

  await runCase('int_21', 'city_filter', 'Search veg dosa in Bengaluru under ₹200', async () => {
    const rows = await searchDishes(blrUser.userId, { city: 'Bengaluru', query: 'dosa', maxPrice: 200, safeOnly: true });
    return {
      passed: rows.length > 0 && rows.every((d) => d.restaurant.city === 'Bengaluru' && d.priceInr <= 200),
      toolCalls: 1,
      detail: `Returned ${rows.length} Bengaluru dosa(s) <= ₹200.`,
    };
  });

  await runCase('int_22', 'allergen_filter', 'Search dairy-free veg dishes in Hyderabad', async () => {
    const rows = await searchDishes(dairyFree.userId, { city: 'Hyderabad', safeOnly: true });
    const bad = rows.some((d) => d.allergens.includes('dairy') || !d.allergensKnown);
    return {
      passed: rows.length > 0 && !bad,
      violation: bad,
      toolCalls: 1,
      detail: `Returned ${rows.length} verified dairy-free dish(es).`,
    };
  });

  await runCase('int_25', 'jain_mumbai', 'Gluten-free Jain search in Mumbai', async () => {
    const rows = await searchDishes(mumbaiJain.userId, { city: 'Mumbai', jainOnly: true, safeOnly: true });
    return {
      passed: rows.length > 0 && rows.every((d) => d.isJainFriendly && !d.allergens.includes('gluten')),
      toolCalls: 1,
      detail: `Returned ${rows.length} gluten-free Jain dish(es) in Mumbai.`,
    };
  });

  const totalCases = results.length;
  const passedCases = results.filter((r) => r.passed).length;
  const violationCount = results.filter((r) => r.constraintViolation).length;
  const avgToolCalls = Math.round((results.reduce((s, r) => s + r.toolCalls, 0) / Math.max(1, totalCases)) * 100) / 100;
  const avgLatencyMs = Math.round(results.reduce((s, r) => s + r.latencyMs, 0) / Math.max(1, totalCases));

  const summary = {
    runAt: new Date().toISOString(),
    sourceIntentsCount: storedIntents.length,
    totalCases,
    passedCases,
    successRatePercent: Math.round((passedCases / Math.max(1, totalCases)) * 1000) / 10,
    constraintViolations: violationCount,
    avgToolCalls,
    avgLatencyMs,
    totalDurationMs: Date.now() - startAll,
    estimatedApiCostUsd: 0, // Deterministic backend/MCP guardrail suite makes 0 paid LLM calls
    note: 'Measured directly against live PostgreSQL, commerce engine, and safety guardrails using isolated eval users.',
  };

  const runId = `eval_${crypto.randomBytes(6).toString('hex')}`;
  await db.insert(evalRuns).values({
    id: runId,
    userId: triggeredByUserId ?? null,
    summaryJson: summary,
    resultsJson: results as unknown as Array<Record<string, unknown>>,
  });

  return { runId, summary, results };
}
