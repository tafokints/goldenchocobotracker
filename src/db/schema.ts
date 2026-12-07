import {
  bigint,
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import type {
  AffiliateProductLink,
  CommunityResourceLink,
  TrackerSponsorConfig,
} from '@/lib/affiliate';
import type { PullChannel } from '@/lib/types';

export type ConsignmentInquiryType =
  | 'sell_consign'
  | 'grading_concierge'
  | 'insurance_dossier'
  | 'sponsor_inquiry';

export type ConsignmentInquiryStatus = 'new' | 'contacted' | 'referred' | 'closed';

export type VerificationTier =
  | 'photo_stamp_verified'
  | 'slab_cert_verified'
  | 'masked_op_confirmed'
  | 'community_claim';

export type DiscoveryKind = 'original_pull' | 'first_sighting' | 'completed_sale';

export interface GradingSubgrades {
  centering?: number;
  corners?: number;
  edges?: number;
  surface?: number;
}

export interface GradeSnapshot {
  service: string;
  grade: number;
  gradeLabel?: string;
}

export interface RegistryCensusEntry {
  service: string;
  totalGraded: number;
  topTierLabel?: string;
  topTierCount?: number;
  breakdownNote?: string;
  sourceUrl?: string;
}

export interface RegistryCensusSnapshot {
  auditDate: string;
  entries: RegistryCensusEntry[];
  excludedLookalikesNote?: string;
}

export interface TrackerThemeConfig {
  accentHex: string;
  accentBrightHex?: string;
  bgHex: string;
  surfaceHex?: string;
  recessedHex?: string;
  fgHex: string;
  mutedHex?: string;
  secondaryHex?: string;
  brandTitle?: string;
  motifLabel?: string;
  referenceImageUrl?: string;
  ipNotice?: string;
  loreHeadline?: string;
  loreBlurb?: string;
  artistName?: string;
  cardCode?: string;
}

export interface TrackerSeoConfig {
  title?: string;
  description?: string;
  ogImage?: string;
  keywords?: string[];
  iconicNumbers?: Record<string, string>;
}

export type SubmissionType =
  | 'new_find'
  | 'price_sale'
  | 'grading_update'
  | 'photo_upload'
  | 'correction';

export type SubmissionStatus = 'pending' | 'approved' | 'rejected';

export interface SubmissionPayload {
  foundBy?: string;
  dateFound?: string;
  pullChannel?: PullChannel;
  region?: string;
  sourceUrl?: string;
  marketplaceUrl?: string;
  marketplaceLabel?: string;
  price?: number;
  saleDate?: string;
  platform?: string;
  soldBy?: string;
  soldTo?: string;
  gradingService?: string;
  grade?: number;
  gradeLabel?: string;
  certNumber?: string;
  dateGraded?: string;
  subgrades?: GradingSubgrades;
  verificationTier?: VerificationTier;
  discoveryKind?: DiscoveryKind;
  gradeAtSale?: GradeSnapshot | null;
  notes?: string;
}

export const trackers = pgTable('trackers', {
  id: uuid('id').defaultRandom().primaryKey(),
  slug: text('slug').notNull().unique(),
  customDomain: text('custom_domain').unique(),
  name: text('name').notNull(),
  game: text('game').notNull().default('mtg'),
  setName: text('set_name').notNull(),
  description: text('description').notNull(),
  themeConfig: jsonb('theme_config').$type<TrackerThemeConfig>().notNull(),
  affiliateConfig: jsonb('affiliate_config').$type<AffiliateProductLink[]>().notNull().default([]),
  sponsorConfig: jsonb('sponsor_config').$type<TrackerSponsorConfig | null>(),
  communityLinks: jsonb('community_links').$type<CommunityResourceLink[]>().notNull().default([]),
  seoConfig: jsonb('seo_config').$type<TrackerSeoConfig>().notNull().default({}),
  /** Safety gate: only enable affiliate links after registering this domain with EPN/Amazon/Impact. */
  affiliateLinksEnabled: boolean('affiliate_links_enabled').notNull().default(false),
  isPublished: boolean('is_published').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const series = pgTable(
  'series',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    trackerId: uuid('tracker_id')
      .notNull()
      .references(() => trackers.id, { onDelete: 'cascade' }),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    serialMin: integer('serial_min').notNull().default(1),
    serialMax: integer('serial_max').notNull(),
    imagePlaceholderUrl: text('image_placeholder_url'),
    registryCensus: jsonb('registry_census').$type<RegistryCensusSnapshot>(),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('series_tracker_slug_idx').on(table.trackerId, table.slug)]
);

export const serialItems = pgTable(
  'serial_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    seriesId: uuid('series_id')
      .notNull()
      .references(() => series.id, { onDelete: 'cascade' }),
    serialNumber: integer('serial_number').notNull(),
    status: text('status').$type<'unfound' | 'verified'>().notNull().default('unfound'),
    foundBy: text('found_by'),
    dateFound: text('date_found'),
    pullChannel: text('pull_channel').$type<PullChannel>(),
    region: text('region'),
    sourceUrl: text('source_url'),
    marketplaceUrl: text('marketplace_url'),
    marketplaceLabel: text('marketplace_label'),
    imageUrl: text('image_url'),
    latestPriceCents: bigint('latest_price_cents', { mode: 'number' }),
    latestPriceDate: text('latest_price_date'),
    gradingService: text('grading_service'),
    grade: doublePrecision('grade'),
    gradeLabel: text('grade_label'),
    certNumber: text('cert_number'),
    dateGraded: text('date_graded'),
    subgrades: jsonb('subgrades').$type<GradingSubgrades>(),
    verificationTier: text('verification_tier').$type<VerificationTier>(),
    discoveryKind: text('discovery_kind').$type<DiscoveryKind>(),
    notes: text('notes'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('serial_items_series_number_idx').on(table.seriesId, table.serialNumber)]
);

export const priceEvents = pgTable(
  'price_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    itemId: uuid('item_id')
      .notNull()
      .references(() => serialItems.id, { onDelete: 'cascade' }),
    priceCents: bigint('price_cents', { mode: 'number' }).notNull(),
    currency: text('currency').notNull().default('USD'),
    eventType: text('event_type').$type<'sale' | 'listing'>().notNull().default('sale'),
    eventDate: text('event_date').notNull(),
    platform: text('platform'),
    gradeAtSale: jsonb('grade_at_sale').$type<GradeSnapshot>(),
    sourceUrl: text('source_url'),
    soldBy: text('sold_by'),
    soldTo: text('sold_to'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('price_events_item_date_idx').on(table.itemId, table.eventDate)]
);

export const submissions = pgTable(
  'submissions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    trackerId: uuid('tracker_id')
      .notNull()
      .references(() => trackers.id, { onDelete: 'cascade' }),
    seriesId: uuid('series_id')
      .notNull()
      .references(() => series.id, { onDelete: 'cascade' }),
    serialNumber: integer('serial_number').notNull(),
    submissionType: text('submission_type').$type<SubmissionType>().notNull(),
    payloadJson: jsonb('payload_json').$type<SubmissionPayload>().notNull(),
    proofUrl: text('proof_url'),
    proofImageKey: text('proof_image_key'),
    submitterHandle: text('submitter_handle'),
    submitterIpHash: text('submitter_ip_hash').notNull(),
    status: text('status').$type<SubmissionStatus>().notNull().default('pending'),
    reviewedBy: text('reviewed_by'),
    reviewNote: text('review_note'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  },
  (table) => [
    index('submissions_status_created_idx').on(table.status, table.createdAt),
    index('submissions_dedupe_idx').on(
      table.seriesId,
      table.serialNumber,
      table.submissionType,
      table.status
    ),
  ]
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorId: text('actor_id').notNull(),
    actorLogin: text('actor_login'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    beforeJson: jsonb('before_json'),
    afterJson: jsonb('after_json'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('audit_logs_entity_idx').on(table.entityType, table.entityId)]
);

export const trackerRoles = pgTable(
  'tracker_roles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    trackerId: uuid('tracker_id')
      .notNull()
      .references(() => trackers.id, { onDelete: 'cascade' }),
    githubUserId: text('github_user_id'),
    githubLogin: text('github_login'),
    role: text('role').$type<'owner' | 'moderator'>().notNull().default('moderator'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('tracker_roles_tracker_idx').on(table.trackerId)]
);

export const consignmentInquiries = pgTable(
  'consignment_inquiries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    trackerId: uuid('tracker_id').references(() => trackers.id, { onDelete: 'set null' }),
    trackerSlug: text('tracker_slug').notNull(),
    seriesSlug: text('series_slug'),
    serialNumber: integer('serial_number'),
    inquiryType: text('inquiry_type')
      .$type<ConsignmentInquiryType>()
      .notNull()
      .default('sell_consign'),
    cardCondition: text('card_condition').notNull().default('Ungraded / Raw'),
    estimatedValueBand: text('estimated_value_band'),
    contactEmail: text('contact_email').notNull(),
    contactHandle: text('contact_handle'),
    notes: text('notes'),
    status: text('status').$type<ConsignmentInquiryStatus>().notNull().default('new'),
    adminNote: text('admin_note'),
    submitterIpHash: text('submitter_ip_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('consignment_inquiries_status_created_idx').on(table.status, table.createdAt),
    index('consignment_inquiries_tracker_serial_idx').on(table.trackerSlug, table.serialNumber),
  ]
);

export type SealedProductType =
  | 'collector_box'
  | 'collector_pack'
  | 'collector_case'
  | 'omega_box'
  | 'play_box'
  | 'set_box'
  | 'draft_box'
  | 'gift_bundle';

export type SealedLanguage = 'en' | 'ja' | 'other';

export type SealedEdition = 'standard' | 'special_edition';

export type SealedPriceSource = 'tcgplayer' | 'pricecharting';

export type SealedSyncTrigger = 'github_cron' | 'admin_manual' | 'backfill';

export type SealedSyncStatus = 'running' | 'success' | 'partial' | 'failed';

export interface SealedTopHit {
  name: string;
  marketCents: number;
  imageUrl: string | null;
  tcgplayerProductId: number | null;
  isSerialized?: boolean;
  treatment?: string | null;
}

export const sealedProducts = pgTable(
  'sealed_products',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    slug: text('slug').notNull().unique(),
    setCode: text('set_code').notNull(),
    setName: text('set_name').notNull(),
    name: text('name').notNull(),
    productType: text('product_type').$type<SealedProductType>().notNull(),
    language: text('language').$type<SealedLanguage>().notNull().default('en'),
    edition: text('edition').$type<SealedEdition>().notNull().default('standard'),
    packsPerUnit: integer('packs_per_unit').notNull().default(12),
    releaseDate: text('release_date'),
    msrpCents: integer('msrp_cents'),
    isUniversesBeyond: boolean('is_universes_beyond').notNull().default(false),
    hasSerializedCards: boolean('has_serialized_cards').notNull().default(false),
    serializedNote: text('serialized_note'),
    topHitsJson: jsonb('top_hits_json').$type<SealedTopHit[]>().notNull().default([]),
    imageUrl: text('image_url'),
    trackerId: uuid('tracker_id').references(() => trackers.id, { onDelete: 'set null' }),
    tcgplayerProductId: integer('tcgplayer_product_id').unique(),
    tcgplayerGroupId: integer('tcgplayer_group_id'),
    pricechartingId: text('pricecharting_id').unique(),
    mtgjsonUuid: text('mtgjson_uuid').unique(),
    latestTcgMarketCents: integer('latest_tcg_market_cents'),
    latestTcgLowCents: integer('latest_tcg_low_cents'),
    latestEbayMarketCents: integer('latest_ebay_market_cents'),
    latestSalesVolume: integer('latest_sales_volume'),
    change7dPct: doublePrecision('change_7d_pct'),
    change30dPct: doublePrecision('change_30d_pct'),
    change90dPct: doublePrecision('change_90d_pct'),
    allTimeHighCents: integer('all_time_high_cents'),
    allTimeLowCents: integer('all_time_low_cents'),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('sealed_products_set_type_lang_idx').on(table.setCode, table.productType, table.language),
    index('sealed_products_tracker_idx').on(table.trackerId),
    index('sealed_products_type_lang_price_idx').on(
      table.productType,
      table.language,
      table.latestTcgMarketCents
    ),
  ]
);

export const sealedPriceSnapshots = pgTable(
  'sealed_price_snapshots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    productId: uuid('product_id')
      .notNull()
      .references(() => sealedProducts.id, { onDelete: 'cascade' }),
    source: text('source').$type<SealedPriceSource>().notNull(),
    snapshotDate: text('snapshot_date').notNull(),
    marketCents: integer('market_cents').notNull(),
    lowCents: integer('low_cents'),
    midCents: integer('mid_cents'),
    highCents: integer('high_cents'),
    salesVolume: integer('sales_volume'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('sealed_price_snapshots_prod_src_date_idx').on(
      table.productId,
      table.source,
      table.snapshotDate
    ),
    index('sealed_price_snapshots_prod_date_idx').on(table.productId, table.snapshotDate),
  ]
);

export const sealedSyncRuns = pgTable(
  'sealed_sync_runs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    trigger: text('trigger').$type<SealedSyncTrigger>().notNull(),
    status: text('status').$type<SealedSyncStatus>().notNull().default('running'),
    tcgUpdatedCount: integer('tcg_updated_count').notNull().default(0),
    pcUpdatedCount: integer('pc_updated_count').notNull().default(0),
    unmatchedCount: integer('unmatched_count').notNull().default(0),
    errorSummary: text('error_summary'),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (table) => [index('sealed_sync_runs_started_idx').on(table.startedAt)]
);

export type SealedAlertChannel = 'email' | 'discord_webhook';

export type SealedAlertRuleType = 'sku_target' | 'deals_digest';

export const sealedPriceAlerts = pgTable(
  'sealed_price_alerts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    channel: text('channel').$type<SealedAlertChannel>().notNull(),
    destination: text('destination').notNull(),
    ruleType: text('rule_type').$type<SealedAlertRuleType>().notNull().default('sku_target'),
    productSlug: text('product_slug'),
    targetPriceCents: integer('target_price_cents'),
    unsubscribeToken: text('unsubscribe_token').notNull().unique(),
    isActive: boolean('is_active').notNull().default(true),
    lastNotifiedAt: timestamp('last_notified_at', { withTimezone: true }),
    lastNotifiedPriceCents: integer('last_notified_price_cents'),
    submitterIpHash: text('submitter_ip_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('sealed_price_alerts_active_rule_idx').on(
      table.isActive,
      table.ruleType,
      table.productSlug
    ),
    uniqueIndex('sealed_price_alerts_dest_rule_idx').on(
      table.channel,
      table.destination,
      table.ruleType,
      table.productSlug
    ),
  ]
);
