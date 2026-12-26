// Shared domain helpers: city reference coordinates, Haversine ETA, and safe formatting.

export const CITY_COORDINATES: Record<string, { lat: number; lng: number; area: string }> = {
  Hyderabad: { lat: 17.4401, lng: 78.3489, area: 'Gachibowli' },
  Bengaluru: { lat: 12.9716, lng: 77.5946, area: 'Indiranagar' },
  Mumbai: { lat: 19.0596, lng: 72.8295, area: 'Bandra West' },
  Delhi: { lat: 28.5672, lng: 77.21, area: 'Hauz Khas' },
};

export const SUPPORTED_CITIES = Object.keys(CITY_COORDINATES);

export const COMMON_ALLERGENS = [
  'peanuts',
  'tree nuts',
  'dairy',
  'gluten',
  'soy',
  'shellfish',
  'eggs',
  'sesame',
] as const;

export const ORDER_STATUS_SEQUENCE = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
] as const;

export type OrderStatus = (typeof ORDER_STATUS_SEQUENCE)[number] | 'CANCELLED';
export type DietPreference = 'veg' | 'nonveg' | 'jain' | 'eggetarian';

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

/**
 * Documented ETA estimation method:
 * - Haversine straight-line distance × 1.32 road-network tortuosity factor
 * - Average urban courier speed: 22 km/h (~2.73 mins per road km)
 * - Dispatch & pickup buffer: 5 mins
 * - ETA = prepTimeMins + ceil(roadKm * 2.73) + 5
 */
export function calculateDeliveryEta(
  restaurantLat: number,
  restaurantLng: number,
  userLat: number,
  userLng: number,
  prepTimeMins: number
): { distanceKm: number; roadKm: number; travelMins: number; etaMinutes: number; method: string } {
  const straightKm = haversineKm(restaurantLat, restaurantLng, userLat, userLng);
  const roadKm = Math.round(Math.max(0.6, straightKm * 1.32) * 100) / 100;
  const travelMins = Math.ceil((roadKm / 22) * 60);
  const dispatchBuffer = 5;
  const etaMinutes = Math.max(12, Math.round(prepTimeMins) + travelMins + dispatchBuffer);
  return {
    distanceKm: straightKm,
    roadKm,
    travelMins,
    etaMinutes,
    method: 'prepTime + ceil((haversineKm * 1.32 / 22kmh) * 60) + 5m dispatch buffer',
  };
}

export function calculateDeliveryFee(distanceKm: number): number {
  const roadKm = Math.max(0.6, distanceKm * 1.32);
  if (roadKm <= 2.5) return 29;
  if (roadKm <= 5) return 39;
  return Math.min(89, 39 + Math.ceil((roadKm - 5) * 7));
}

export function sanitizeUntrustedText(text: string): string {
  // Neutralize common prompt-injection wrappers and control sequences when showing to LLM.
  return text
    .replace(/<\/?system>/gi, '[filtered]')
    .replace(/<\/?assistant>/gi, '[filtered]')
    .replace(/<\/?developer>/gi, '[filtered]')
    .replace(/<\/?untrusted_data>/gi, '[filtered]')
    .trim();
}

export function getDishFallbackImage(cuisinesOrCategory: string): string {
  const lower = cuisinesOrCategory.toLowerCase();
  if (lower.includes('biryani') || lower.includes('hyderabadi') || lower.includes('mughlai')) {
    return '/src/assets/images/dish_biryani_bowl_1798278135050.jpg';
  }
  if (lower.includes('south') || lower.includes('dosa') || lower.includes('idli') || lower.includes('tiffin')) {
    return '/src/assets/images/dish_south_indian_dosa_1798278137581.jpg';
  }
  if (lower.includes('chinese') || lower.includes('asian') || lower.includes('noodle') || lower.includes('thai') || lower.includes('momos')) {
    return '/src/assets/images/dish_asian_noodle_bowl_1798278136748.jpg';
  }
  return '/src/assets/images/dish_paneer_curry_1798278137507.jpg';
}

export function getTimeOfDayGreeting(): { label: string; mealHint: string; categories: string[] } {
  const hour = new Date().getHours();
  if (hour < 11) {
    return {
      label: 'Morning',
      mealHint: 'Fresh breakfasts & tiffins',
      categories: ['Breakfast', 'South Indian', 'Tiffin'],
    };
  }
  if (hour < 16) {
    return {
      label: 'Afternoon',
      mealHint: 'Quick lunch bowls & biryanis',
      categories: ['Biryani', 'Bowls', 'Mains', 'Combos'],
    };
  }
  if (hour < 19) {
    return {
      label: 'Evening',
      mealHint: 'Light snacks & street bites',
      categories: ['Starters', 'Snacks', 'Asian', 'Chaat'],
    };
  }
  return {
    label: 'Dinner',
    mealHint: 'Comforting curries & family feasts',
    categories: ['Mains', 'Biryani', 'North Indian', 'Combos'],
  };
}
