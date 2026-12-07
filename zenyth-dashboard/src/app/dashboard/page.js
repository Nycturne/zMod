'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import DashboardNav from '../../components/DashboardNav';
import StatCard from '../../components/StatCard';
import MatchList from '../../components/MatchList';
import { formatDateTime, formatShortDate } from '../../lib/formatters';

export default function DashboardPage() {
  const [user, setUser] = useState(null);
  const [website, setWebsite] = useState(null);
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const [meRes, matchRes] = await Promise.all([
          fetch('/api/me', { cache: 'no-store' }),
          fetch('/api/matches?scope=mine&page=1&pageSize=10', { cache: 'no-store' })
        ]);

        if (meRes.status === 401) {
          if (active) {
            setError('Your session expired or is missing. Please log in with Discord.');
            setLoading(false);
          }
          return;
        }
        if (!meRes.ok) {
          throw new Error('Failed to load profile');
        }

        const meData = await meRes.json();
        const matchData = matchRes.ok ? await matchRes.json() : { items: [] };

        if (active) {
          setUser(meData.user);
          setWebsite(meData.website || null);
          setMatches(matchData.items || []);
          setError('');
          setLoading(false);
        }
      } catch {
        if (active) {
          setError('Unable to load your Zenyth dashboard right now.');
          setLoading(false);
        }
      }
    }

    load();
    const timer = setInterval(load, 20000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  if (loading) {
    return (
      <main className="shell">
        <p className="muted">Loading your Zenyth profile…</p>
      </main>
    );
  }

  if (error || !user) {
    return (
      <main className="shell hero">
        <div className="hero-inner">
          <div className="error-box">{error || 'Authentication required.'}</div>
          <a href="/api/auth/discord" className="btn">
            Login with Discord
          </a>
        </div>
      </main>
    );
  }

  return (
    <main className="shell">
      <DashboardNav isOwner={Boolean(user.isOwner)} />
      {website?.announcementBanner ? (
        <div className="notice-box" style={{ marginBottom: 16 }}>
          {website.announcementBanner}
        </div>
      ) : null}

      <section className="card profile-header">
        <div className="profile-identity">
          <img className="avatar" src={user.avatarUrl} alt={user.username} />
          <div>
            <div className="muted" style={{ fontSize: 12, letterSpacing: '0.1em' }}>
              VERIFIED CLAN MEMBER · @{user.username}
            </div>
            <h2 style={{ margin: '4px 0 8px' }}>{user.globalName || user.username}</h2>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <span className="pill">{user.competitiveRank?.name || user.clanRankName || 'Unranked'}</span>
              {(user.clanRoles || []).map((cr) => (
                <span key={cr.key || cr.id} className="pill">
                  {cr.name}
                </span>
              ))}
              {user.activeCosmetics?.title ? (
                <span className="pill">Title: {user.activeCosmetics.title}</span>
              ) : null}
              {user.activeCosmetics?.badge ? (
                <span className="pill">Badge: {user.activeCosmetics.badge}</span>
              ) : null}
              {user.activeCosmetics?.frame ? (
                <span className="pill">Frame: {user.activeCosmetics.frame}</span>
              ) : null}
            </div>
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="muted" style={{ fontSize: 12 }}>LEADERBOARD POSITION</div>
          <div style={{ fontSize: 24, fontWeight: 800 }}>
            {user.leaderboardPosition ? `#${user.leaderboardPosition}` : 'Unranked'}
          </div>
          <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
            Joined Server: {formatShortDate(user.joinedAt)}
          </div>
          <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
            Roles Synced: {formatDateTime(user.roleSyncedAt)}
          </div>
        </div>
      </section>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="muted" style={{ fontSize: 12, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
          Synchronized Discord Roles (Display Only)
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
          {(user.roles || []).length === 0 ? (
            <span className="muted" style={{ fontSize: 13 }}>No Discord roles synced yet.</span>
          ) : (
            user.roles.map((role) => (
              <span
                key={role.id}
                className="pill"
                style={{ fontSize: 11, textTransform: 'none', letterSpacing: 0 }}
              >
                {role.name}
              </span>
            ))
          )}
        </div>
      </section>

      <section className="grid" style={{ marginTop: 16 }}>
        <StatCard label="Competitive Rank" value={user.clanRankName || 'Unranked'} />
        <StatCard label="ELO Rating" value={user.elo ?? 1000} />
        <StatCard label="Total XP" value={user.xp ?? 0} />
        <StatCard label="Clan Points" value={user.points ?? 0} />
        <StatCard
          label="Zenyth Tokens (ZT)"
          value={`${user.tokens ?? 0} ZT`}
          subtext={`Streak: ${user.streak ?? 0}d (Best ${user.longestStreak ?? 0}d)`}
        />
        <StatCard label="Season XP" value={`${user.seasonXp ?? 0} SXP`} subtext="Battle Pass Progression" />
        <StatCard
          label="Match Record"
          value={`${user.wins ?? 0}W / ${user.losses ?? 0}L / ${user.draws ?? 0}D`}
          subtext={`${user.matchesPlayed ?? 0} total matches`}
        />
        <StatCard label="Win Rate" value={`${user.winRate ?? 0}%`} />
      </section>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="controls-bar">
          <div>
            <strong>Daily Rewards, Missions & Shop</strong>
            <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
              Claim your Asia/Kolkata daily bonus, unlock cosmetics, and advance your Battle Pass.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Link href="/rewards" className="btn btn-sm">Open Rewards</Link>
            <Link href="/shop" className="btn btn-secondary btn-sm">Token Shop</Link>
            <Link href="/battlepass" className="btn btn-secondary btn-sm">Battle Pass</Link>
          </div>
        </div>
      </section>

      <section className="card" style={{ marginTop: 16 }}>
        <div className="controls-bar">
          <h3 style={{ margin: 0 }}>Recent Match History</h3>
          <Link href="/matches" className="btn btn-secondary btn-sm">
            View Full History
          </Link>
        </div>
        <MatchList matches={matches} viewerId={user.discordId} />
      </section>
    </main>
  );
}
