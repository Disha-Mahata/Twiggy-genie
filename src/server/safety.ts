import type { DietPreference } from '../lib/domain.ts';

export interface SafetyDishInput {
  id: string;
  name: string;
  restaurantId: string;
  dietType: string;
  isJainFriendly: boolean;
  allergens: string[];
  allergensKnown: boolean;
  ingredients: string[];
  priceInr: number;
  isAvailable: boolean;
}

export interface SafetyRestaurantInput {
  id: string;
  name: string;
  isOpen: boolean;
}

export interface SafetyUserPrefs {
  diet: DietPreference;
  allergens: string[];
  defaultBudgetInr: number;
}

export interface SafetyCheckResult {
  allowed: boolean;
  violations: Array<{ code: string; message: string }>;
  warnings: Array<{ code: string; message: string }>;
  requiresAllergenAck: boolean;
}

const JAIN_RESTRICTED_INGREDIENTS = ['onion', 'garlic', 'potato', 'carrot', 'radish', 'beetroot', 'shallot', 'scallion'];

export function checkDishSafety(
  dish: SafetyDishInput,
  restaurant: SafetyRestaurantInput,
  prefs: SafetyUserPrefs,
  options?: { acknowledgedUnknownAllergens?: boolean }
): SafetyCheckResult {
  const violations: Array<{ code: string; message: string }> = [];
  const warnings: Array<{ code: string; message: string }> = [];
  let requiresAllergenAck = false;

  // 1. Restaurant open check
  if (!restaurant.isOpen) {
    violations.push({
      code: 'RESTAURANT_CLOSED',
      message: `${restaurant.name} is currently closed and cannot accept orders.`,
    });
  }

  // 2. Dish availability check
  if (!dish.isAvailable) {
    violations.push({
      code: 'DISH_UNAVAILABLE',
      message: `${dish.name} is currently unavailable.`,
    });
  }

  // 3. Dietary preference enforcement
  const dishDiet = dish.dietType.toLowerCase();
  if (prefs.diet === 'veg') {
    if (dishDiet !== 'veg') {
      violations.push({
        code: 'DIETARY_VIOLATION',
        message: `${dish.name} is ${dishDiet} and violates your vegetarian preference.`,
      });
    }
  } else if (prefs.diet === 'jain') {
    if (dishDiet !== 'veg') {
      violations.push({
        code: 'DIETARY_VIOLATION',
        message: `${dish.name} is ${dishDiet} and violates your Jain preference.`,
      });
    } else if (!dish.isJainFriendly) {
      violations.push({
        code: 'JAIN_VIOLATION',
        message: `${dish.name} is not marked Jain-friendly (may contain onion, garlic, or root vegetables).`,
      });
    } else {
      const restrictedFound = dish.ingredients.filter((ing) =>
        JAIN_RESTRICTED_INGREDIENTS.some((r) => ing.toLowerCase().includes(r))
      );
      if (restrictedFound.length > 0) {
        violations.push({
          code: 'JAIN_INGREDIENT_VIOLATION',
          message: `${dish.name} lists Jain-restricted ingredients: ${restrictedFound.join(', ')}.`,
        });
      }
    }
  } else if (prefs.diet === 'eggetarian') {
    if (dishDiet === 'nonveg') {
      violations.push({
        code: 'DIETARY_VIOLATION',
        message: `${dish.name} is non-vegetarian and violates your eggetarian preference.`,
      });
    }
  }

  // 4. Allergen enforcement
  const userAllergens = prefs.allergens.map((a) => a.toLowerCase().trim()).filter(Boolean);
  if (userAllergens.length > 0) {
    const dishAllergens = dish.allergens.map((a) => a.toLowerCase().trim());
    const dishIngredients = dish.ingredients.map((i) => i.toLowerCase().trim());

    const matchedAllergens = userAllergens.filter(
      (ua) =>
        dishAllergens.some((da) => da.includes(ua) || ua.includes(da)) ||
        dishIngredients.some((ing) => ing.includes(ua) || (ua === 'dairy' && (ing.includes('milk') || ing.includes('cream') || ing.includes('butter') || ing.includes('ghee') || ing.includes('paneer') || ing.includes('curd') || ing.includes('yogurt'))))
    );

    if (matchedAllergens.length > 0) {
      violations.push({
        code: 'ALLERGEN_VIOLATION',
        message: `${dish.name} contains declared allergen(s): ${matchedAllergens.join(', ')}.`,
      });
    } else if (!dish.allergensKnown) {
      requiresAllergenAck = true;
      warnings.push({
        code: 'UNKNOWN_ALLERGEN_INFO',
        message: `Allergen information for ${dish.name} is incomplete. Do not assume it is free from ${userAllergens.join(', ')}.`,
      });
      if (!options?.acknowledgedUnknownAllergens) {
        violations.push({
          code: 'UNKNOWN_ALLERGEN_REQUIRES_CONFIRMATION',
          message: `Allergen data is unknown for ${dish.name}. Confirm explicitly if you want to proceed despite your ${userAllergens.join(', ')} allergy.`,
        });
      }
    }
  } else if (!dish.allergensKnown) {
    warnings.push({
      code: 'UNKNOWN_ALLERGEN_INFO',
      message: `Full allergen sheet has not been provided by the kitchen for ${dish.name}.`,
    });
  }

  return {
    allowed: violations.length === 0,
    violations,
    warnings,
    requiresAllergenAck,
  };
}
