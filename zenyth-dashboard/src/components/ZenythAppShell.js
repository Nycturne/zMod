'use client';

import { usePathname } from 'next/navigation';
import { ZenythSessionProvider } from './ZenythSessionContext';
import DashboardNav from './DashboardNav';

export default function ZenythAppShell({ children }) {
  const pathname = usePathname();

  return (
    <ZenythSessionProvider>
      <DashboardNav />
      <div key={pathname} className="page-transition">
        {children}
      </div>
    </ZenythSessionProvider>
  );
}
