import { redirect } from 'next/navigation';
import { currentUser } from '../../lib/auth';
import { getWebsiteDisplayConfig } from '../../lib/clan-data';

export const dynamic = 'force-dynamic';

const AUTH_ERRORS = {
  not_member: 'This Discord account is not a member of the Zenyth Discord server.',
  oauth_state: 'Your login session could not be verified (state mismatch). Please try again.',
  oauth_token: 'Discord OAuth2 code exchange failed. Please try again.',
  discord_user: 'Could not retrieve your Discord account profile.',
  oauth_failed: 'Authentication failed unexpectedly. Please try again.',
  server_config: 'Server authentication environment variables are not configured yet.'
};

export default async function LoginPage({ searchParams }) {
  const guildId = process.env.DISCORD_GUILD_ID?.trim();
  const [user, website] = await Promise.all([
    currentUser(),
    guildId ? getWebsiteDisplayConfig(guildId) : Promise.resolve({
      brandTitle: 'ZENYTH',
      loginDescription:
        'Sign in with Discord. Membership in the official Zenyth server is verified server-side before any session is issued.'
    })
  ]);
  if (user) {
    redirect('/');
  }

  const params = await searchParams;
  const errorKey = params?.error;
  const loggedOut = params?.logged_out === '1';

  return (
    <main className="shell hero">
      <div className="hero-inner">
        <img src="/assets/zenyth-logo.png" alt="Zenyth Emblem" className="hero-emblem" />
        <span className="pill pill-silver">Secure Member Access</span>
        <h1>{website.brandTitle}</h1>
        <p>{website.loginDescription}</p>

        {loggedOut && (
          <div className="notice-box">You have been signed out safely.</div>
        )}

        {errorKey && (
          <div className="error-box">
            {AUTH_ERRORS[errorKey] || 'Authentication could not be completed.'}
          </div>
        )}

        <a href="/api/auth/discord" className="btn">
          Continue with Discord
        </a>
      </div>
    </main>
  );
}
