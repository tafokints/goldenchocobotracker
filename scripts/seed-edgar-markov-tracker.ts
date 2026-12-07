import { config } from 'dotenv';
config({ path: '.env.local' });
config();
import { and, eq } from 'drizzle-orm';
import {
  getDb,
  priceEvents,
  serialItems,
  series,
  trackers,
  type GradeSnapshot,
} from '../src/db';
import { buildEbayAffiliateSearchUrl } from '../src/lib/affiliate';
import { buildTcgplayerAffiliateProductUrl } from '../src/lib/sealed-pricing';

interface VerifiedEdgarSighting {
  serialNumber: number;
  saleDate: string;
  priceCents: number;
  platform: 'eBay' | 'TCGplayer';
  sourceUrl: string;
  gradingService?: string;
  grade?: number;
  gradeLabel?: string;
  notes?: string;
}

const PRICECHARTING_ARCHIVE_URL =
  'https://www.pricecharting.com/game/magic-innistrad-remastered/edgar-markov-serialized-491';

/**
 * Real, publicly verified serialized Edgar Markov (#0491, /500) completed sales from eBay & TCGplayer
 * archives (organic non-affiliate proof URLs only).
 */
const VERIFIED_EDGAR_SALES: VerifiedEdgarSighting[] = [
  {
    serialNumber: 9,
    saleDate: '2025-05-08',
    priceCents: 310000,
    platform: 'eBay',
    sourceUrl: 'https://www.ebay.com/itm/396552760535',
    notes: 'Early single-digit #009/500 Movie Poster Double Rainbow Foil sale.',
  },
  {
    serialNumber: 12,
    saleDate: '2025-06-19',
    priceCents: 185000,
    platform: 'eBay',
    sourceUrl: 'https://www.ebay.com/itm/388597467342',
  },
  {
    serialNumber: 16,
    saleDate: '2026-08-16',
    priceCents: 329500,
    platform: 'TCGplayer',
    sourceUrl: PRICECHARTING_ARCHIVE_URL,
  },
  {
    serialNumber: 31,
    saleDate: '2025-12-11',
    priceCents: 293902,
    platform: 'eBay',
    sourceUrl: 'https://www.ebay.com/itm/326877418740',
    notes: 'Sold in MNT 9.5 holder.',
  },
  {
    serialNumber: 39,
    saleDate: '2025-09-02',
    priceCents: 250000,
    platform: 'eBay',
    sourceUrl: 'https://www.ebay.com/itm/156822746088',
  },
  {
    serialNumber: 47,
    saleDate: '2025-06-26',
    priceCents: 205740,
    platform: 'eBay',
    sourceUrl: 'https://www.ebay.com/itm/256987716859',
  },
  {
    serialNumber: 50,
    saleDate: '2026-01-20',
    priceCents: 330000,
    platform: 'TCGplayer',
    sourceUrl: PRICECHARTING_ARCHIVE_URL,
    gradingService: 'BGS',
    grade: 9.5,
    gradeLabel: 'Gem Mint',
  },
  {
    serialNumber: 55,
    saleDate: '2026-08-20',
    priceCents: 350000,
    platform: 'TCGplayer',
    sourceUrl: PRICECHARTING_ARCHIVE_URL,
    gradingService: 'BGS',
    grade: 9.5,
    gradeLabel: 'Gem Mint',
  },
  {
    serialNumber: 77,
    saleDate: '2026-05-26',
    priceCents: 207901,
    platform: 'eBay',
    sourceUrl: 'https://www.ebay.com/itm/406952237466',
  },
  {
    serialNumber: 90,
    saleDate: '2025-07-06',
    priceCents: 180400,
    platform: 'eBay',
    sourceUrl: 'https://www.ebay.com/itm/357198100630',
  },
  {
    serialNumber: 102,
    saleDate: '2026-02-01',
    priceCents: 275000,
    platform: 'TCGplayer',
    sourceUrl: PRICECHARTING_ARCHIVE_URL,
  },
  {
    serialNumber: 108,
    saleDate: '2025-08-20',
    priceCents: 210000,
    platform: 'eBay',
    sourceUrl: 'https://www.ebay.com/itm/197550474135',
  },
  {
    serialNumber: 123,
    saleDate: '2025-07-06',
    priceCents: 237500,
    platform: 'eBay',
    sourceUrl: 'https://www.ebay.com/itm/277240497116',
    notes: 'Sequential #123/500 collector serial.',
  },
  {
    serialNumber: 153,
    saleDate: '2025-03-13',
    priceCents: 300000,
    platform: 'eBay',
    sourceUrl: 'https://www.ebay.com/itm/186944492923',
  },
  {
    serialNumber: 245,
    saleDate: '2026-04-12',
    priceCents: 350000,
    platform: 'TCGplayer',
    sourceUrl: PRICECHARTING_ARCHIVE_URL,
    gradingService: 'BGS',
    grade: 9.5,
    gradeLabel: 'Gem Mint',
  },
  {
    serialNumber: 298,
    saleDate: '2025-08-24',
    priceCents: 198000,
    platform: 'eBay',
    sourceUrl: 'https://www.ebay.com/itm/146591929093',
  },
  {
    serialNumber: 313,
    saleDate: '2025-10-29',
    priceCents: 200000,
    platform: 'eBay',
    sourceUrl: 'https://www.ebay.com/itm/317475927532',
  },
  {
    serialNumber: 401,
    saleDate: '2026-02-12',
    priceCents: 249998,
    platform: 'TCGplayer',
    sourceUrl: PRICECHARTING_ARCHIVE_URL,
  },
  {
    serialNumber: 431,
    saleDate: '2026-04-28',
    priceCents: 249999,
    platform: 'TCGplayer',
    sourceUrl: PRICECHARTING_ARCHIVE_URL,
  },
  {
    serialNumber: 437,
    saleDate: '2026-03-02',
    priceCents: 259999,
    platform: 'eBay',
    sourceUrl: 'https://www.ebay.com/itm/227113157269',
  },
  {
    serialNumber: 480,
    saleDate: '2026-07-21',
    priceCents: 299999,
    platform: 'TCGplayer',
    sourceUrl: PRICECHARTING_ARCHIVE_URL,
  },
];

async function main() {
  const db = getDb();

  const trackerValues = {
    slug: 'edgar-markov',
    customDomain: null,
    name: 'Edgar Markov Serialized Tracker',
    game: 'MTG',
    setName: 'Innistrad Remastered',
    description:
      'Community-verified ledger tracking all 500 serialized Double Rainbow Foil Movie Poster copies of Edgar Markov (#0491, art by Jack Hughes) from Innistrad Remastered.',
    themeConfig: {
      accentHex: '#E11D48',
      accentBrightHex: '#FB7185',
      bgHex: '#110A0D',
      surfaceHex: '#1B1115',
      recessedHex: '#0B0608',
      fgHex: '#F8EFF1',
      mutedHex: '#B39AA0',
      brandTitle: 'Edgar Markov /500',
      motifLabel: 'INR M 0491 · Movie Poster Headliner',
      referenceImageUrl: '/images/edgar-markov/reference-art.jpg',
      loreHeadline: 'Movie Poster Headliner · Double Rainbow Foil',
      loreBlurb:
        'Issued exclusively in English Innistrad Remastered Collector Boosters (January 2025) as Wizards of the Coast’s sole serialized headliner for the set. Jack Hughes reimagines the progenitor of Innistrad’s vampires in gothic cinema poster style across 500 individually numbered copies.',
      artistName: 'Jack Hughes',
      cardCode: 'M 0491 · INR ★ EN',
      ipNotice:
        'Unofficial community fan ledger — not affiliated with, endorsed, or sponsored by Wizards of the Coast. Magic: The Gathering and Innistrad are trademarks of Wizards of the Coast LLC.',
    },
    affiliateConfig: [
      {
        name: 'Edgar Markov (#0491 Serialized) — TCGplayer',
        merchant: 'TCGplayer' as const,
        url: buildTcgplayerAffiliateProductUrl(596424, { subId1: 'edgar-tracker-single' }),
      },
      {
        name: 'Edgar Markov (/500 Serialized) — Active eBay Listings',
        merchant: 'eBay' as const,
        url: buildEbayAffiliateSearchUrl(
          'MTG "Edgar Markov" Serialized 500 491 -proxy -custom -playmat',
          { customId: 'edgar-markov-active' }
        ),
      },
      {
        name: 'Innistrad Remastered Collector Booster Boxes',
        merchant: 'TCGplayer' as const,
        url: buildTcgplayerAffiliateProductUrl(594681, { subId1: 'edgar-inr-cbb' }),
      },
    ],
    communityLinks: [
      {
        name: 'Scryfall — Edgar Markov (#0491)',
        url: 'https://scryfall.com/card/inr/491/edgar-markov',
        description:
          'Official card reference, collector number M 0491, and Jack Hughes Movie Poster artwork.',
      },
      {
        name: 'PriceCharting — Serialized #491 Sales Archive',
        url: PRICECHARTING_ARCHIVE_URL,
        description:
          'Completed eBay & TCGplayer realized sale comps for Serialized Edgar Markov /500.',
      },
      {
        name: 'Innistrad Remastered Sealed Box Telemetry',
        url: 'https://serializedtracker.com/boxes/sets/inr',
        description:
          'Live Collector vs. Play Booster Box prices, TCG Low floors, and per-pack math.',
      },
    ],
    seoConfig: {
      title: 'Edgar Markov Serialized /500 Tracker — Registry, Comps & Pop Census',
      description:
        'Live census of all 500 serialized Edgar Markov (#0491 Movie Poster Double Rainbow Foil) cards from Innistrad Remastered: verified pulls, BGS/PSA/CGC slabs, and realized auction comps.',
      keywords: [
        'edgar markov serialized',
        'edgar markov /500',
        'edgar markov 491 price',
        'innistrad remastered serialized',
        'edgar markov movie poster foil',
      ],
      iconicNumbers: {
        '1': 'Alpha First Print (#001)',
        '13': 'Triskaidekaphobia (#013)',
        '69': 'Collector Favorite (#069)',
        '100': 'Century Print (#100)',
        '123': 'Sequential (#123)',
        '234': 'Base INR Number (#234)',
        '333': 'Triple Three (#333)',
        '420': 'Collector Meme (#420)',
        '491': 'Poster Collector Match (#491)',
        '500': 'Omega Final Print (#500)',
      },
    },
    affiliateLinksEnabled: true,
    isPublished: true,
    updatedAt: new Date(),
  };

  const [tracker] = await db
    .insert(trackers)
    .values(trackerValues)
    .onConflictDoUpdate({
      target: trackers.slug,
      set: trackerValues,
    })
    .returning();

  const [seriesRow] = await db
    .insert(series)
    .values({
      trackerId: tracker.id,
      slug: 'edgar-markov-500',
      name: 'Edgar Markov (Movie Poster)',
      serialMin: 1,
      serialMax: 500,
      sortOrder: 0,
    })
    .onConflictDoUpdate({
      target: [series.trackerId, series.slug],
      set: {
        name: 'Edgar Markov (Movie Poster)',
        serialMin: 1,
        serialMax: 500,
      },
    })
    .returning();

  let upsertedItems = 0;
  let insertedEvents = 0;

  for (const s of VERIFIED_EDGAR_SALES) {
    const gradeAtSale: GradeSnapshot | null =
      s.gradingService && s.grade !== undefined
        ? {
            service: s.gradingService,
            grade: s.grade,
            ...(s.gradeLabel ? { gradeLabel: s.gradeLabel } : {}),
          }
        : null;

    const [item] = await db
      .insert(serialItems)
      .values({
        seriesId: seriesRow.id,
        serialNumber: s.serialNumber,
        status: 'verified',
        dateFound: s.saleDate,
        pullChannel: 'unknown',
        sourceUrl: s.sourceUrl,
        latestPriceCents: s.priceCents,
        latestPriceDate: s.saleDate,
        gradingService: s.gradingService ?? null,
        grade: s.grade ?? null,
        gradeLabel: s.gradeLabel ?? null,
        dateGraded: s.gradingService ? s.saleDate : null,
        verificationTier: s.gradingService ? 'slab_cert_verified' : 'photo_stamp_verified',
        discoveryKind: 'completed_sale',
        notes: s.notes ?? null,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [serialItems.seriesId, serialItems.serialNumber],
        set: {
          status: 'verified',
          pullChannel: 'unknown',
          sourceUrl: s.sourceUrl,
          latestPriceCents: s.priceCents,
          latestPriceDate: s.saleDate,
          ...(s.gradingService
            ? {
                gradingService: s.gradingService,
                grade: s.grade ?? null,
                gradeLabel: s.gradeLabel ?? null,
              }
            : {}),
          ...(s.notes ? { notes: s.notes } : {}),
          updatedAt: new Date(),
        },
      })
      .returning();
    upsertedItems++;

    const existingEvents = await db
      .select({ id: priceEvents.id })
      .from(priceEvents)
      .where(
        and(
          eq(priceEvents.itemId, item.id),
          eq(priceEvents.eventDate, s.saleDate),
          eq(priceEvents.priceCents, s.priceCents)
        )
      )
      .limit(1);

    if (existingEvents.length === 0) {
      await db.insert(priceEvents).values({
        itemId: item.id,
        priceCents: s.priceCents,
        currency: 'USD',
        eventType: 'sale',
        eventDate: s.saleDate,
        platform: s.platform,
        gradeAtSale,
        sourceUrl: s.sourceUrl,
      });
      insertedEvents++;
    }
  }

  console.log(
    `Seeded tracker "${tracker.slug}" (${seriesRow.slug}): ${upsertedItems}/500 verified serials, ${insertedEvents} new sale events.`
  );
}

main().catch((err) => {
  console.error('Edgar Markov seed failed:', err);
  process.exit(1);
});
