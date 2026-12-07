'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export default function DashboardNav({ isOwner = false }) {
  const pathname = usePathname();

  const navItems = [
    { href: '/dashboard', label: 'Overview' },
    { href: '/rewards', label: 'Rewards' },
    { href: '/shop', label: 'Shop' },
    { href: '/battlepass', label: 'Battle Pass' },
    { href: '/leaderboard', label: 'Leaderboard' },
    { href: '/roster', label: 'Roster' },
    { href: '/matches', label: 'Matches' },
    ...(isOwner ? [{ href: '/owner', label: 'Owner' }] : [])
  ];

  return (
    <nav className="nav">
      <Link href="/dashboard" className="brand">
        ZENYTH
      </Link>
      <div className="nav-links">
        {navItems.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={pathname === item.href ? 'active' : undefined}
          >
            {item.label}
          </Link>
        ))}
        <form action="/api/auth/logout" method="post" style={{ margin: 0 }}>
          <button type="submit" className="btn btn-secondary btn-sm">
            Log out
          </button>
        </form>
      </div>
    </nav>
  );
}
