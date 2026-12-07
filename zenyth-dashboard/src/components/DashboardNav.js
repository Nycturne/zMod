'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useZenythSession } from './ZenythSessionContext';

export default function DashboardNav({ isOwner: isOwnerProp = undefined }) {
  const pathname = usePathname();
  const { user, loading } = useZenythSession();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isOwner = isOwnerProp ?? Boolean(user?.isOwner);

  const navItems = [
    { href: '/', label: 'Overview', matches: ['/', '/dashboard'] },
    { href: '/rankings', label: 'Rankings', matches: ['/rankings', '/leaderboard', '/roster'] },
    { href: '/battle-pass', label: 'Battle Pass', matches: ['/battle-pass', '/battlepass'] },
    { href: '/shop', label: 'Shop', matches: ['/shop'] },
    { href: '/competitions', label: 'Competitions', matches: ['/competitions', '/matches'] },
    { href: '/rewards', label: 'Rewards', matches: ['/rewards'] },
    ...(isOwner ? [{ href: '/owner', label: 'Owner', matches: ['/owner'] }] : [])
  ];

  const isActive = (item) => item.matches.includes(pathname);

  return (
    <>
      <header className="floating-pill-header">
        <nav className="floating-pill-bar" aria-label="Primary Zenyth navigation">
          <Link href="/" className="pill-brand">
            <img
              src="/assets/zenyth-logo.png"
              alt="Zenyth Trident Emblem"
              className="pill-brand-logo"
            />
            <span>ZENYTH</span>
          </Link>

          <div className="pill-nav-links">
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`pill-nav-item ${isActive(item) ? 'active' : ''}`}
              >
                {item.label}
              </Link>
            ))}
          </div>

          <span className="pill-divider" aria-hidden="true" />

          <div className="pill-user-zone">
            {user ? (
              <>
                <Link href="/rewards" className="pill-user-chip" title={`${user.username} · ${user.clanRankName || 'Unranked'}`}>
                  <img src={user.avatarUrl} alt={user.username} className="pill-user-avatar" />
                  <span>{user.clanRankName || user.username}</span>
                </Link>
                <form action="/api/auth/logout" method="post" style={{ margin: 0 }}>
                  <button type="submit" className="pill-cta-btn">
                    Log out
                  </button>
                </form>
              </>
            ) : !loading ? (
              <>
                <Link href="/login" className="pill-nav-item" style={{ padding: '7px 11px' }}>
                  Log in
                </Link>
                <a href="/api/auth/discord" className="pill-cta-btn">
                  Discord Login
                </a>
              </>
            ) : (
              <span style={{ padding: '0 10px', fontSize: 12, color: '#52525b' }}>Syncing…</span>
            )}

            <button
              type="button"
              className="pill-mobile-toggle"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen((v) => !v)}
            >
              {mobileOpen ? 'Close' : 'Menu'}
            </button>
          </div>
        </nav>
      </header>

      {mobileOpen ? (
        <div
          className="shell"
          style={{ paddingTop: 0, paddingBottom: 12, marginTop: -12 }}
        >
          <div
            className="card"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 8,
              padding: 12,
              background: '#121215'
            }}
          >
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`filter-pill ${isActive(item) ? 'active' : ''}`}
              >
                {item.label}
              </Link>
            ))}
          </div>
        </div>
      ) : null}
    </>
  );
}
