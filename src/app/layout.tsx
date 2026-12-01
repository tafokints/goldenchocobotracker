import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import './globals.css';
import React from 'react';
import { SpeedInsights } from '@vercel/speed-insights/next';
import { Analytics } from '@vercel/analytics/next';
import { getSiteUrl, SITE_BRAND_NAME } from '@/lib/site-config';

const cinzel = localFont({
  src: '../../node_modules/@fontsource-variable/cinzel/files/cinzel-latin-wght-normal.woff2',
  weight: '400 900',
  display: 'swap',
  variable: '--font-display',
  fallback: ['Georgia', 'serif'],
});

const inter = localFont({
  src: '../../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  weight: '100 900',
  display: 'swap',
  variable: '--font-sans',
  fallback: ['system-ui', '-apple-system', 'sans-serif'],
});

const siteUrl = getSiteUrl();

export const viewport: Viewport = {
  themeColor: '#1B1612',
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: {
    default: `${SITE_BRAND_NAME} — Serialized Card Trackers & Sales Ledger`,
    template: `%s | ${SITE_BRAND_NAME}`,
  },
  description:
    'Track serialized collectible card runs including Golden Chocobo (/77), The One Ring Poster (/100), and upcoming sets with verified pulls, grading census comparisons, and realized sales.',
  keywords: [
    SITE_BRAND_NAME,
    'serialized card tracker',
    'MTG serialized cards',
    'Golden Chocobo tracker',
    'The One Ring poster /100 tracker',
    'MTG Final Fantasy',
    'MTG Lord of the Rings',
    'Magic The Gathering',
    'PSA BGS CGC pop census',
    'realized card sales',
    'rare MTG cards',
  ],
  authors: [{ name: SITE_BRAND_NAME }],
  creator: SITE_BRAND_NAME,
  publisher: SITE_BRAND_NAME,
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
  metadataBase: new URL(siteUrl),
  alternates: {
    canonical: '/',
    types: {
      'application/rss+xml': '/feed.xml',
    },
  },
  manifest: '/manifest.json',
  icons: {
    icon: [{ url: '/icons/ledger-icon.svg', type: 'image/svg+xml' }],
    shortcut: [{ url: '/icons/ledger-icon.svg', type: 'image/svg+xml' }],
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: siteUrl,
    title: `${SITE_BRAND_NAME} — Serialized Card Trackers & Sales Ledger`,
    description:
      'Community-verified serialized card trackers with pull progress, grading census comparisons, and realized sale histories.',
    siteName: SITE_BRAND_NAME,
    images: [
      {
        url: '/api/og?view=hub',
        width: 1200,
        height: 630,
        alt: `${SITE_BRAND_NAME} — Multi-Set Serialized Card Trackers`,
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: `${SITE_BRAND_NAME} — Serialized Card Trackers & Sales Ledger`,
    description:
      'Community-verified serialized card trackers with pull progress, grading census comparisons, and realized sale histories.',
    images: ['/api/og?view=hub'],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  verification: {
    google: 'Wk33xovnISzNrBj7DbC1fT1OIzs53G7IZHXtI85KDdw',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: SITE_BRAND_NAME,
  },
  other: {
    'msapplication-TileColor': '#D6A73D',
    'msapplication-config': '/browserconfig.xml',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${cinzel.variable}`}>
      <head>
        {/* Impact (TCGplayer affiliate) site verification requires the non-standard `value` attribute */}
        <meta
          name="impact-site-verification"
          content="40593af4-5546-47fe-93f6-aa0543d026c5"
          {...({ value: '40593af4-5546-47fe-93f6-aa0543d026c5' } as Record<string, string>)}
        />
      </head>
      <body className="font-sans bg-chocobo-dark text-chocobo-light min-h-screen flex flex-col">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:px-4 focus:py-2 focus:rounded-md focus:bg-chocobo-gold focus:text-chocobo-dark focus:font-semibold focus:text-sm focus:shadow-lg"
        >
          Skip to main content
        </a>
        <div id="main-content" tabIndex={-1} className="flex-1 flex flex-col focus:outline-none">
          {children}
        </div>
        <SpeedInsights />
        <Analytics />
      </body>
    </html>
  );
}
