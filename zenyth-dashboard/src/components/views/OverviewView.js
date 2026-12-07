'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import StatCard from '../StatCard';
import MatchList from '../MatchList';
import AnimatedNumber from '../AnimatedNumber';
import { formatDateTime, formatShortDate } from '../../lib/formatters';

export default function OverviewView({ requireAuth = false }) {
  const [user, setUser] = useState(null);
  const [website, setWebsite] = useState(null);
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [unauthenticated, setUnauthenticated] = useState(false);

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
            setUnauthenticated(true);
            setLoading(false);
          }
          return;
        }
        if (!meRes.ok) throw new Error('Failed');

        const meData = await meRes.json();
        const matchData = matchRes.ok ? await matchRes.json() : { items: [] };

        if (active) {
          setUser(meData.user);
          setWebsite(meData.website || null);
          setMatches(matchData.items || []);
          setUnauthenticated(false);
          setLoading(false);
        }
      } catch {
        if (active) {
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
      <main className="shell hero">
        <div className="hero-inner">
          <img src="/assets/zenyth-logo.png" alt="Zenyth" className="hero-emblem" />
          <p className="muted">Synchronizing live Discord &amp; Firestore clan telemetry…</p>
        </div>
      </main>
    );
  }

  if (unauthenticated || !user) {
    return (
      <main className="shell hero">
        <div className="hero-inner">
          <img src="/assets/zenyth-logo.png" alt="Zenyth Metallic Trident Emblem" className="hero-emblem" />
          <span className="pill pill-silver">{website?.tagline || 'CLAN COMPETITIVE PLATFORM'}</span>
          <h1>{website?.brandTitle || 'ZENYTH'}</h1>
          <p>
            {requireAuth
              ? 'Your Discord session expired or is missing. Sign in with Discord to load your live clan profile.'
              : (website?.heroDescription || 'Verified clan identity, dual-threshold competitive rankings, live match telemetry, Battle Pass progression, and Discord-authenticated member access.')}
          </p>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center', marginTop: 6 }}>
            <a href="/api/auth/discord" className="btn">
              Login with Discord
            </a>
            <Link href="/login" className="btn btn-secondary">
              Member Portal
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="shell">
      {website?.announcementBanner ? (
        <div className="notice-box" style={{ marginBottom: 16 }}>
          {website.announcementBanner}
        </div>
      ) : null}

      <section className="card hero-card profile-header stagger-card">
        <img
          src="/assets/zenyth-logo.png"
          alt=""
          aria-hidden="true"
          className="hero-watermark"
        />
        <div className="profile-identity" style={{ position: 'relative', zIndex: 1 }}>
          <img className="avatar" src={user.avatarUrl} alt={user.username} />
          <div>
            <div className="muted" style={{ fontSize: 11.5, letterSpacing: '0.12em', textTransform: 'uppercase' }}>
              Verified Zenyth Member · @{user.username}
            </div>
            <h1 style={{ margin: '6px 0 10px', fontSize: 28, letterSpacing: '-0.02em' }}>
              {user.globalName || user.username}
            </h1>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
              <span className="pill pill-silver">
                {user.competitiveRank?.name || user.clanRankName || 'Unranked'}
              </span>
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

        <div style={{ textAlign: 'right', position: 'relative', zIndex: 1 }}>
          <div className="muted" style={{ fontSize: 11, letterSpacing: '0.1em', textTransform: 'uppercase' }}>
            Leaderboard Rank
          </div>
          <div style={{ fontSize: 32, fontWeight: 800, marginTop: 2 }}>
            {user.leaderboardPosition ? <>#<AnimatedNumber value={user.leaderboardPosition} /></> : 'Unranked'}
          </div>
          <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
            Joined {formatShortDate(user.joinedAt)}
          </div>
          <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
            Synced {formatDateTime(user.roleSyncedAt)}
          </div>
        </div>
      </section>

      <section className="card stagger-card" style={{ marginTop: 14, animationDelay: '40ms' }}>
        <div className="muted" style={{ fontSize: 11.5, letterSpacing: '0.09em', textTransform: 'uppercase' }}>
          Synchronized Discord Roles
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

      <section className="grid" style={{ marginTop: 14 }}>
        <StatCard label="Competitive Rank" value={user.clanRankName || 'Unranked'} delayMs={60} />
        <StatCard label="ELO Rating" numericValue={user.elo ?? 1000} delayMs={90} />
        <StatCard label="Total XP" numericValue={user.xp ?? 0} delayMs={120} />
        <StatCard
          label="Zenyth Tokens (ZT)"
          numericValue={user.tokens ?? 0}
          suffix=" ZT"
          subtext={`Streak: ${user.streak ?? 0}d (Best ${user.longestStreak ?? 0}d)`}
          delayMs={150}
        />
        <StatCard
          label="Season XP"
          numericValue={user.seasonXp ?? 0}
          suffix=" SXP"
          subtext="Battle Pass progression"
          delayMs={180}
        />
        <StatCard
          label="Match Record"
          value={`${user.wins ?? 0}W / ${user.losses ?? 0}L / ${user.draws ?? 0}D`}
          subtext={`${user.winRate ?? 0}% win rate · ${user.matchesPlayed ?? 0} matches`}
          delayMs={210}
        />
      </section>

      <section className="card stagger-card" style={{ marginTop: 14, animationDelay: '220ms' }}>
        <div className="controls-bar" style={{ marginBottom: 0 }}>
          <div>
            <strong>Clan Hub Shortcuts</strong>
            <div className="muted" style={{ fontSize: 13, marginTop: 3 }}>
              Advance your Season 1 Battle Pass, spend tokens in the shop, or claim your daily login streak.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Link href="/battle-pass" className="btn btn-sm">Battle Pass</Link>
            <Link href="/shop" className="btn btn-secondary btn-sm">Shop</Link>
            <Link href="/rewards" className="btn btn-secondary btn-sm">Daily &amp; Missions</Link>
            <Link href="/rankings" className="btn btn-secondary btn-sm">Rankings</Link>
          </div>
        </div>
      </section>

      <section className="card stagger-card" style={{ marginTop: 14, animationDelay: '260ms' }}>
        <div className="controls-bar">
          <h2 style={{ margin: 0, fontSize: 19 }}>Recent Match History</h2>
          <Link href="/competitions" className="btn btn-secondary btn-sm">
            Competitions &amp; Matches
          </Link>
        </div>
        <MatchList matches={matches} viewerId={user.discordId} />
      </section>
    </main>
  );
}
