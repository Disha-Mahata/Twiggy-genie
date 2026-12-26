import { useEffect, useState } from 'react';
import {
  apiFetch,
  type CartView,
  type DishItem,
  type OrderRecord,
  type UserAddress,
  type UserPreferences,
  type UserProfile,
} from './lib/api.ts';
import { Footer, MobileBottomNav, ToastBanner, TopNav, type PageKey } from './components/Shell.tsx';
import { DiscoveryView, RestaurantDetailView } from './components/DiscoveryView.tsx';
import { ChatView } from './components/ChatView.tsx';
import { CompareView, DealsView } from './components/CompareAndDeals.tsx';
import { CartViewPage, GroupOrderView, OrdersView } from './components/CartAndOrders.tsx';
import { AuthView, DiagnosticsView, ProfileView } from './components/AccountAndDiagnostics.tsx';

export default function App() {
  const [page, setPage] = useState<PageKey>('discover');
  const [selectedRestaurantId, setSelectedRestaurantId] = useState<string>('demo_hyd_01');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [initialChatPrompt, setInitialChatPrompt] = useState<string | null>(null);

  const [user, setUser] = useState<UserProfile | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [addresses, setAddresses] = useState<UserAddress[]>([]);
  const [cart, setCart] = useState<CartView | null>(null);
  const [isDemoCatalog, setIsDemoCatalog] = useState(true);
  const [compareDishes, setCompareDishes] = useState<DishItem[]>([]);
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  function showToast(type: 'success' | 'error' | 'info', message: string) {
    setToast({ type, message });
    window.setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr));
    }, 4500);
  }

  useEffect(() => {
    void apiFetch<{ isDemoCatalog: boolean }>('/api/meta').then((res) => {
      if (res.ok) setIsDemoCatalog(Boolean(res.data.isDemoCatalog));
    });
  }, []);

  async function refreshCart() {
    const res = await apiFetch<CartView>('/api/cart');
    if (res.ok) setCart(res.data);
  }

  async function handleAddDish(dishId: string, acknowledgedUnknownAllergens = false) {
    if (!user) {
      showToast('info', 'Sign in to add dishes to your safe cart.');
      setPage('auth');
      return;
    }
    const res = await apiFetch<{
      ok: boolean;
      error?: string;
      cart?: CartView;
      safeAlternatives?: Array<{ name: string; priceInr: number }>;
    }>('/api/cart/items', {
      method: 'POST',
      body: JSON.stringify({ dishId, quantity: 1, acknowledgedUnknownAllergens }),
    });
    if (!res.ok) {
      const altText =
        res.data.safeAlternatives && res.data.safeAlternatives.length > 0
          ? ` Try instead: ${res.data.safeAlternatives.map((a) => `${a.name} (₹${a.priceInr})`).join(', ')}.`
          : '';
      showToast('error', `${res.data.error || 'Dish blocked by safety rules.'}${altText}`);
      return;
    }
    if (res.data.cart) setCart(res.data.cart);
    showToast('success', 'Added to cart.');
  }

  function toggleCompare(dish: DishItem) {
    setCompareDishes((prev) => {
      if (prev.some((d) => d.id === dish.id)) return prev.filter((d) => d.id !== dish.id);
      if (prev.length >= 4) {
        showToast('info', 'Compare up to 4 dishes at a time.');
        return prev;
      }
      showToast('success', `Added ${dish.name} to Smart Compare.`);
      return [...prev, dish];
    });
  }

  function navigate(next: PageKey) {
    setPage(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const cartCount = cart?.items.reduce((sum, i) => sum + i.quantity, 0) ?? 0;

  return (
    <div className="flex min-h-screen flex-col bg-[#FAF8F5] text-[#1C1917]">
      <TopNav
        page={page}
        navigate={navigate}
        cartCount={cartCount}
        isSignedIn={Boolean(user)}
      />

      <main className="flex-1">
        {page === 'discover' && (
          <DiscoveryView
            preferences={preferences}
            isDemoCatalog={isDemoCatalog}
            compareIds={compareDishes.map((d) => d.id)}
            onOpenRestaurant={(id) => {
              setSelectedRestaurantId(id);
              navigate('restaurant');
            }}
            onQuickPrompt={(prompt) => {
              setInitialChatPrompt(prompt);
              navigate('chat');
            }}
            onAddToCompare={toggleCompare}
            onAddDish={handleAddDish}
          />
        )}

        {page === 'restaurant' && (
          <RestaurantDetailView
            restaurantId={selectedRestaurantId}
            compareIds={compareDishes.map((d) => d.id)}
            onBack={() => navigate('discover')}
            onAddDish={handleAddDish}
            onAddToCompare={toggleCompare}
          />
        )}

        {page === 'chat' && (
          <ChatView
            isSignedIn={Boolean(user)}
            preferences={preferences}
            cart={cart}
            initialPrompt={initialChatPrompt}
            onClearInitialPrompt={() => setInitialChatPrompt(null)}
            onCartUpdated={setCart}
            onOrderPlaced={(o: OrderRecord) => {
              void refreshCart();
              setSelectedOrderId(o.id);
              navigate('orders');
            }}
            onGoToAuth={() => navigate('auth')}
            onToast={showToast}
          />
        )}

        {page === 'compare' && (
          <CompareView
            dishes={compareDishes}
            onRemove={(id) => setCompareDishes((p) => p.filter((d) => d.id !== id))}
            onAddDish={handleAddDish}
            onDiscover={() => navigate('discover')}
          />
        )}

        {page === 'deals' && (
          <DealsView
            isSignedIn={Boolean(user)}
            onApplyVoucher={async (code) => {
              const res = await apiFetch<CartView>('/api/cart/voucher', {
                method: 'POST',
                body: JSON.stringify({ code }),
              });
              if (res.ok) {
                setCart(res.data);
                showToast('success', `Selected voucher ${code}.`);
                navigate('cart');
              }
            }}
            onGoToAuth={() => navigate('auth')}
          />
        )}

        {page === 'cart' && (
          <CartViewPage
            isSignedIn={Boolean(user)}
            cart={cart}
            onCartUpdated={setCart}
            onOrderPlaced={(o) => {
              void refreshCart();
              setSelectedOrderId(o.id);
              navigate('orders');
            }}
            onDiscover={() => navigate('discover')}
            onGoToAuth={() => navigate('auth')}
            onToast={showToast}
          />
        )}

        {page === 'orders' && (
          <OrdersView
            isSignedIn={Boolean(user)}
            selectedOrderId={selectedOrderId}
            onSelectOrder={setSelectedOrderId}
            onReorderDish={handleAddDish}
            onGoToAuth={() => navigate('auth')}
            onToast={showToast}
          />
        )}

        {page === 'group' && (
          <GroupOrderView
            isSignedIn={Boolean(user)}
            onGoToAuth={() => navigate('auth')}
            onToast={showToast}
          />
        )}

        {page === 'auth' && (
          <AuthView
            onAuthenticated={(payload) => {
              setUser(payload.user);
              setPreferences(payload.preferences);
              setAddresses(payload.addresses);
              void refreshCart();
              showToast('success', `Signed in as ${payload.user.name}.`);
              navigate(payload.user.onboardingComplete ? 'discover' : 'onboarding');
            }}
            onToast={showToast}
          />
        )}

        {(page === 'onboarding' || page === 'profile') && user && preferences && (
          <ProfileView
            user={user}
            preferences={preferences}
            addresses={addresses}
            onboardingMode={page === 'onboarding'}
            onUpdated={(u, p, a) => {
              setUser(u);
              setPreferences(p);
              setAddresses(a);
              if (page === 'onboarding') navigate('discover');
            }}
            onSignedOut={() => {
              setUser(null);
              setPreferences(null);
              setAddresses([]);
              setCart(null);
              navigate('discover');
            }}
            onReorderDish={handleAddDish}
            onToast={showToast}
          />
        )}

        {(page === 'profile' || page === 'onboarding') && !user && (
          <AuthView
            onAuthenticated={(payload) => {
              setUser(payload.user);
              setPreferences(payload.preferences);
              setAddresses(payload.addresses);
              void refreshCart();
              navigate('discover');
            }}
            onToast={showToast}
          />
        )}

        {page === 'diagnostics' && (
          <DiagnosticsView
            isSignedIn={Boolean(user)}
            onGoToAuth={() => navigate('auth')}
            onToast={showToast}
          />
        )}
      </main>

      <Footer navigate={navigate} isDemoCatalog={isDemoCatalog} />
      <MobileBottomNav page={page} navigate={navigate} />
      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
