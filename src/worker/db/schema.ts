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

export const stores = sqliteTable(
  'stores',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
  },
  (t) => [index('stores_user_idx').on(t.userId)],
)

export const products = sqliteTable(
  'products',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    kind: text('kind', { enum: ['weight', 'volume', 'count'] })
      .$type<UnitKind>()
      .notNull(),
  },
  (t) => [index('products_user_idx').on(t.userId)],
)

export const offers = sqliteTable(
  'offers',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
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
  },
  (t) => [
    uniqueIndex('offers_unique_key').on(t.userId, t.productId, t.storeId, t.brandNorm, t.packQtyBase),
    index('offers_user_idx').on(t.userId),
  ],
)

export const choices = sqliteTable(
  'choices',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['offer', 'cheapest'] }).notNull(),
    offerId: text('offer_id').references(() => offers.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.productId] })],
)

export const listItems = sqliteTable(
  'list_items',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    productId: text('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    qty: real('qty').notNull().default(1),
    bought: integer('bought', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [index('list_items_user_idx').on(t.userId)],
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
