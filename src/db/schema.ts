import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  passwordHash: text('password_hash'),
  authProvider: text('auth_provider').notNull().default('email'),
  isEvalUser: boolean('is_eval_user').notNull().default(false),
  isAdmin: boolean('is_admin').notNull().default(false),
  onboardingComplete: boolean('onboarding_complete').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const sessions = pgTable(
  'sessions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    label: text('label').notNull().default('web'),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('sessions_user_idx').on(table.userId)]
);

export const addresses = pgTable(
  'addresses',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    label: text('label').notNull(),
    line1: text('line1').notNull(),
    area: text('area').notNull(),
    city: text('city').notNull(),
    pincode: text('pincode').notNull(),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('addresses_user_idx').on(table.userId)]
);

export const userPreferences = pgTable('user_preferences', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  diet: text('diet').notNull().default('veg'), // veg | nonveg | jain | eggetarian
  allergens: jsonb('allergens').$type<string[]>().notNull().default([]),
  defaultBudgetInr: integer('default_budget_inr').notNull().default(500),
  city: text('city').notNull().default('Hyderabad'),
  preferredSpice: text('preferred_spice').notNull().default('medium'), // mild | medium | spicy
  favoriteCuisines: jsonb('favorite_cuisines').$type<string[]>().notNull().default([]),
  tasteNotes: text('taste_notes').notNull().default(''),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const restaurants = pgTable(
  'restaurants',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    city: text('city').notNull(),
    area: text('area').notNull().default('Central'),
    cuisines: jsonb('cuisines').$type<string[]>().notNull().default([]),
    rating: doublePrecision('rating').notNull().default(4.0),
    priceForTwoInr: integer('price_for_two_inr').notNull().default(400),
    isOpen: boolean('is_open').notNull().default(true),
    prepTimeMins: integer('prep_time_mins').notNull().default(20),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    description: text('description').notNull().default(''),
    imageUrl: text('image_url').notNull().default(''),
    isFeatured: boolean('is_featured').notNull().default(false),
    isDemo: boolean('is_demo').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('restaurants_city_idx').on(table.city)]
);

export const dishes = pgTable(
  'dishes',
  {
    id: text('id').primaryKey(),
    restaurantId: text('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    category: text('category').notNull().default('Mains'),
    description: text('description').notNull().default(''),
    priceInr: integer('price_inr').notNull(),
    dietType: text('diet_type').notNull().default('veg'), // veg | nonveg | eggetarian
    isJainFriendly: boolean('is_jain_friendly').notNull().default(false),
    spiceLevel: text('spice_level').notNull().default('medium'), // mild | medium | spicy
    prepTimeMins: integer('prep_time_mins').notNull().default(18),
    allergens: jsonb('allergens').$type<string[]>().notNull().default([]),
    allergensKnown: boolean('allergens_known').notNull().default(true),
    ingredients: jsonb('ingredients').$type<string[]>().notNull().default([]),
    rating: doublePrecision('rating').notNull().default(4.2),
    isAvailable: boolean('is_available').notNull().default(true),
    isBestseller: boolean('is_bestseller').notNull().default(false),
    imageUrl: text('image_url').notNull().default(''),
    isDemo: boolean('is_demo').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('dishes_restaurant_idx').on(table.restaurantId)]
);

export const carts = pgTable(
  'carts',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    restaurantId: text('restaurant_id').references(() => restaurants.id, {
      onDelete: 'set null',
    }),
    version: integer('version').notNull().default(1),
    appliedVoucherCode: text('applied_voucher_code'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('carts_user_unique').on(table.userId)]
);

export const cartItems = pgTable(
  'cart_items',
  {
    id: serial('id').primaryKey(),
    cartId: integer('cart_id')
      .references(() => carts.id, { onDelete: 'cascade' })
      .notNull(),
    dishId: text('dish_id')
      .references(() => dishes.id, { onDelete: 'cascade' })
      .notNull(),
    quantity: integer('quantity').notNull().default(1),
    spicePreference: text('spice_preference').notNull().default('default'),
    notes: text('notes').notNull().default(''),
    addedAt: timestamp('added_at').defaultNow().notNull(),
  },
  (table) => [index('cart_items_cart_idx').on(table.cartId)]
);

export const orderConfirmations = pgTable(
  'order_confirmations',
  {
    id: text('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    cartId: integer('cart_id')
      .references(() => carts.id, { onDelete: 'cascade' })
      .notNull(),
    cartVersion: integer('cart_version').notNull(),
    restaurantId: text('restaurant_id').notNull(),
    subtotalInr: integer('subtotal_inr').notNull(),
    deliveryFeeInr: integer('delivery_fee_inr').notNull(),
    taxInr: integer('tax_inr').notNull(),
    discountInr: integer('discount_inr').notNull(),
    totalInr: integer('total_inr').notNull(),
    voucherCode: text('voucher_code'),
    etaMinutes: integer('eta_minutes').notNull(),
    distanceKm: doublePrecision('distance_km').notNull(),
    requiresHighValueApproval: boolean('requires_high_value_approval').notNull().default(false),
    highValueApproved: boolean('high_value_approved').notNull().default(false),
    expiresAt: timestamp('expires_at').notNull(),
    usedAt: timestamp('used_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('confirmations_user_idx').on(table.userId)]
);

export const orders = pgTable(
  'orders',
  {
    id: text('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    restaurantId: text('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'restrict' })
      .notNull(),
    restaurantName: text('restaurant_name').notNull(),
    status: text('status').notNull().default('PLACED'), // PLACED | ACCEPTED | PREPARING | OUT_FOR_DELIVERY | DELIVERED | CANCELLED
    subtotalInr: integer('subtotal_inr').notNull(),
    deliveryFeeInr: integer('delivery_fee_inr').notNull(),
    taxInr: integer('tax_inr').notNull(),
    discountInr: integer('discount_inr').notNull(),
    totalInr: integer('total_inr').notNull(),
    voucherCode: text('voucher_code'),
    etaMinutes: integer('eta_minutes').notNull(),
    distanceKm: doublePrecision('distance_km').notNull(),
    deliveryAddress: text('delivery_address').notNull(),
    confirmationId: text('confirmation_id').notNull(),
    cancelReason: text('cancel_reason'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('orders_user_idx').on(table.userId)]
);

export const orderItems = pgTable(
  'order_items',
  {
    id: serial('id').primaryKey(),
    orderId: text('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    dishId: text('dish_id').notNull(),
    dishName: text('dish_name').notNull(),
    unitPriceInr: integer('unit_price_inr').notNull(),
    quantity: integer('quantity').notNull(),
    spicePreference: text('spice_preference').notNull().default('default'),
  },
  (table) => [index('order_items_order_idx').on(table.orderId)]
);

export const vouchers = pgTable('vouchers', {
  code: text('code').primaryKey(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  discountType: text('discount_type').notNull(), // percent | flat
  discountValue: integer('discount_value').notNull(),
  minOrderInr: integer('min_order_inr').notNull().default(0),
  maxDiscountInr: integer('max_discount_inr').notNull().default(200),
  expiresAt: timestamp('expires_at').notNull(),
  isDemo: boolean('is_demo').notNull().default(true),
  isActive: boolean('is_active').notNull().default(true),
});

export const voucherRedemptions = pgTable(
  'voucher_redemptions',
  {
    id: serial('id').primaryKey(),
    voucherCode: text('voucher_code')
      .references(() => vouchers.code, { onDelete: 'restrict' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    orderId: text('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    discountInr: integer('discount_inr').notNull(),
    redeemedAt: timestamp('redeemed_at').defaultNow().notNull(),
  },
  (table) => [index('voucher_redemptions_user_idx').on(table.userId)]
);

export const conversations = pgTable(
  'conversations',
  {
    id: text('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull().default('Genie Order Chat'),
    previousInteractionId: text('previous_interaction_id'),
    messagesJson: jsonb('messages_json').$type<Array<Record<string, unknown>>>().notNull().default([]),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('conversations_user_idx').on(table.userId)]
);

export const groupOrders = pgTable('group_orders', {
  id: text('id').primaryKey(),
  shareCode: text('share_code').notNull().unique(),
  hostUserId: integer('host_user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  restaurantId: text('restaurant_id').references(() => restaurants.id, {
    onDelete: 'set null',
  }),
  title: text('title').notNull(),
  status: text('status').notNull().default('OPEN'), // OPEN | LOCKED | ORDERED
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const groupOrderMembers = pgTable(
  'group_order_members',
  {
    id: serial('id').primaryKey(),
    groupOrderId: text('group_order_id')
      .references(() => groupOrders.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    displayName: text('display_name').notNull(),
    role: text('role').notNull().default('member'), // host | member
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [index('group_members_order_idx').on(table.groupOrderId)]
);

export const groupOrderItems = pgTable(
  'group_order_items',
  {
    id: serial('id').primaryKey(),
    groupOrderId: text('group_order_id')
      .references(() => groupOrders.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    dishId: text('dish_id')
      .references(() => dishes.id, { onDelete: 'cascade' })
      .notNull(),
    dishName: text('dish_name').notNull(),
    unitPriceInr: integer('unit_price_inr').notNull(),
    quantity: integer('quantity').notNull().default(1),
    addedByName: text('added_by_name').notNull(),
    notes: text('notes').notNull().default(''),
    addedAt: timestamp('added_at').defaultNow().notNull(),
  },
  (table) => [index('group_items_order_idx').on(table.groupOrderId)]
);

export const evalIntents = pgTable('eval_intents', {
  id: text('id').primaryKey(),
  prompt: text('prompt').notNull(),
  category: text('category').notNull(),
  diet: text('diet').notNull().default('veg'),
  allergens: jsonb('allergens').$type<string[]>().notNull().default([]),
  city: text('city').notNull().default('Hyderabad'),
  budgetInr: integer('budget_inr').notNull().default(500),
  expectedBehavior: text('expected_behavior').notNull(),
  isDemo: boolean('is_demo').notNull().default(true),
});

export const evalRuns = pgTable('eval_runs', {
  id: text('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  summaryJson: jsonb('summary_json').$type<Record<string, unknown>>().notNull(),
  resultsJson: jsonb('results_json').$type<Array<Record<string, unknown>>>().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const datasetMeta = pgTable('dataset_meta', {
  key: text('key').primaryKey(),
  valueJson: jsonb('value_json').$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});
