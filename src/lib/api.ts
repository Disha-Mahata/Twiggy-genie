// In-memory auth token holder (never stored in localStorage for session security)
let memoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: T }> {
  const headers = new Headers(options.headers);
  if (memoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  if (options.body && typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(url, { ...options, headers });
  let data: T;
  try {
    data = (await res.json()) as T;
  } catch {
    data = {} as T;
  }
  return { ok: res.ok, status: res.status, data };
}

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  name: string;
  authProvider: string;
  onboardingComplete: boolean;
}

export interface UserPreferences {
  diet: 'veg' | 'nonveg' | 'jain' | 'eggetarian';
  allergens: string[];
  defaultBudgetInr: number;
  city: string;
  preferredSpice: 'mild' | 'medium' | 'spicy';
  favoriteCuisines: string[];
  tasteNotes: string;
}

export interface UserAddress {
  id: number;
  label: string;
  line1: string;
  area: string;
  city: string;
  pincode: string;
  lat: number;
  lng: number;
  isDefault: boolean;
}

export interface RestaurantItem {
  id: string;
  name: string;
  city: string;
  area: string;
  cuisines: string[];
  rating: number;
  priceForTwoInr: number;
  isOpen: boolean;
  prepTimeMins: number;
  distanceKm: number;
  etaMinutes: number;
  etaMethod?: string;
  description: string;
  imageUrl: string;
  isFeatured: boolean;
  isDemo: boolean;
  dishCount?: number;
  hasJain?: boolean;
  hasVeg?: boolean;
}

export interface SafetyStatus {
  allowed: boolean;
  violations: Array<{ code: string; message: string }>;
  warnings: Array<{ code: string; message: string }>;
  requiresAllergenAck: boolean;
}

export interface DishItem {
  id: string;
  restaurantId?: string;
  name: string;
  category: string;
  description: string;
  priceInr: number;
  dietType: string;
  isJainFriendly: boolean;
  spiceLevel: string;
  prepTimeMins: number;
  allergens: string[];
  allergensKnown: boolean;
  ingredients: string[];
  rating: number;
  isAvailable: boolean;
  isBestseller: boolean;
  imageUrl: string;
  isDemo: boolean;
  restaurant?: {
    id: string;
    name: string;
    city: string;
    area: string;
    cuisines: string[];
    rating: number;
    isOpen: boolean;
  };
  distanceKm?: number;
  etaMinutes?: number;
  deliveryFeeInr?: number;
  estimatedTotalInr?: number;
  safety?: SafetyStatus | null;
}

export interface CartView {
  cartId: number;
  version: number;
  restaurant: {
    id: string;
    name: string;
    city: string;
    area: string;
    isOpen: boolean;
    rating: number;
    imageUrl: string;
  } | null;
  items: Array<{
    id: number;
    dishId: string;
    name: string;
    unitPriceInr: number;
    quantity: number;
    lineTotalInr: number;
    dietType: string;
    isJainFriendly: boolean;
    spiceLevel: string;
    spicePreference: string;
    allergens: string[];
    allergensKnown: boolean;
    notes: string;
    imageUrl: string;
  }>;
  subtotalInr: number;
  deliveryFeeInr: number;
  taxInr: number;
  discountInr: number;
  totalInr: number;
  etaMinutes: number;
  distanceKm: number;
  appliedVoucher: { code: string; title: string; discountInr: number; isDemo: boolean } | null;
  eligibleVouchers: Array<{
    code: string;
    title: string;
    eligible: boolean;
    discountInr: number;
    reason?: string;
    isDemo: boolean;
  }>;
  budgetInr: number;
  budgetExceeded: boolean;
  requiresHighValueApproval: boolean;
  cheaperSwaps: Array<{
    cartItemId: number;
    currentDish: string;
    suggestedDishId: string;
    suggestedDish: string;
    savingsInr: number;
    reason: string;
  }>;
}

export interface OrderPreviewPayload {
  ok: boolean;
  confirmationId: string;
  expiresAt: string;
  cartVersion: number;
  restaurant: { id: string; name: string; city: string; area: string; isOpen: boolean };
  items: CartView['items'];
  subtotalInr: number;
  deliveryFeeInr: number;
  taxInr: number;
  discountInr: number;
  totalInr: number;
  voucherApplied: CartView['appliedVoucher'];
  etaMinutes: number;
  distanceKm: number;
  deliveryAddress: string;
  requiresHighValueApproval: boolean;
  budgetExceeded: boolean;
  budgetInr: number;
}

export interface OrderRecord {
  id: string;
  restaurantId: string;
  restaurantName: string;
  status: string;
  subtotalInr: number;
  deliveryFeeInr: number;
  taxInr: number;
  discountInr: number;
  totalInr: number;
  voucherCode: string | null;
  etaMinutes: number;
  distanceKm: number;
  deliveryAddress: string;
  confirmationId: string;
  cancelReason: string | null;
  createdAt: string;
  updatedAt: string;
  items: Array<{
    dishId: string;
    dishName: string;
    unitPriceInr: number;
    quantity: number;
    spicePreference: string;
  }>;
  timeline?: Array<{ status: string; completed: boolean; active: boolean }>;
  canCancel?: boolean;
}
