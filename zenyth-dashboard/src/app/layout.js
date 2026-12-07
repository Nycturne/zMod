import '../styles/globals.css';
import ZenythAppShell from '../components/ZenythAppShell';

export const metadata = {
  title: 'ZENYTH · Clan Platform',
  description: 'Competitive clan ranking, Battle Pass, shop, and community dashboard for Zenyth.'
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <ZenythAppShell>{children}</ZenythAppShell>
      </body>
    </html>
  );
}
