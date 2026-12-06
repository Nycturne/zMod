import Link from 'next/link';
import { currentUser } from '../lib/auth';
import { getWebsiteDisplayConfig } from '../lib/clan-data';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const guildId = process.env.DISCORD_GUILD_ID?.trim();
  const [user, website] = await Promise.all([
    currentUser(),
    guildId ? getWebsiteDisplayConfig(guildId) : Promise.resolve({
      brandTitle: 'ZENYTH',
      tagline: 'Clan Competitive Platform',
      heroDescription:
        'Verified clan identity, dual-threshold competitive rankings, live match records, and Discord-authenticated member access.'
    })
  ]);

  return (
    <main className="shell hero">
      <div className="hero-inner">
        <span className="pill">{website.tagline}</span>
        <h1>{website.brandTitle}</h1>
        <p>{website.heroDescription}</p>
        {user ? (
          <Link href="/dashboard" className="btn">
            Open Member Dashboard
          </Link>
        ) : (
          <a href="/api/auth/discord" className="btn">
            Login with Discord
          </a>
        )}
      </div>
    </main>
  );
}
