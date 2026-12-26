import React, { useEffect, useState } from 'react';
import { CheckCircle2, Minus, Plus, RefreshCw, Trash2, Users } from 'lucide-react';
import {
  apiFetch,
  getAuthToken,
  type CartView,
  type OrderPreviewPayload,
  type OrderRecord,
} from '../lib/api.ts';

export function CartViewPage({
  isSignedIn,
  cart,
  onCartUpdated,
  onOrderPlaced,
  onDiscover,
  onGoToAuth,
  onToast,
}: {
  isSignedIn: boolean;
  cart: CartView | null;
  onCartUpdated: (c: CartView) => void;
  onOrderPlaced: (o: OrderRecord) => void;
  onDiscover: () => void;
  onGoToAuth: () => void;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [preview, setPreview] = useState<OrderPreviewPayload | null>(null);
  const [highValueAck, setHighValueAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [couponInput, setCouponInput] = useState('');

  if (!isSignedIn) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 text-center sm:px-6">
        <h1 className="font-display text-3xl font-semibold text-[#1C1917]">Your Smart Cart</h1>
        <p className="mt-2 text-sm text-[#57534E]">Sign in to manage items, check voucher savings, and confirm orders securely.</p>
        <button onClick={onGoToAuth} className="mt-5 rounded-xl bg-[#1C1917] px-6 py-2.5 text-sm font-semibold text-white">
          Sign in
        </button>
      </div>
    );
  }

  async function updateQty(itemId: number, qty: number) {
    setPreview(null);
    const res = await apiFetch<{ ok: boolean; cart?: CartView }>(`/api/cart/items/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity: qty }),
    });
    if (res.ok && res.data.cart) onCartUpdated(res.data.cart);
  }

  async function swapItem(cartItemId: number, newDishId: string) {
    setPreview(null);
    const res = await apiFetch<{ ok: boolean; cart?: CartView; error?: string }>('/api/cart/swap', {
      method: 'POST',
      body: JSON.stringify({ cartItemId, newDishId }),
    });
    if (res.ok && res.data.cart) {
      onCartUpdated(res.data.cart);
      onToast('success', 'Swapped to the safer cheaper option.');
    } else {
      onToast('error', res.data.error || 'Swap failed.');
    }
  }

  async function applyVoucher(code: string | null) {
    setPreview(null);
    const res = await apiFetch<CartView>('/api/cart/voucher', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
    if (res.ok) {
      onCartUpdated(res.data);
      setCouponInput('');
      onToast('info', code ? `Updated voucher selection (${code}).` : 'Reset to best eligible voucher.');
    }
  }

  async function handlePreview() {
    setBusy(true);
    const res = await apiFetch<OrderPreviewPayload & { error?: string }>('/api/orders/preview', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    setBusy(false);
    if (!res.ok || !res.data.ok) {
      onToast('error', res.data.error || 'Cannot preview order.');
      return;
    }
    setPreview(res.data);
    setHighValueAck(false);
  }

  async function handlePlaceOrder() {
    if (!preview) return;
    setBusy(true);
    const res = await apiFetch<{ ok: boolean; order?: OrderRecord; error?: string }>('/api/orders/place', {
      method: 'POST',
      body: JSON.stringify({
        confirmationId: preview.confirmationId,
        highValueApproved: preview.requiresHighValueApproval ? highValueAck : false,
      }),
    });
    setBusy(false);
    if (!res.ok || !res.data.order) {
      onToast('error', res.data.error || 'Order placement failed.');
      return;
    }
    setPreview(null);
    onToast('success', `Order ${res.data.order.id} confirmed!`);
    onOrderPlaced(res.data.order);
  }

  if (!cart || cart.items.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 text-center sm:px-6">
        <h1 className="font-display text-3xl font-semibold text-[#1C1917]">Your cart is empty</h1>
        <p className="mt-2 text-sm text-[#57534E]">Browse kitchens or ask Genie AI to build a meal under your budget.</p>
        <button onClick={onDiscover} className="mt-5 rounded-xl bg-[#E85D2A] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#C84617]">
          Explore restaurants
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto grid max-w-6xl gap-8 px-4 py-8 sm:px-6 lg:grid-cols-12">
      <div className="lg:col-span-7">
        <div className="flex items-baseline justify-between border-b border-[#E7E0D5] pb-4">
          <div>
            <h1 className="font-display text-3xl font-semibold text-[#1C1917]">Smart Cart</h1>
            <p className="mt-1 text-sm text-[#57534E]">
              {cart.restaurant?.name} · {cart.etaMinutes} min ETA · Cart v{cart.version}
            </p>
          </div>
          <button
            onClick={() => void apiFetch<CartView>('/api/cart/clear', { method: 'POST' }).then((r) => r.ok && onCartUpdated(r.data))}
            className="text-xs font-medium text-[#78716C] hover:text-[#991B1B]"
          >
            Clear cart
          </button>
        </div>

        <div className="mt-4 divide-y divide-[#E7E0D5] rounded-2xl border border-[#E7E0D5] bg-white">
          {cart.items.map((it) => (
            <div key={it.id} className="flex items-center justify-between gap-4 p-5">
              <div>
                <h2 className="text-sm font-semibold text-[#1C1917]">{it.name}</h2>
                <p className="mt-0.5 text-xs text-[#57534E]">
                  {it.dietType} · {it.spiceLevel} · ₹{it.unitPriceInr} each
                </p>
              </div>
              <div className="flex items-center gap-3">
                <div className="flex items-center rounded-lg border border-[#DDD4C7]">
                  <button
                    onClick={() => void updateQty(it.id, it.quantity - 1)}
                    className="p-2 text-[#57534E] hover:text-[#1C1917]"
                    aria-label="Decrease quantity"
                  >
                    {it.quantity === 1 ? <Trash2 className="h-3.5 w-3.5" /> : <Minus className="h-3.5 w-3.5" />}
                  </button>
                  <span className="w-7 text-center text-sm font-semibold tabular-nums">{it.quantity}</span>
                  <button
                    onClick={() => void updateQty(it.id, it.quantity + 1)}
                    className="p-2 text-[#57534E] hover:text-[#1C1917]"
                    aria-label="Increase quantity"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
                <span className="w-16 text-right text-sm font-semibold tabular-nums">₹{it.lineTotalInr}</span>
              </div>
            </div>
          ))}
        </div>

        {cart.cheaperSwaps.length > 0 && (
          <div className="mt-6 rounded-2xl border border-[#E7E0D5] bg-[#FAF8F5] p-5">
            <h3 className="text-sm font-semibold text-[#1C1917]">Smart Savings Suggestions</h3>
            <div className="mt-3 space-y-3">
              {cart.cheaperSwaps.map((sw) => (
                <div key={sw.cartItemId} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-xs text-[#57534E]">{sw.reason}</p>
                  <button
                    onClick={() => void swapItem(sw.cartItemId, sw.suggestedDishId)}
                    className="shrink-0 rounded-lg border border-[#1C1917] px-3 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#1C1917] hover:text-white"
                  >
                    Swap & save ₹{sw.savingsInr}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Authoritative Server Checkout Summary */}
      <div className="lg:col-span-5">
        <div className="rounded-2xl border border-[#E7E0D5] bg-white p-6">
          <h2 className="font-display text-xl font-semibold text-[#1C1917]">Bill Breakdown</h2>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (couponInput.trim()) void applyVoucher(couponInput.trim());
            }}
            className="mt-4 flex gap-2"
          >
            <input
              type="text"
              value={couponInput}
              onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
              placeholder="Coupon code (e.g. GENIE50)"
              className="h-10 flex-1 rounded-lg border border-[#DDD4C7] px-3 font-mono text-xs uppercase focus:border-[#E85D2A] focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-lg bg-[#1C1917] px-4 text-xs font-semibold text-white"
            >
              Apply
            </button>
          </form>

          <div className="mt-5 space-y-2 border-t border-[#F3EFE8] pt-4 text-sm tabular-nums text-[#57534E]">
            <div className="flex justify-between"><span>Item subtotal</span><span>₹{cart.subtotalInr}</span></div>
            {cart.discountInr > 0 && (
              <div className="flex justify-between text-[#2F6F4E]">
                <span>Discount ({cart.appliedVoucher?.code})</span>
                <span>−₹{cart.discountInr}</span>
              </div>
            )}
            <div className="flex justify-between"><span>Delivery fee ({cart.distanceKm} km)</span><span>₹{cart.deliveryFeeInr}</span></div>
            <div className="flex justify-between"><span>Taxes (5% GST)</span><span>₹{cart.taxInr}</span></div>
            <div className="flex justify-between border-t border-[#E7E0D5] pt-3 text-base font-semibold text-[#1C1917]">
              <span>Server Total</span>
              <span>₹{cart.totalInr}</span>
            </div>
          </div>

          {cart.budgetExceeded && (
            <p className="mt-3 rounded-lg bg-[#FFF4EE] px-3 py-2 text-xs text-[#9A3412]">
              This order exceeds your default budget of ₹{cart.budgetInr}. Consider a swap above to save money.
            </p>
          )}

          {!preview ? (
            <button
              disabled={busy}
              onClick={() => void handlePreview()}
              className="mt-5 w-full rounded-xl bg-[#1C1917] py-3 text-sm font-semibold text-white transition-colors hover:bg-[#342F2B] disabled:opacity-50"
            >
              {busy ? 'Generating secure preview...' : 'Generate Order Preview'}
            </button>
          ) : (
            <div className="mt-5 rounded-xl border border-[#E85D2A]/40 bg-[#FFF8F5] p-4">
              <div className="text-xs font-semibold text-[#1C1917]">
                Secure confirmation ready (expires in 5 min)
              </div>
              <div className="mt-1 font-mono text-[11px] text-[#78716C] truncate">
                {preview.confirmationId}
              </div>
              <div className="mt-2 text-xs text-[#57534E]">
                Delivering to: {preview.deliveryAddress}
              </div>
              {preview.requiresHighValueApproval && (
                <label className="mt-3 flex items-center gap-2 text-xs font-medium text-[#9A3412]">
                  <input
                    type="checkbox"
                    checked={highValueAck}
                    onChange={(e) => setHighValueAck(e.target.checked)}
                    className="h-4 w-4 accent-[#E85D2A]"
                  />
                  Approve high-value order exceeding ₹2,000 (₹{preview.totalInr})
                </label>
              )}
              <button
                disabled={busy || (preview.requiresHighValueApproval && !highValueAck)}
                onClick={() => void handlePlaceOrder()}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[#E85D2A] py-3 text-sm font-semibold text-white hover:bg-[#C84617] disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                {busy ? 'Placing...' : `Confirm & Place Order (₹${preview.totalInr})`}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function OrdersView({
  isSignedIn,
  selectedOrderId,
  onSelectOrder,
  onReorderDish,
  onGoToAuth,
  onToast,
}: {
  isSignedIn: boolean;
  selectedOrderId: string | null;
  onSelectOrder: (id: string | null) => void;
  onReorderDish: (dishId: string) => Promise<void>;
  onGoToAuth: () => void;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [tracked, setTracked] = useState<OrderRecord | null>(null);
  const [loading, setLoading] = useState(false);

  async function loadOrders() {
    if (!isSignedIn) return;
    setLoading(true);
    const res = await apiFetch<{ orders: OrderRecord[] }>('/api/orders');
    if (res.ok) setOrders(res.data.orders || []);
    setLoading(false);
  }

  async function loadOrderDetail(id: string) {
    const res = await apiFetch<OrderRecord>(`/api/orders/${encodeURIComponent(id)}`);
    if (res.ok) setTracked(res.data);
  }

  useEffect(() => {
    void loadOrders();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSignedIn]);

  useEffect(() => {
    if (!selectedOrderId || !isSignedIn) {
      setTracked(null);
      return;
    }
    void loadOrderDetail(selectedOrderId);

    const token = getAuthToken();
    if (!token) return;
    const es = new EventSource(`/api/orders/${encodeURIComponent(selectedOrderId)}/stream?token=${encodeURIComponent(token)}`);
    es.onmessage = () => {
      void loadOrderDetail(selectedOrderId);
      void loadOrders();
    };
    return () => es.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedOrderId, isSignedIn]);

  if (!isSignedIn) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 text-center sm:px-6">
        <h1 className="font-display text-3xl font-semibold text-[#1C1917]">Orders & Live Tracking</h1>
        <p className="mt-2 text-sm text-[#57534E]">Sign in to track active deliveries and reorder past meals.</p>
        <button onClick={onGoToAuth} className="mt-5 rounded-xl bg-[#1C1917] px-6 py-2.5 text-sm font-semibold text-white">
          Sign in
        </button>
      </div>
    );
  }

  async function simulateNext(id: string) {
    const res = await apiFetch<{ ok: boolean; order?: OrderRecord }>(`/api/orders/${encodeURIComponent(id)}/simulate-next`, {
      method: 'POST',
    });
    if (res.ok) {
      await loadOrderDetail(id);
      await loadOrders();
      onToast('info', `Simulated status: ${res.data.order?.status}`);
    }
  }

  async function handleCancel(id: string) {
    const res = await apiFetch<{ ok: boolean; error?: string }>(`/api/orders/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason: 'User requested cancellation' }),
    });
    if (!res.ok) {
      onToast('error', res.data.error || 'Could not cancel order.');
      return;
    }
    onToast('success', 'Order cancelled.');
    await loadOrderDetail(id);
    await loadOrders();
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="flex items-center justify-between border-b border-[#E7E0D5] pb-4">
        <h1 className="font-display text-3xl font-semibold text-[#1C1917]">Orders & Live Tracking</h1>
        <button onClick={() => void loadOrders()} className="flex items-center gap-1.5 text-sm text-[#57534E] hover:text-[#1C1917]">
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {tracked && (
        <section className="mt-6 rounded-2xl border border-[#E7E0D5] bg-white p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="font-mono text-xs text-[#E85D2A]">{tracked.id}</p>
              <h2 className="mt-1 font-display text-2xl font-semibold text-[#1C1917]">
                {tracked.restaurantName}
              </h2>
              <p className="text-sm text-[#57534E] tabular-nums">
                Status: {tracked.status} · ETA {tracked.etaMinutes} min · Total ₹{tracked.totalInr}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {tracked.status !== 'DELIVERED' && tracked.status !== 'CANCELLED' && (
                <button
                  onClick={() => void simulateNext(tracked.id)}
                  className="rounded-lg border border-[#1C1917] px-3 py-2 text-xs font-semibold text-[#1C1917] hover:bg-[#1C1917] hover:text-white"
                >
                  Simulate next status
                </button>
              )}
              {tracked.canCancel && (
                <button
                  onClick={() => void handleCancel(tracked.id)}
                  className="rounded-lg border border-[#DC2626] px-3 py-2 text-xs font-semibold text-[#DC2626] hover:bg-[#FEF2F2]"
                >
                  Cancel order
                </button>
              )}
            </div>
          </div>

          {tracked.timeline && tracked.status !== 'CANCELLED' && (
            <div className="mt-6 grid grid-cols-5 gap-2 text-center">
              {tracked.timeline.map((step) => (
                <div key={step.status}>
                  <div className={`h-1.5 rounded-full ${step.completed ? 'bg-[#E85D2A]' : 'bg-[#EFEAE2]'}`} />
                  <div className={`mt-2 text-[11px] font-medium ${step.active ? 'text-[#E85D2A]' : step.completed ? 'text-[#1C1917]' : 'text-[#A8A29E]'}`}>
                    {step.status.replace(/_/g, ' ')}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="mt-5 border-t border-[#F3EFE8] pt-4 text-xs text-[#57534E]">
            Live SSE stream connected · Delivery address: {tracked.deliveryAddress}
          </div>
        </section>
      )}

      {loading ? (
        <div className="mt-6 h-40 animate-pulse rounded-2xl bg-[#EFEAE2]" />
      ) : orders.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-[#E7E0D5] bg-white p-10 text-center text-sm text-[#57534E]">
          No orders yet. Once you confirm a preview, live tracking appears here.
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          {orders.map((o) => (
            <div key={o.id} className="rounded-2xl border border-[#E7E0D5] bg-white p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-[#78716C]">{o.id}</span>
                    <span className="text-xs font-semibold text-[#E85D2A]">{o.status}</span>
                  </div>
                  <h3 className="mt-1 text-base font-semibold text-[#1C1917]">{o.restaurantName}</h3>
                  <p className="mt-0.5 text-xs text-[#57534E] tabular-nums">
                    {o.items.map((i) => `${i.quantity}× ${i.dishName}`).join(', ')} · ₹{o.totalInr}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => onSelectOrder(o.id)}
                    className="rounded-lg bg-[#1C1917] px-3 py-2 text-xs font-semibold text-white"
                  >
                    Track live
                  </button>
                  {o.items[0] && (
                    <button
                      onClick={() => void onReorderDish(o.items[0].dishId)}
                      className="rounded-lg border border-[#DDD4C7] px-3 py-2 text-xs font-semibold text-[#1C1917] hover:bg-[#F3EFE8]"
                    >
                      Reorder
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface GroupData {
  id: string;
  shareCode: string;
  title: string;
  status: string;
  subtotalInr: number;
  members: Array<{ userId: number; displayName: string; role: string }>;
  items: Array<{ id: number; dishName: string; quantity: number; unitPriceInr: number; addedByName: string }>;
  splitSummary: Array<{ userId: number; name: string; amountInr: number; itemsCount: number }>;
}

export function GroupOrderView({
  isSignedIn,
  onGoToAuth,
  onToast,
}: {
  isSignedIn: boolean;
  onGoToAuth: () => void;
  onToast: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [groups, setGroups] = useState<GroupData[]>([]);
  const [title, setTitle] = useState('Friday Team Lunch');
  const [joinCode, setJoinCode] = useState('');
  const [quickDishId, setQuickDishId] = useState('demo_d_101');

  async function loadGroups() {
    if (!isSignedIn) return;
    const res = await apiFetch<{ groups: GroupData[] }>('/api/groups');
    if (res.ok) setGroups(res.data.groups || []);
  }

  useEffect(() => {
    void loadGroups();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSignedIn]);

  if (!isSignedIn) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 text-center sm:px-6">
        <h1 className="font-display text-3xl font-semibold text-[#1C1917]">Group Ordering</h1>
        <p className="mt-2 text-sm text-[#57534E]">Sign in to create or join a shared cart with split-bill totals.</p>
        <button onClick={onGoToAuth} className="mt-5 rounded-xl bg-[#1C1917] px-6 py-2.5 text-sm font-semibold text-white">
          Sign in
        </button>
      </div>
    );
  }

  async function createGroup() {
    const res = await apiFetch<GroupData>('/api/groups', {
      method: 'POST',
      body: JSON.stringify({ title }),
    });
    if (res.ok) {
      onToast('success', `Created group ${res.data.shareCode}`);
      void loadGroups();
    }
  }

  async function joinGroup() {
    const res = await apiFetch<GroupData & { error?: string }>('/api/groups/join', {
      method: 'POST',
      body: JSON.stringify({ shareCode: joinCode }),
    });
    if (!res.ok) onToast('error', res.data.error || 'Could not join group.');
    else {
      onToast('success', `Joined ${res.data.title}`);
      setJoinCode('');
      void loadGroups();
    }
  }

  async function addSampleDish(shareCode: string) {
    const res = await apiFetch(`/api/groups/${encodeURIComponent(shareCode)}/items`, {
      method: 'POST',
      body: JSON.stringify({ dishId: quickDishId, quantity: 1 }),
    });
    if (res.ok) {
      onToast('success', 'Added item to shared cart.');
      void loadGroups();
    }
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="flex items-center gap-2">
        <Users className="h-6 w-6 text-[#E85D2A]" />
        <h1 className="font-display text-3xl font-semibold text-[#1C1917]">Group Ordering</h1>
      </div>
      <p className="mt-1 text-sm text-[#57534E]">
        Create a shared cart, share the invite code, track who added each dish, and calculate automatic per-person split bills.
      </p>

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-[#E7E0D5] bg-white p-5">
          <h2 className="text-sm font-semibold text-[#1C1917]">Start a new group order</h2>
          <div className="mt-3 flex gap-2">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="h-10 flex-1 rounded-lg border border-[#DDD4C7] px-3 text-sm"
            />
            <button onClick={() => void createGroup()} className="rounded-lg bg-[#E85D2A] px-4 text-xs font-semibold text-white">
              Create
            </button>
          </div>
        </div>
        <div className="rounded-2xl border border-[#E7E0D5] bg-white p-5">
          <h2 className="text-sm font-semibold text-[#1C1917]">Join with share code</h2>
          <div className="mt-3 flex gap-2">
            <input
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="e.g. A1B2C3"
              className="h-10 flex-1 rounded-lg border border-[#DDD4C7] px-3 font-mono text-sm uppercase"
            />
            <button onClick={() => void joinGroup()} className="rounded-lg bg-[#1C1917] px-4 text-xs font-semibold text-white">
              Join
            </button>
          </div>
        </div>
      </div>

      <div className="mt-8 space-y-5">
        {groups.map((g) => (
          <div key={g.id} className="rounded-2xl border border-[#E7E0D5] bg-white p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h3 className="font-display text-xl font-semibold text-[#1C1917]">{g.title}</h3>
                <p className="text-xs text-[#57534E]">
                  Invite code: <span className="font-mono font-semibold text-[#E85D2A]">{g.shareCode}</span> · {g.members.length} member(s)
                </p>
              </div>
              <div className="text-sm font-semibold tabular-nums text-[#1C1917]">
                Shared Subtotal: ₹{g.subtotalInr}
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <select
                value={quickDishId}
                onChange={(e) => setQuickDishId(e.target.value)}
                className="h-9 rounded-lg border border-[#DDD4C7] px-3 text-xs"
              >
                <option value="demo_d_101">Subz Zafrani Biryani (₹249)</option>
                <option value="demo_d_102">Paneer Tikka Masala (₹279)</option>
                <option value="demo_d_201">Ghee Roast Masala Dosa (₹149)</option>
                <option value="demo_d_301">Jain Paneer Butter Masala (₹269)</option>
              </select>
              <button
                onClick={() => void addSampleDish(g.shareCode)}
                className="rounded-lg bg-[#E85D2A] px-3 py-1.5 text-xs font-semibold text-white"
              >
                Add dish to group
              </button>
            </div>

            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div>
                <h4 className="text-xs font-semibold text-[#57534E]">Items added</h4>
                <div className="mt-2 space-y-1 text-xs tabular-nums">
                  {g.items.length === 0 ? (
                    <p className="text-[#A8A29E]">No dishes added yet.</p>
                  ) : (
                    g.items.map((it) => (
                      <div key={it.id} className="flex justify-between">
                        <span>{it.quantity}× {it.dishName} ({it.addedByName})</span>
                        <span>₹{it.unitPriceInr * it.quantity}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
              <div>
                <h4 className="text-xs font-semibold text-[#57534E]">Split-bill summary</h4>
                <div className="mt-2 space-y-1 text-xs tabular-nums">
                  {g.splitSummary.map((s) => (
                    <div key={s.userId} className="flex justify-between">
                      <span>{s.name} ({s.itemsCount} item{s.itemsCount === 1 ? '' : 's'})</span>
                      <span className="font-semibold">₹{s.amountInr}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
