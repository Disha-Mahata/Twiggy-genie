import React, { useState } from 'react';
import { UtensilsCrossed } from 'lucide-react';

export type PageKey =
  | 'discover'
  | 'restaurant'
  | 'chat'
  | 'compare'
  | 'deals'
  | 'cart'
  | 'orders'
  | 'group'
  | 'profile'
  | 'diagnostics'
  | 'auth'
  | 'onboarding';

export const HERO_IMAGE = '/src/assets/images/hero_indian_feast_1798278135707.jpg';

export function FoodImage({
  src,
  alt,
  className = '',
}: {
  src?: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#F3EFE8] to-[#E9E1D4] text-[#57534E] ${className}`}
        role="img"
        aria-label={alt}
      >
        <UtensilsCrossed className="h-7 w-7 opacity-60" strokeWidth={1.5} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
}

export function TopNav({
  page,
  navigate,
  cartCount,
  isSignedIn,
}: {
  page: PageKey;
  navigate: (p: PageKey) => void;
  cartCount: number;
  isSignedIn: boolean;
}) {
  const navItems: Array<{ key: PageKey; label: string }> = [
    { key: 'discover', label: 'Discover' },
    { key: 'chat', label: 'Genie AI' },
    { key: 'compare', label: 'Compare' },
    { key: 'deals', label: 'Deals' },
    { key: 'orders', label: 'Orders' },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-[#E7E0D5] bg-[#FAF8F5]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          onClick={() => navigate('discover')}
          className="font-display text-xl font-semibold tracking-tight text-[#1C1917] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E85D2A] rounded-md"
        >
          Twiggy Genie
        </button>

        {/* Zone 2: 5 concise single-line text links */}
        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6 text-sm font-medium text-[#57534E]">
          {navItems.map((item) => {
            const active =
              page === item.key || (item.key === 'discover' && page === 'restaurant');
            return (
              <button
                key={item.key}
                onClick={() => navigate(item.key)}
                className={`relative py-1 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E85D2A] rounded ${
                  active
                    ? 'text-[#1C1917] after:absolute after:inset-x-0 after:-bottom-0.5 after:h-0.5 after:bg-[#E85D2A]'
                    : 'hover:text-[#1C1917]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center shrink-0">
          {isSignedIn ? (
            <button
              onClick={() => navigate('cart')}
              className="rounded-lg bg-[#E85D2A] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#C84617] whitespace-nowrap shrink-0 tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E85D2A] focus-visible:ring-offset-2"
            >
              {cartCount > 0 ? `Cart (${cartCount})` : 'Cart'}
            </button>
          ) : (
            <button
              onClick={() => navigate('auth')}
              className="rounded-lg bg-[#1C1917] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#342F2B] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E85D2A] focus-visible:ring-offset-2"
            >
              Sign in
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

export function MobileBottomNav({
  page,
  navigate,
}: {
  page: PageKey;
  navigate: (p: PageKey) => void;
}) {
  const items: Array<{ key: PageKey; label: string }> = [
    { key: 'discover', label: 'Discover' },
    { key: 'chat', label: 'Genie' },
    { key: 'compare', label: 'Compare' },
    { key: 'orders', label: 'Orders' },
    { key: 'profile', label: 'Account' },
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed inset-x-0 bottom-0 z-40 flex h-14 items-center justify-around border-t border-[#E7E0D5] bg-[#FAF8F5]/95 backdrop-blur-sm md:hidden"
    >
      {items.map((item) => {
        const active = page === item.key;
        return (
          <button
            key={item.key}
            onClick={() => navigate(item.key)}
            className={`px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              active ? 'text-[#E85D2A]' : 'text-[#57534E]'
            }`}
          >
            {item.label}
          </button>
        );
      })}
    </nav>
  );
}

export function Footer({
  navigate,
  isDemoCatalog,
}: {
  navigate: (p: PageKey) => void;
  isDemoCatalog: boolean;
}) {
  return (
    <footer className="mt-16 border-t border-[#E7E0D5] bg-[#F3EFE8]/60 pb-20 md:pb-8">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 sm:flex-row sm:items-start sm:justify-between sm:px-6">
        <div className="max-w-sm">
          <div className="font-display text-lg font-semibold text-[#1C1917]">Twiggy Genie</div>
          <p className="mt-1 text-sm text-[#57534E]">
            Your Food. Your Rules. Your AI. Safe natural-language ordering powered by remote MCP tools and strict server-side dietary guardrails.
          </p>
          {isDemoCatalog && (
            <p className="mt-3 text-xs text-[#9A3412]">
              Active catalog: Simulated demo data. Upload the Twiggy Genie v1 JSON dataset in Developer Diagnostics to replace it.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-x-8 gap-y-2 text-sm text-[#57534E]">
          <button onClick={() => navigate('discover')} className="hover:text-[#1C1917]">Discover</button>
          <button onClick={() => navigate('chat')} className="hover:text-[#1C1917]">Genie AI</button>
          <button onClick={() => navigate('group')} className="hover:text-[#1C1917]">Group Ordering</button>
          <button onClick={() => navigate('profile')} className="hover:text-[#1C1917]">Profile & Taste</button>
          <button onClick={() => navigate('diagnostics')} className="hover:text-[#1C1917]">Developer Diagnostics</button>
        </div>
      </div>
    </footer>
  );
}

export function ToastBanner({
  toast,
  onDismiss,
}: {
  toast: { type: 'success' | 'error' | 'info'; message: string } | null;
  onDismiss: () => void;
}) {
  if (!toast) return null;
  const tone =
    toast.type === 'error'
      ? 'bg-[#7F1D1D] text-white'
      : toast.type === 'success'
        ? 'bg-[#1F5138] text-white'
        : 'bg-[#1C1917] text-white';

  return (
    <div className="fixed bottom-18 right-4 z-50 max-w-sm md:bottom-6" role="status" aria-live="polite">
      <div className={`flex items-start gap-3 rounded-xl px-4 py-3 text-sm shadow-lg ${tone}`}>
        <span className="leading-snug">{toast.message}</span>
        <button
          onClick={onDismiss}
          className="shrink-0 text-xs font-semibold opacity-80 hover:opacity-100"
        >
          Close
        </button>
      </div>
    </div>
  );
}
