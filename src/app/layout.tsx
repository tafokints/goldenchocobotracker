import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { headers } from 'next/headers';
import './globals.css';
import React from 'react';
import { SpeedInsights } from '@vercel/speed-insights/next';
import { Analytics } from '@vercel/analytics/next';
import DefaultSiteChrome from '../components/DefaultSiteChrome';
import { getSiteUrl } from '@/lib/site-config';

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
    default: 'Golden Chocobo Tracker - MTG Final Fantasy Serialized Cards',
    template: '%s | Golden Chocobo Tracker',
  },
  description:
    "Track all 77 serialized Golden Chocobo cards from Magic: The Gathering's Final Fantasy collaboration. Real-time updates, reported sales, grading data, and statistics for collectors.",
  keywords: [
    'Golden Chocobo',
    'MTG Final Fantasy',
    'Magic The Gathering',
    'serialized cards',
    'collector tracker',
    'Final Fantasy cards',
    'MTG collector',
    'rare cards',
    'card tracking',
    'Golden Chocobo tracker',
  ],
  authors: [{ name: 'Golden Chocobo Tracker' }],
  creator: 'Golden Chocobo Tracker',
  publisher: 'Golden Chocobo Tracker',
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
    icon: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
  },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: siteUrl,
    title: 'Golden Chocobo Tracker - MTG Final Fantasy Serialized Cards',
    description:
      "Track all 77 serialized Golden Chocobo cards from Magic: The Gathering's Final Fantasy collaboration. Real-time updates, prices, and statistics for collectors.",
    siteName: 'Golden Chocobo Tracker',
    images: [
      {
        url: '/api/og?view=home',
        width: 1200,
        height: 630,
        alt: 'Golden Chocobo Tracker - MTG Final Fantasy Cards',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Golden Chocobo Tracker - MTG Final Fantasy Serialized Cards',
    description:
      "Track all 77 serialized Golden Chocobo cards from Magic: The Gathering's Final Fantasy collaboration.",
    images: ['/api/og?view=home'],
    creator: '@goldenchocobotracker',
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
    title: 'Chocobo Tracker',
  },
  other: {
    'msapplication-TileColor': '#D6A73D',
    'msapplication-config': '/browserconfig.xml',
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  let hideDefaultChrome = false;
  let isCustomTrackerDomain = false;
  let isHubRoute = false;
  let isCustomHubDomain = false;

  try {
    const headerList = await headers();
    hideDefaultChrome = headerList.get('x-tracker-route') === '1';
    isCustomTrackerDomain = headerList.get('x-tracker-custom-domain') === '1';
    isHubRoute = headerList.get('x-hub-route') === '1';
    isCustomHubDomain = headerList.get('x-hub-custom-domain') === '1';
  } catch {
    // Safe fallback outside an active HTTP request context
  }

  return (
    <html lang="en" className={`${inter.variable} ${cinzel.variable}`}>
      <body className="font-sans bg-chocobo-dark text-chocobo-light min-h-screen flex flex-col">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:px-4 focus:py-2 focus:rounded-md focus:bg-chocobo-gold focus:text-chocobo-dark focus:font-semibold focus:text-sm focus:shadow-lg"
        >
          Skip to main content
        </a>
        <DefaultSiteChrome
          slot="header"
          hideDefaultChrome={hideDefaultChrome}
          isCustomTrackerDomain={isCustomTrackerDomain}
          isHubRoute={isHubRoute}
          isCustomHubDomain={isCustomHubDomain}
        />
        <div id="main-content" tabIndex={-1} className="flex-1 flex flex-col focus:outline-none">
          {children}
        </div>
        <DefaultSiteChrome
          slot="footer"
          hideDefaultChrome={hideDefaultChrome}
          isCustomTrackerDomain={isCustomTrackerDomain}
          isHubRoute={isHubRoute}
          isCustomHubDomain={isCustomHubDomain}
        />
        <SpeedInsights />
        <Analytics />
      </body>
    </html>
  );
}
