import React, { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { apiFetch, type DishItem } from '../lib/api.ts';

export function CompareView({
  dishes,
  onRemove,
  onAddDish,
  onDiscover,
}: {
  dishes: DishItem[];
  onRemove: (id: string) => void;
  onAddDish: (dishId: string) => Promise<void>;
  onDiscover: () => void;
}) {
  const [priority, setPriority] = useState<'cheapest' | 'fastest' | 'rated'>('cheapest');

  const cheapestId =
    dishes.length > 0
      ? [...dishes].sort((a, b) => (a.estimatedTotalInr ?? a.priceInr) - (b.estimatedTotalInr ?? b.priceInr))[0].id
      : null;
  const fastestId =
    dishes.length > 0
      ? [...dishes].sort((a, b) => (a.etaMinutes ?? 30) - (b.etaMinutes ?? 30))[0].id
      : null;
  const ratedId =
    dishes.length > 0
      ? [...dishes].sort((a, b) => b.rating - a.rating)[0].id
      : null;

  const activeWinnerId =
    priority === 'cheapest' ? cheapestId : priority === 'fastest' ? fastestId : ratedId;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="flex flex-col gap-4 border-b border-[#E7E0D5] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#1C1917]">Smart Dish Comparison</h1>
          <p className="mt-1 text-sm text-[#57534E]">
            Compare dishes side by side across kitchens using server-calculated ETA, allergens, spice level, and estimated total cost.
          </p>
        </div>

        <div className="flex items-center rounded-lg bg-[#EFEAE2] p-0.5 text-xs font-medium">
          {[
            { k: 'cheapest' as const, label: 'Cheapest' },
            { k: 'fastest' as const, label: 'Fastest' },
            { k: 'rated' as const, label: 'Highest-rated' },
          ].map((opt) => (
            <button
              key={opt.k}
              onClick={() => setPriority(opt.k)}
              className={`rounded-md px-3 py-1.5 transition-colors whitespace-nowrap ${
                priority === opt.k ? 'bg-white text-[#1C1917] shadow-sm' : 'text-[#57534E]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {dishes.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-[#E7E0D5] bg-white p-10 text-center">
          <p className="text-sm text-[#57534E]">
            Select two or more dishes from Discovery or any restaurant menu using &ldquo;Compare&rdquo;.
          </p>
          <button
            onClick={onDiscover}
            className="mt-4 rounded-xl bg-[#E85D2A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#C84617]"
          >
            Browse dishes
          </button>
        </div>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-2xl border border-[#E7E0D5] bg-white">
          <table className="w-full min-w-[780px] text-left text-sm">
            <thead className="border-b border-[#E7E0D5] bg-[#FAF8F5] text-xs font-semibold text-[#57534E]">
              <tr>
                <th className="px-4 py-3">Dish & Kitchen</th>
                <th className="px-4 py-3">Price</th>
                <th className="px-4 py-3">Est. Total</th>
                <th className="px-4 py-3">Rating</th>
                <th className="px-4 py-3">ETA / Prep</th>
                <th className="px-4 py-3">Diet & Spice</th>
                <th className="px-4 py-3">Allergens</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3EFE8]">
              {dishes.map((d) => {
                const isWinner = d.id === activeWinnerId;
                return (
                  <tr key={d.id} className={isWinner ? 'bg-[#FFF7F3]' : ''}>
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-[#1C1917]">
                        {d.name}
                        {isWinner && (
                          <span className="ml-2 text-xs font-medium text-[#E85D2A]">
                            Best {priority}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#78716C]">{d.restaurant?.name ?? 'Kitchen'}</div>
                    </td>
                    <td className="px-4 py-3.5 tabular-nums font-medium">₹{d.priceInr}</td>
                    <td className="px-4 py-3.5 tabular-nums font-semibold">
                      ₹{d.estimatedTotalInr ?? d.priceInr + 39}
                    </td>
                    <td className="px-4 py-3.5 tabular-nums">{d.rating.toFixed(1)}</td>
                    <td className="px-4 py-3.5 tabular-nums text-[#57534E]">
                      {d.etaMinutes ?? d.prepTimeMins + 12}m / {d.prepTimeMins}m prep
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#57534E]">
                      {d.dietType}{d.isJainFriendly ? ' · Jain' : ''} · {d.spiceLevel}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#57534E]">
                      {d.allergensKnown
                        ? d.allergens.length > 0
                          ? d.allergens.join(', ')
                          : 'None listed'
                        : 'Unknown (verify)'}
                    </td>
                    <td className="px-4 py-3.5 text-right whitespace-nowrap">
                      <button
                        onClick={() => void onAddDish(d.id)}
                        className="rounded-lg bg-[#E85D2A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#C84617]"
                      >
                        Add
                      </button>
                      <button
                        onClick={() => onRemove(d.id)}
                        aria-label={`Remove ${d.name} from comparison`}
                        className="ml-2 inline-flex rounded-lg p-1.5 text-[#78716C] hover:bg-[#F3EFE8] hover:text-[#1C1917]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Honest External Platform Comparison Notice */}
      <section className="mt-10 rounded-2xl border border-[#E7E0D5] bg-[#F3EFE8]/50 p-6">
        <h2 className="font-display text-lg font-semibold text-[#1C1917]">External Delivery Platform Comparison</h2>
        <p className="mt-2 max-w-3xl text-sm text-[#57534E]">
          Twiggy Genie does not fabricate Swiggy, Zomato, or third-party live pricing. No verified external marketplace APIs are currently connected, so only direct catalog prices and server-calculated delivery fees are displayed above.
        </p>
      </section>
    </div>
  );
}

export function DealsView({
  isSignedIn,
  onApplyVoucher,
  onGoToAuth,
}: {
  isSignedIn: boolean;
  onApplyVoucher: (code: string) => Promise<void>;
  onGoToAuth: () => void;
}) {
  const [vouchers, setVouchers] = useState<
    Array<{
      code: string;
      title: string;
      description: string;
      discountType: string;
      discountValue: number;
      minOrderInr: number;
      maxDiscountInr: number;
      expiresAt: string;
      isDemo: boolean;
    }>
  >([]);
  const [redemptions, setRedemptions] = useState<
    Array<{ id: number; voucherCode: string; orderId: string; discountInr: number; redeemedAt: string }>
  >([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isSignedIn) return;
    setLoading(true);
    void apiFetch<{ vouchers: typeof vouchers; redemptions: typeof redemptions }>('/api/vouchers').then(
      (res) => {
        if (res.ok) {
          setVouchers(res.data.vouchers || []);
          setRedemptions(res.data.redemptions || []);
        }
        setLoading(false);
      }
    );
  }, [isSignedIn]);

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <h1 className="font-display text-3xl font-semibold text-[#1C1917]">Genie Deals & Vouchers</h1>
      <p className="mt-1 text-sm text-[#57534E]">
        Seeded demo vouchers for testing automatic best-offer calculation, minimum order checks, and checkout breakdowns.
      </p>

      {!isSignedIn ? (
        <div className="mt-8 rounded-2xl border border-[#E7E0D5] bg-white p-8 text-center">
          <p className="text-sm text-[#57534E]">Sign in to view your voucher wallet and redemption history.</p>
          <button
            onClick={onGoToAuth}
            className="mt-4 rounded-xl bg-[#1C1917] px-5 py-2.5 text-sm font-semibold text-white"
          >
            Sign in
          </button>
        </div>
      ) : loading ? (
        <div className="mt-6 h-40 animate-pulse rounded-2xl bg-[#EFEAE2]" />
      ) : (
        <>
          <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {vouchers.map((v) => (
              <div key={v.code} className="flex flex-col rounded-2xl border border-[#E7E0D5] bg-white p-5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm font-semibold text-[#E85D2A]">{v.code}</span>
                  <span className="text-xs text-[#78716C]">{v.isDemo ? 'Demo voucher' : 'Verified'}</span>
                </div>
                <h2 className="mt-2 text-base font-semibold text-[#1C1917]">{v.title}</h2>
                <p className="mt-1.5 text-xs leading-relaxed text-[#57534E]">{v.description}</p>
                <div className="mt-3 text-xs text-[#78716C] tabular-nums">
                  Min order ₹{v.minOrderInr} · Max off ₹{v.maxDiscountInr} · Expires{' '}
                  {new Date(v.expiresAt).toLocaleDateString()}
                </div>
                <button
                  onClick={() => void onApplyVoucher(v.code)}
                  className="mt-auto pt-4 text-left text-sm font-semibold text-[#E85D2A] hover:text-[#C84617]"
                >
                  Apply to cart →
                </button>
              </div>
            ))}
          </div>

          <h2 className="mt-10 font-display text-2xl font-semibold text-[#1C1917]">Redemption History</h2>
          {redemptions.length === 0 ? (
            <p className="mt-3 text-sm text-[#78716C]">No vouchers redeemed yet.</p>
          ) : (
            <div className="mt-3 divide-y divide-[#E7E0D5] rounded-2xl border border-[#E7E0D5] bg-white">
              {redemptions.map((r) => (
                <div key={r.id} className="flex items-center justify-between px-5 py-3 text-sm tabular-nums">
                  <div>
                    <span className="font-mono font-semibold text-[#1C1917]">{r.voucherCode}</span>
                    <span className="ml-2 text-xs text-[#78716C]">Order {r.orderId}</span>
                  </div>
                  <span className="font-semibold text-[#2F6F4E]">Saved ₹{r.discountInr}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
