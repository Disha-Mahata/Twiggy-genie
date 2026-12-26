import React, { useEffect, useState } from 'react';
import { ArrowLeft, Search, ShieldAlert, SlidersHorizontal, Star } from 'lucide-react';
import {
  apiFetch,
  type DishItem,
  type RestaurantItem,
  type UserPreferences,
} from '../lib/api.ts';
import { SUPPORTED_CITIES, getTimeOfDayGreeting } from '../lib/domain.ts';
import { FoodImage, HERO_IMAGE } from './Shell.tsx';

export function DiscoveryView({
  preferences,
  isDemoCatalog,
  onOpenRestaurant,
  onQuickPrompt,
  onAddToCompare,
  compareIds,
  onAddDish,
}: {
  preferences: UserPreferences | null;
  isDemoCatalog: boolean;
  onOpenRestaurant: (id: string) => void;
  onQuickPrompt: (prompt: string) => void;
  onAddToCompare: (dish: DishItem) => void;
  compareIds: string[];
  onAddDish: (dishId: string) => Promise<void>;
}) {
  const greeting = getTimeOfDayGreeting();
  const [city, setCity] = useState(preferences?.city || 'Hyderabad');
  const [query, setQuery] = useState('');
  const [cuisine, setCuisine] = useState('All');
  const [jainOnly, setJainOnly] = useState(false);
  const [openOnly, setOpenOnly] = useState(false);
  const [maxEta, setMaxEta] = useState<string>('');
  const [spiceFilter, setSpiceFilter] = useState('All');
  const [maxPrice, setMaxPrice] = useState<string>('');
  const [showFilters, setShowFilters] = useState(false);
  const [mode, setMode] = useState<'restaurants' | 'dishes'>('restaurants');

  const [restaurants, setRestaurants] = useState<RestaurantItem[]>([]);
  const [dishes, setDishes] = useState<DishItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (preferences?.city) setCity(preferences.city);
  }, [preferences?.city]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError('');
      const params = new URLSearchParams();
      if (city && city !== 'All') params.set('city', city);
      if (query.trim()) params.set('q', query.trim());
      if (cuisine !== 'All') params.set('cuisine', cuisine);
      if (jainOnly) params.set('jainOnly', 'true');
      if (openOnly) params.set('openOnly', 'true');
      if (maxEta) params.set('maxEtaMins', maxEta);

      const restRes = await apiFetch<{ restaurants: RestaurantItem[]; error?: string }>(
        `/api/restaurants?${params.toString()}`
      );

      const dParams = new URLSearchParams(params);
      if (spiceFilter !== 'All') dParams.set('spiceLevel', spiceFilter);
      if (maxPrice) dParams.set('maxPrice', maxPrice);
      const dishRes = await apiFetch<{ dishes: DishItem[] }>(`/api/dishes?${dParams.toString()}`);

      if (!active) return;
      if (!restRes.ok) {
        setError(restRes.data.error || 'Could not load kitchens.');
      } else {
        setRestaurants(restRes.data.restaurants || []);
        setDishes(dishRes.data.dishes || []);
      }
      setLoading(false);
    };
    void load();
    return () => {
      active = false;
    };
  }, [city, query, cuisine, jainOnly, openOnly, maxEta, spiceFilter, maxPrice]);

  const popularCuisines = ['All', 'Biryani', 'South Indian', 'North Indian', 'Asian', 'Jain', 'Bowls'];
  const quickPrompts = [
    'Order something spicy under ₹300',
    'I am vegetarian and allergic to peanuts',
    'Find something arriving within 30 minutes',
  ];

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      {/* Hero Editorial Split */}
      <section className="grid gap-8 lg:grid-cols-12 lg:items-stretch">
        <div className="flex flex-col justify-center lg:col-span-6">
          <p className="text-sm font-medium text-[#E85D2A]">
            {greeting.label} picks · {greeting.mealHint}
          </p>
          <h1 className="mt-3 font-display text-4xl font-semibold leading-[1.12] tracking-tight text-[#1C1917] text-balance sm:text-5xl">
            Your Food. Your Rules. Your AI.
          </h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-[#57534E]">
            Tell Genie what you are craving—or connect your favorite MCP assistant. Every dietary preference, Jain rule, allergen check, and order confirmation is verified on the server.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (query.trim()) onQuickPrompt(query.trim());
            }}
            className="mt-6 flex flex-col gap-2 sm:flex-row"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search biryani, dosa, or ask Genie..."
                className="h-12 w-full rounded-xl border border-[#DDD4C7] bg-white pl-10 pr-4 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#E85D2A] focus:outline-none focus:ring-2 focus:ring-[#E85D2A]/15"
              />
            </div>
            <button
              type="button"
              onClick={() => onQuickPrompt(query.trim() || 'Order something spicy under ₹300')}
              className="h-12 rounded-xl bg-[#E85D2A] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#C84617] whitespace-nowrap shrink-0"
            >
              Ask Genie
            </button>
          </form>

          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-[#57534E]">
            <span className="font-medium text-[#1C1917]">Try:</span>
            {quickPrompts.map((p) => (
              <button
                key={p}
                onClick={() => onQuickPrompt(p)}
                className="underline decoration-[#D6CEC2] underline-offset-4 transition-colors hover:text-[#E85D2A] hover:decoration-[#E85D2A]"
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="relative aspect-[16/10] w-full overflow-hidden rounded-2xl bg-[#EAE3D7] lg:h-full lg:aspect-auto">
            <FoodImage
              src={HERO_IMAGE}
              alt="Fresh Hyderabadi biryani, garlic naan, and charred paneer tikka spread"
              className="h-full w-full"
            />
          </div>
        </div>
      </section>

      {isDemoCatalog && (
        <div className="mt-8 rounded-xl border border-[#F2C9B2] bg-[#FFF4EE] px-4 py-3 text-sm text-[#7C2D12]">
          Simulated demo catalog active. Sample restaurants, prices, vouchers, and prompt-injection test listings are clearly labeled until the official Twiggy Genie v1 dataset is uploaded in Developer Diagnostics.
        </div>
      )}

      {/* Discovery Controls */}
      <section className="mt-12">
        <div className="flex flex-col gap-4 border-b border-[#E7E0D5] pb-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#1C1917]">
              Kitchens in {city === 'All' ? 'All Cities' : city}
            </h2>
            <p className="mt-0.5 text-sm text-[#57534E] tabular-nums">
              {restaurants.length} restaurants · {dishes.length} matching dishes
              {preferences ? ` · Profile: ${preferences.diet}${preferences.allergens.length ? ` (no ${preferences.allergens.join(', ')})` : ''}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="City"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="h-9 rounded-lg border border-[#DDD4C7] bg-white px-3 text-sm text-[#1C1917] focus:border-[#E85D2A] focus:outline-none"
            >
              <option value="All">All Cities</option>
              {SUPPORTED_CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <div className="flex items-center rounded-lg bg-[#EFEAE2] p-0.5 text-xs font-medium">
              <button
                onClick={() => setMode('restaurants')}
                className={`rounded-md px-3 py-1.5 transition-colors whitespace-nowrap ${
                  mode === 'restaurants' ? 'bg-white text-[#1C1917] shadow-sm' : 'text-[#57534E]'
                }`}
              >
                Restaurants
              </button>
              <button
                onClick={() => setMode('dishes')}
                className={`rounded-md px-3 py-1.5 transition-colors whitespace-nowrap ${
                  mode === 'dishes' ? 'bg-white text-[#1C1917] shadow-sm' : 'text-[#57534E]'
                }`}
              >
                Dishes
              </button>
            </div>

            <button
              onClick={() => setShowFilters((s) => !s)}
              className="flex h-9 items-center gap-1.5 rounded-lg border border-[#DDD4C7] bg-white px-3 text-sm font-medium text-[#1C1917] hover:bg-[#F3EFE8] whitespace-nowrap"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Filters
            </button>
          </div>
        </div>

        {/* Cuisine Tabs */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {popularCuisines.map((c) => (
            <button
              key={c}
              onClick={() => setCuisine(c)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                cuisine === c
                  ? 'bg-[#1C1917] text-white'
                  : 'bg-[#F3EFE8] text-[#57534E] hover:bg-[#E7E0D5] hover:text-[#1C1917]'
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        {showFilters && (
          <div className="mt-4 grid gap-4 rounded-xl border border-[#E7E0D5] bg-white p-4 sm:grid-cols-2 lg:grid-cols-5">
            <label className="flex items-center gap-2 text-sm text-[#1C1917]">
              <input
                type="checkbox"
                checked={jainOnly}
                onChange={(e) => setJainOnly(e.target.checked)}
                className="h-4 w-4 accent-[#E85D2A]"
              />
              Jain-friendly only
            </label>
            <label className="flex items-center gap-2 text-sm text-[#1C1917]">
              <input
                type="checkbox"
                checked={openOnly}
                onChange={(e) => setOpenOnly(e.target.checked)}
                className="h-4 w-4 accent-[#E85D2A]"
              />
              Open right now
            </label>
            <div>
              <span className="block text-xs text-[#57534E]">Spice level</span>
              <select
                value={spiceFilter}
                onChange={(e) => setSpiceFilter(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-[#DDD4C7] bg-white px-2 text-sm"
              >
                <option value="All">Any</option>
                <option value="mild">Mild</option>
                <option value="medium">Medium</option>
                <option value="spicy">Spicy</option>
              </select>
            </div>
            <div>
              <span className="block text-xs text-[#57534E]">Max ETA (mins)</span>
              <input
                type="number"
                min={10}
                max={90}
                value={maxEta}
                onChange={(e) => setMaxEta(e.target.value)}
                placeholder="e.g. 30"
                className="mt-1 h-9 w-full rounded-lg border border-[#DDD4C7] px-2.5 text-sm tabular-nums"
              />
            </div>
            <div>
              <span className="block text-xs text-[#57534E]">Max dish price (₹)</span>
              <input
                type="number"
                min={50}
                max={2000}
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                placeholder="e.g. 300"
                className="mt-1 h-9 w-full rounded-lg border border-[#DDD4C7] px-2.5 text-sm tabular-nums"
              />
            </div>
          </div>
        )}

        {error && (
          <div className="mt-6 rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-4 text-sm text-[#991B1B]">
            {error}
          </div>
        )}

        {loading ? (
          <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-72 animate-pulse rounded-2xl bg-[#EFEAE2]" />
            ))}
          </div>
        ) : mode === 'restaurants' ? (
          restaurants.length === 0 ? (
            <div className="mt-8 rounded-2xl border border-[#E7E0D5] bg-white p-10 text-center text-sm text-[#57534E]">
              No kitchens match these filters. Try clearing your search or switching cities.
            </div>
          ) : (
            <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {restaurants.map((r) => (
                <button
                  key={r.id}
                  onClick={() => onOpenRestaurant(r.id)}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-[#E7E0D5] bg-white text-left transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E85D2A]"
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#EFEAE2]">
                    <FoodImage
                      src={r.imageUrl}
                      alt={r.name}
                      className={`h-full w-full transition-transform duration-300 group-hover:scale-[1.03] ${!r.isOpen ? 'grayscale opacity-75' : ''}`}
                    />
                  </div>
                  <div className="flex flex-1 flex-col p-4">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-base font-semibold text-[#1C1917] leading-snug">
                        {r.name}
                      </h3>
                      <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-[#1C1917] tabular-nums">
                        <Star className="h-3.5 w-3.5 fill-[#E85D2A] text-[#E85D2A]" />
                        {r.rating.toFixed(1)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#57534E]">
                      {r.cuisines.join(' · ')}
                    </p>
                    <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#78716C]">
                      {r.description}
                    </p>
                    <div className="mt-auto flex items-center justify-between border-t border-[#F3EFE8] pt-3 text-xs text-[#57534E] tabular-nums">
                      <span>
                        {r.isOpen ? `${r.etaMinutes} min · ${r.distanceKm} km` : 'Closed now'}
                      </span>
                      <span>₹{r.priceForTwoInr} for two</span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )
        ) : dishes.length === 0 ? (
          <div className="mt-8 rounded-2xl border border-[#E7E0D5] bg-white p-10 text-center text-sm text-[#57534E]">
            No dishes match these filters.
          </div>
        ) : (
          <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {dishes.map((d) => {
              const inCompare = compareIds.includes(d.id);
              const blocked = d.safety && !d.safety.allowed;
              return (
                <div
                  key={d.id}
                  className="flex flex-col overflow-hidden rounded-2xl border border-[#E7E0D5] bg-white"
                >
                  <div className="aspect-[4/3] w-full overflow-hidden bg-[#EFEAE2]">
                    <FoodImage src={d.imageUrl} alt={d.name} className="h-full w-full" />
                  </div>
                  <div className="flex flex-1 flex-col p-4">
                    <div className="text-xs text-[#78716C]">
                      {d.restaurant?.name} · {d.etaMinutes} min
                    </div>
                    <div className="mt-1 flex items-start justify-between gap-2">
                      <h3 className="text-base font-semibold text-[#1C1917] leading-snug">
                        {d.name}
                      </h3>
                      <span className="shrink-0 text-sm font-semibold text-[#1C1917] tabular-nums">
                        ₹{d.priceInr}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-[#57534E]">
                      {d.dietType} · {d.spiceLevel}
                      {d.isJainFriendly ? ' · Jain-friendly' : ''}
                      {!d.allergensKnown ? ' · Allergens unknown' : d.allergens.length > 0 ? ` · Contains: ${d.allergens.join(', ')}` : ' · No listed allergens'}
                    </div>
                    {blocked && (
                      <p className="mt-2 flex items-start gap-1.5 text-xs text-[#991B1B]">
                        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{d.safety!.violations[0]?.message}</span>
                      </p>
                    )}
                    <div className="mt-auto flex items-center gap-2 pt-4">
                      <button
                        onClick={() => void onAddDish(d.id)}
                        className="flex-1 rounded-lg bg-[#E85D2A] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C84617]"
                      >
                        Add to cart
                      </button>
                      <button
                        onClick={() => onAddToCompare(d)}
                        className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                          inCompare
                            ? 'border-[#1C1917] bg-[#1C1917] text-white'
                            : 'border-[#DDD4C7] text-[#1C1917] hover:bg-[#F3EFE8]'
                        }`}
                      >
                        {inCompare ? 'Compared' : 'Compare'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export function RestaurantDetailView({
  restaurantId,
  onBack,
  onAddDish,
  onAddToCompare,
  compareIds,
}: {
  restaurantId: string;
  onBack: () => void;
  onAddDish: (dishId: string, ackUnknown?: boolean) => Promise<void>;
  onAddToCompare: (dish: DishItem) => void;
  compareIds: string[];
}) {
  const [data, setData] = useState<{ restaurant: RestaurantItem; dishes: DishItem[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    void apiFetch<{ restaurant: RestaurantItem; dishes: DishItem[]; error?: string }>(
      `/api/restaurants/${encodeURIComponent(restaurantId)}/menu`
    ).then((res) => {
      if (!active) return;
      if (!res.ok) setError(res.data.error || 'Could not load restaurant menu.');
      else setData(res.data);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [restaurantId]);

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <div className="h-64 animate-pulse rounded-2xl bg-[#EFEAE2]" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <button onClick={onBack} className="mb-4 flex items-center gap-1.5 text-sm text-[#57534E] hover:text-[#1C1917]">
          <ArrowLeft className="h-4 w-4" /> Back to discovery
        </button>
        <div className="rounded-xl border border-[#FCA5A5] bg-[#FEF2F2] p-6 text-sm text-[#991B1B]">
          {error || 'Restaurant not found.'}
        </div>
      </div>
    );
  }

  const { restaurant, dishes } = data;

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <button onClick={onBack} className="mb-6 flex items-center gap-1.5 text-sm font-medium text-[#57534E] hover:text-[#1C1917]">
        <ArrowLeft className="h-4 w-4" /> Back to kitchens
      </button>

      <div className="grid gap-6 overflow-hidden rounded-2xl border border-[#E7E0D5] bg-white p-6 md:grid-cols-12 md:items-center">
        <div className="md:col-span-5">
          <div className="aspect-[4/3] overflow-hidden rounded-xl bg-[#EFEAE2]">
            <FoodImage src={restaurant.imageUrl} alt={restaurant.name} className="h-full w-full" />
          </div>
        </div>
        <div className="md:col-span-7">
          <p className="text-xs font-medium text-[#E85D2A]">
            {restaurant.city} · {restaurant.area} · {restaurant.isOpen ? 'Open now' : 'Currently closed'}
          </p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-[#1C1917]">
            {restaurant.name}
          </h1>
          <p className="mt-2 text-sm text-[#57534E]">{restaurant.cuisines.join(' · ')}</p>
          <p className="mt-3 text-sm leading-relaxed text-[#78716C]">{restaurant.description}</p>
          <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 border-t border-[#F3EFE8] pt-4 text-sm text-[#1C1917] tabular-nums">
            <span>Rating {restaurant.rating.toFixed(1)}</span>
            <span>ETA {restaurant.etaMinutes} min ({restaurant.distanceKm} km)</span>
            <span>₹{restaurant.priceForTwoInr} for two</span>
          </div>
          {!restaurant.isOpen && (
            <p className="mt-3 rounded-lg bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
              This restaurant is closed. Orders are blocked by backend safety guardrails until it reopens.
            </p>
          )}
        </div>
      </div>

      <h2 className="mt-10 font-display text-2xl font-semibold text-[#1C1917]">
        Menu ({dishes.length} dishes)
      </h2>
      <div className="mt-4 divide-y divide-[#E7E0D5] overflow-hidden rounded-2xl border border-[#E7E0D5] bg-white">
        {dishes.map((d) => {
          const blocked = d.safety && !d.safety.allowed;
          const unknownAckNeeded = d.safety?.requiresAllergenAck;
          const inCompare = compareIds.includes(d.id);
          return (
            <div key={d.id} className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex-1">
                <div className="flex flex-wrap items-baseline gap-2">
                  <h3 className="text-base font-semibold text-[#1C1917]">{d.name}</h3>
                  <span className="text-sm font-semibold text-[#1C1917] tabular-nums">₹{d.priceInr}</span>
                </div>
                <div className="mt-1 text-xs text-[#57534E]">
                  {d.dietType} · {d.spiceLevel} · Prep {d.prepTimeMins} min
                  {d.isJainFriendly ? ' · Jain-friendly' : ''}
                  {d.isBestseller ? ' · Bestseller' : ''}
                </div>
                <p className="mt-2 max-w-2xl text-sm text-[#78716C]">{d.description}</p>
                <div className="mt-2 text-xs text-[#57534E]">
                  Ingredients: {d.ingredients.join(', ') || 'Not listed'} ·{' '}
                  {d.allergensKnown
                    ? d.allergens.length > 0
                      ? `Allergens: ${d.allergens.join(', ')}`
                      : 'Declared allergens: none'
                    : 'Allergen sheet incomplete — verify before ordering'}
                </div>
                {blocked && (
                  <p className="mt-2 text-xs font-medium text-[#991B1B]">
                    Guardrail notice: {d.safety!.violations.map((v) => v.message).join(' ')}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  onClick={() => onAddToCompare({ ...d, restaurant: { id: restaurant.id, name: restaurant.name, city: restaurant.city, area: restaurant.area, cuisines: restaurant.cuisines, rating: restaurant.rating, isOpen: restaurant.isOpen } })}
                  className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                    inCompare ? 'border-[#1C1917] bg-[#1C1917] text-white' : 'border-[#DDD4C7] text-[#1C1917] hover:bg-[#F3EFE8]'
                  }`}
                >
                  {inCompare ? 'Compared' : 'Compare'}
                </button>
                <button
                  onClick={() => void onAddDish(d.id, false)}
                  className="rounded-lg bg-[#E85D2A] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C84617]"
                >
                  Add
                </button>
                {unknownAckNeeded && (
                  <button
                    onClick={() => void onAddDish(d.id, true)}
                    className="rounded-lg border border-[#D97706] px-3 py-2 text-xs font-medium text-[#92400E] hover:bg-[#FFFBEB]"
                  >
                    Accept risk & add
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
