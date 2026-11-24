import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import type { Nutrition, Unit, UnitKind } from '../../shared/types'

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
})

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: integer('expires_at').notNull(),
})

export const groups = sqliteTable('groups', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  createdAt: text('created_at').notNull(),
})

export const groupMembers = sqliteTable(
  'group_members',
  {
    groupId: text('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role', { enum: ['owner', 'member'] }).$type<'owner' | 'member'>().notNull(),
    joinedAt: text('joined_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.userId] }), index('group_members_user_idx').on(t.userId)],
)

export const stores = sqliteTable(
  'stores',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    groupId: text('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    discountPercent: real('discount_percent'),
    discountUntil: text('discount_until'),
    discountNote: text('discount_note').notNull().default(''),
  },
  (t) => [index('stores_user_idx').on(t.userId), index('stores_group_idx').on(t.groupId)],
)

export const categories = sqliteTable(
  'categories',
  {
    id: text('id').primaryKey(),
    groupId: text('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    emoji: text('emoji'),
  },
  (t) => [index('categories_group_idx').on(t.groupId)],
)

export const products = sqliteTable(
  'products',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    groupId: text('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    kind: text('kind', { enum: ['weight', 'volume', 'count'] })
      .$type<UnitKind>()
      .notNull(),
    categoryId: text('category_id').references(() => categories.id, { onDelete: 'set null' }),
    emoji: text('emoji'),
  },
  (t) => [index('products_user_idx').on(t.userId), index('products_group_idx').on(t.groupId)],
)

export const offers = sqliteTable(
  'offers',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    groupId: text('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    storeId: text('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    brand: text('brand').notNull(),
    brandNorm: text('brand_norm').notNull(),
    packQty: real('pack_qty'),
    packUnit: text('pack_unit', { enum: ['g', 'kg', 'ml', 'l', 'un'] }).$type<Unit>(),
    packQtyBase: real('pack_qty_base').notNull().default(0),
    priceMode: text('price_mode', { enum: ['pack', 'per_base'] }).notNull(),
    priceCents: integer('price_cents').notNull(),
    pricePerBaseCents: real('price_per_base_cents').notNull(),
    nutrition: text('nutrition', { mode: 'json' }).$type<Nutrition>(),
    quality: integer('quality'),
    notes: text('notes').notNull().default(''),
    updatedAt: text('updated_at').notNull(),
    previousPriceCents: integer('previous_price_cents'),
    priceChangedAt: text('price_changed_at'),
  },
  (t) => [
    uniqueIndex('offers_unique_key').on(t.groupId, t.productId, t.storeId, t.brandNorm, t.packQtyBase),
    index('offers_user_idx').on(t.userId),
    index('offers_group_idx').on(t.groupId),
  ],
)

export const priceHistory = sqliteTable(
  'price_history',
  {
    id: text('id').primaryKey(),
    groupId: text('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    offerId: text('offer_id')
      .notNull()
      .references(() => offers.id, { onDelete: 'cascade' }),
    priceCents: integer('price_cents').notNull(),
    pricePerBaseCents: real('price_per_base_cents').notNull(),
    recordedAt: text('recorded_at').notNull(),
  },
  (t) => [index('price_history_offer_idx').on(t.offerId, t.recordedAt)],
)

export const choices = sqliteTable(
  'choices',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    groupId: text('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['offer', 'cheapest'] }).notNull(),
    offerId: text('offer_id').references(() => offers.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.productId] }),
    uniqueIndex('choices_group_product').on(t.groupId, t.productId),
  ],
)

export const listItems = sqliteTable(
  'list_items',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    groupId: text('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    qty: real('qty').notNull().default(1),
    bought: integer('bought', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [index('list_items_user_idx').on(t.userId), index('list_items_group_idx').on(t.groupId)],
)

export const aiSettings = sqliteTable('ai_settings', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  provider: text('provider', { enum: ['gemini', 'anthropic', 'openai'] }).$type<'gemini' | 'anthropic' | 'openai'>().notNull(),
  model: text('model').notNull(),
  keyCipher: text('key_cipher').notNull(),
  keyIv: text('key_iv').notNull(),
})

export const purchases = sqliteTable(
  'purchases',
  {
    id: text('id').primaryKey(),
    groupId: text('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    tripId: text('trip_id').notNull(),
    productId: text('product_id').references(() => products.id, { onDelete: 'set null' }),
    productName: text('product_name').notNull(),
    storeId: text('store_id').references(() => stores.id, { onDelete: 'set null' }),
    storeName: text('store_name'),
    qty: real('qty').notNull(),
    unitPriceCents: integer('unit_price_cents'),
    boughtAt: text('bought_at').notNull(),
  },
  (t) => [index('purchases_group_bought_idx').on(t.groupId, t.boughtAt), index('purchases_trip_idx').on(t.tripId)],
)

export const productPhotos = sqliteTable('product_photos', {
  productId: text('product_id')
    .primaryKey()
    .references(() => products.id, { onDelete: 'cascade' }),
  groupId: text('group_id')
    .notNull()
    .references(() => groups.id, { onDelete: 'cascade' }),
  mime: text('mime', { enum: ['image/jpeg', 'image/webp'] }).$type<'image/jpeg' | 'image/webp'>().notNull(),
  data: text('data').notNull(),
  updatedAt: text('updated_at').notNull(),
})

export const groupInvites = sqliteTable(
  'group_invites',
  {
    id: text('id').primaryKey(),
    groupId: text('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    invitedBy: text('invited_by')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: text('created_at').notNull(),
  },
  (t) => [uniqueIndex('group_invites_group_email').on(t.groupId, t.email), index('group_invites_email_idx').on(t.email)],
)
