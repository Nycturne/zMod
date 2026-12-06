import '../styles/globals.css';

export const metadata = {
  title: 'ZENYTH · Clan Platform',
  description: 'Competitive clan ranking, match history, and community dashboard for Zenyth.'
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
