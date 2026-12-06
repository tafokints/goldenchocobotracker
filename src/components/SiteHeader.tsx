'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bars3Icon, XMarkIcon } from '@heroicons/react/24/outline';
import HeaderBoxQuickSearch from '@/components/HeaderBoxQuickSearch';
import type { QuickSearchBoxItem } from '@/lib/sealed-store';
import { useDialogAccessibility } from '@/lib/useDialogAccessibility';

export interface SiteNavItem {
  href: string;
  label: string;
  matchExact?: boolean;
}

export interface SiteHeaderProps {
  brandName?: string;
  brandHref?: string;
  navItems?: SiteNavItem[];
  submitHref?: string | null;
  submitLabel?: string;
  hasTopBanner?: boolean;
  quickSearchBoxes?: QuickSearchBoxItem[];
}

const DEFAULT_NAV_ITEMS: SiteNavItem[] = [
  { href: '/', label: 'All Trackers', matchExact: true },
  { href: '/boxes', label: 'Boxes' },
  { href: '/boxes/deals', label: 'Deals' },
  { href: '/golden-chocobo', label: 'Golden Chocobo' },
  { href: '/methodology', label: 'Methodology' },
];

export default function SiteHeader({
  brandName = 'Serialized Tracker',
  brandHref = '/',
  navItems = DEFAULT_NAV_ITEMS,
  submitHref = null,
  submitLabel = 'Submit Update',
  hasTopBanner = false,
  quickSearchBoxes = [],
}: SiteHeaderProps = {}) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const toggleBtnRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);

  const closeMenu = useCallback(() => {
    setMobileMenuOpen(false);
  }, []);

  // Close mobile menu on navigation
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useDialogAccessibility({
    isOpen: mobileMenuOpen,
    containerRef: drawerRef,
    onClose: closeMenu,
    lockBodyScroll: true,
    restoreFocusRef: toggleBtnRef,
  });

  const isNavItemActive = (item: SiteNavItem) => {
    if (item.href === '/') {
      return pathname === '/';
    }
    if (item.href === '/boxes' && pathname.startsWith('/boxes/deals')) {
      return false;
    }
    if (item.matchExact) {
      return pathname === item.href || pathname.startsWith(`${item.href}/card/`);
    }
    return pathname === item.href || pathname.startsWith(`${item.href}/`);
  };

  return (
    <header
      className={`relative z-40 w-full border-b border-chocobo-gold/20 bg-chocobo-dark ${
        hasTopBanner ? '' : 'pt-[env(safe-area-inset-top)]'
      }`}
    >
      {/* Top Bar sits above the mobile backdrop (z-20 > z-10) so it never dims */}
      <div className="relative z-20 bg-chocobo-dark">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 h-12 sm:h-14 flex items-center justify-between gap-3 sm:gap-4">
          <Link
            href={brandHref}
            className="font-display text-base sm:text-xl font-bold tracking-wide text-chocobo-gold hover:text-chocobo-gold-bright transition-colors truncate py-1"
          >
            {brandName}
          </Link>

          {/* Desktop Single-Row Navigation */}
          <nav
            className="hidden sm:flex items-center gap-5 md:gap-6 text-sm"
            aria-label="Primary navigation"
          >
            {navItems.map((item) => {
              const isActive = isNavItemActive(item);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? 'page' : undefined}
                  className={`transition-colors font-medium py-1 border-b-2 ${
                    isActive
                      ? 'text-chocobo-gold border-chocobo-gold'
                      : 'text-chocobo-muted border-transparent hover:text-chocobo-light'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}

            {submitHref && (
              <Link
                href={submitHref}
                aria-current={pathname === submitHref ? 'page' : undefined}
                className="text-xs sm:text-sm font-semibold px-3 py-1.5 rounded border border-chocobo-gold/70 text-chocobo-gold hover:bg-chocobo-gold hover:text-chocobo-dark transition-colors shrink-0"
              >
                {submitLabel}
              </Link>
            )}
          </nav>

          <div className="flex items-center gap-2">
            {quickSearchBoxes.length > 0 ? (
              <HeaderBoxQuickSearch boxes={quickSearchBoxes} />
            ) : null}

            {/* Mobile Hamburger Toggle (< sm) */}
            <button
              ref={toggleBtnRef}
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-primary-nav"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="sm:hidden inline-flex items-center justify-center min-w-[42px] min-h-[42px] -mr-1 rounded-md border border-chocobo-gold/25 bg-chocobo-surface/80 text-chocobo-gold hover:border-chocobo-gold/60 hover:bg-chocobo-surface transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-chocobo-gold"
            >
              {mobileMenuOpen ? (
                <XMarkIcon className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Bars3Icon className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Navigation Drawer (< sm) */}
      {mobileMenuOpen && (
        <>
          <div
            aria-hidden="true"
            onClick={closeMenu}
            className="sm:hidden fixed inset-0 z-10 bg-black/60 animate-fade-in"
          />
          <nav
            ref={drawerRef}
            id="mobile-primary-nav"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation"
            tabIndex={-1}
            className="sm:hidden absolute inset-x-0 top-full z-20 border-t border-b border-chocobo-gold/25 bg-chocobo-surface px-4 py-3 space-y-1 shadow-2xl animate-drawer-down"
          >
            <div className="flex items-center justify-between pb-1.5 mb-1 border-b border-chocobo-gold/15">
              <span className="text-xs uppercase tracking-wider font-semibold text-chocobo-muted">
                Navigation
              </span>
              <button
                type="button"
                onClick={closeMenu}
                aria-label="Close navigation menu"
                className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-md text-chocobo-muted hover:text-chocobo-gold transition-colors"
              >
                <XMarkIcon className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {navItems.map((item) => {
              const isActive = isNavItemActive(item);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={closeMenu}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex items-center min-h-[44px] px-3 py-2.5 rounded-md text-sm font-medium border-l-2 transition-colors ${
                    isActive
                      ? 'bg-chocobo-gold/10 text-chocobo-gold border-chocobo-gold'
                      : 'text-chocobo-light/95 border-transparent hover:bg-chocobo-recessed/70 hover:text-chocobo-gold'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}

            {submitHref && (
              <div className="pt-2 mt-2 border-t border-chocobo-gold/15 space-y-1">
                <Link
                  href={submitHref}
                  onClick={closeMenu}
                  aria-current={pathname === submitHref ? 'page' : undefined}
                  className="flex items-center justify-center min-h-[44px] w-full text-center text-sm font-semibold px-3 py-2.5 rounded-md border border-chocobo-gold/70 text-chocobo-gold hover:bg-chocobo-gold hover:text-chocobo-dark transition-colors"
                >
                  {submitLabel}
                </Link>
              </div>
            )}
          </nav>
        </>
      )}
    </header>
  );
}
