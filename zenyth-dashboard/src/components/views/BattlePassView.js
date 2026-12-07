'use client';

import { useEffect, useRef, useState } from 'react';
import StatCard from '../StatCard';
import AnimatedNumber from '../AnimatedNumber';
import { useZenythSession } from '../ZenythSessionContext';
import { formatShortDate } from '../../lib/formatters';

export default function BattlePassView() {
  const { refreshSession } = useZenythSession();
  const [bp, setBp] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState('');
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const railRef = useRef(null);

  async function loadPass() {
    try {
      const res = await fetch('/api/rewards/battlepass', { cache: 'no-store' });
      if (res.status === 401) {
        setFeedback({ type: 'error', text: 'Please sign in with Discord to view the Zenyth Battle Pass.' });
        setLoading(false);
        return;
      }
      if (!res.ok) throw new Error('Failed loading Battle Pass');
      const json = await res.json();
      setBp(json);
      setLoading(false);
    } catch {
      setFeedback({ type: 'error', text: 'Unable to load Battle Pass progression.' });
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPass();
  }, []);

  async function handleClaim(level, track) {
    const key = `${track}:${level}`;
    setBusyKey(key);
    setFeedback({ type: '', text: '' });
    try {
      const res = await fetch('/api/rewards/battlepass', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ level, track, seasonId: bp.season.seasonId })
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.message || json.error || 'Claim failed.' });
      } else {
        setFeedback({
          type: 'ok',
          text: `Claimed Tier ${json.level} (${json.track}): ${json.reward?.label}`
        });
        await Promise.all([loadPass(), refreshSession()]);
      }
    } catch {
      setFeedback({ type: 'error', text: 'Failed to claim Battle Pass tier reward.' });
    } finally {
      setBusyKey('');
    }
  }

  function scrollRail(dir) {
    if (!railRef.current) return;
    railRef.current.scrollBy({ left: dir * 480, behavior: 'smooth' });
  }

  if (loading) {
    return <main className="shell"><p className="muted">Loading Battle Pass track…</p></main>;
  }

  if (!bp) {
    return (
      <main className="shell hero">
        <div className="hero-inner">
          <img src="/assets/zenyth-logo.png" alt="Zenyth" className="hero-emblem" />
          <div className="error-box">{feedback.text || 'Authentication required.'}</div>
          <a href="/api/auth/discord" className="btn">Login with Discord</a>
        </div>
      </main>
    );
  }

  const maxTotalXp = Math.max(1, (bp.maxLevel || 30) * (bp.xpPerLevel || 100));
  const tierPct = Math.min(100, Math.round((bp.currentLevelProgressXp / Math.max(1, bp.xpPerLevel)) * 100));
  const seasonPct = Math.min(100, Math.round((bp.seasonXp / maxTotalXp) * 100));
  const nextTargetLevel = Math.min(bp.maxLevel || 30, (bp.level || 0) + 1);

  return (
    <main className="shell">
      <div className="controls-bar">
        <div>
          <span className="pill pill-silver">Active Season</span>
          <h1 style={{ margin: '10px 0 4px', fontSize: 30, letterSpacing: '-0.02em' }}>{bp.season.name}</h1>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            {bp.season.description} · Season ends {formatShortDate(bp.season.endsAt)}
          </p>
        </div>
        <span className="pill">{bp.hasPremium ? 'Premium Track Active' : 'Free Track (Premium Compliance Gated)'}</span>
      </div>

      {feedback.text ? (
        <div className={feedback.type === 'error' ? 'error-box' : 'notice-box'} style={{ marginBottom: 16 }}>
          {feedback.text}
        </div>
      ) : null}

      <section className="grid">
        <StatCard
          label="Battle Pass Tier"
          value={<><AnimatedNumber value={bp.level} /> / {bp.maxLevel}</>}
          subtext={bp.level >= bp.maxLevel ? 'Maximum tier unlocked' : `Next unlock: Tier ${nextTargetLevel}`}
          delayMs={30}
        />
        <StatCard
          label="Season XP"
          numericValue={bp.seasonXp}
          suffix=" SXP"
          subtext={`${bp.currentLevelProgressXp} / ${bp.xpPerLevel} XP into next tier`}
          delayMs={60}
        />
        <StatCard
          label="Season Track Completion"
          numericValue={seasonPct}
          suffix="%"
          subtext={`${bp.seasonXp} / ${maxTotalXp} total Season XP`}
          delayMs={90}
        />
      </section>

      <section className="card hero-card stagger-card" style={{ marginTop: 16, animationDelay: '110ms' }}>
        <div className="controls-bar" style={{ marginBottom: 10 }}>
          <div>
            <strong style={{ fontSize: 16 }}>Current Tier XP Progress</strong>
            <div className="muted" style={{ fontSize: 13, marginTop: 3 }}>
              {bp.currentLevelProgressXp} / {bp.xpPerLevel} Season XP toward Tier {nextTargetLevel}
            </div>
          </div>
          <span className="pill pill-silver">{tierPct}%</span>
        </div>

        <div className="metallic-progress-track">
          <div className="metallic-progress-fill" style={{ width: `${tierPct}%` }} />
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 12, fontSize: 12 }} className="muted">
          <span>Overall Season Track: {bp.seasonXp.toLocaleString()} / {maxTotalXp.toLocaleString()} SXP</span>
          <span>{seasonPct}% completed</span>
        </div>
      </section>

      <section className="card stagger-card" style={{ marginTop: 16, animationDelay: '150ms' }}>
        <div className="controls-bar">
          <div>
            <h2 style={{ margin: 0, fontSize: 20 }}>Interactive 30-Tier Horizontal Track</h2>
            <div className="muted" style={{ fontSize: 13, marginTop: 3 }}>
              Scroll through tiers to monitor unlocked milestones, current progress marker, and claimable rewards.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => scrollRail(-1)}>
              ← Prev
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => scrollRail(1)}>
              Next →
            </button>
          </div>
        </div>

        <div className="bp-rail" ref={railRef}>
          {bp.tiers.map((tier) => {
            const isCurrentMarker = tier.level === nextTargetLevel && !tier.unlocked;
            const statusClass = isCurrentMarker
              ? 'current-marker'
              : tier.unlocked
                ? 'unlocked'
                : 'locked';

            return (
              <div key={tier.level} className={`bp-tier-card ${statusClass}`}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <strong style={{ fontSize: 15 }}>Tier {tier.level}</strong>
                    {isCurrentMarker ? (
                      <span className="pill pill-silver">Current</span>
                    ) : tier.unlocked ? (
                      <span className="pill">Unlocked</span>
                    ) : (
                      <span className="muted" style={{ fontSize: 11 }}>{tier.requiredSeasonXp} SXP</span>
                    )}
                  </div>

                  <div style={{ marginTop: 12, padding: 10, borderRadius: 10, background: '#111114', border: '1px solid var(--border)' }}>
                    <div className="muted" style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Free Track</div>
                    <div style={{ fontSize: 13, fontWeight: 600, marginTop: 4 }}>{tier.freeReward?.label || '—'}</div>
                    <div style={{ marginTop: 8 }}>
                      {tier.freeClaimed ? (
                        <span className="pill">Claimed</span>
                      ) : tier.canClaimFree ? (
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ width: '100%' }}
                          disabled={busyKey === `free:${tier.level}`}
                          onClick={() => handleClaim(tier.level, 'free')}
                        >
                          {busyKey === `free:${tier.level}` ? 'Claiming…' : 'Claim Free'}
                        </button>
                      ) : (
                        <span className="muted" style={{ fontSize: 11.5 }}>Locked</span>
                      )}
                    </div>
                  </div>

                  <div style={{ marginTop: 8, padding: 10, borderRadius: 10, background: '#0b0b0d', border: '1px solid var(--border)' }}>
                    <div className="muted" style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Premium Track</div>
                    <div style={{ fontSize: 13, fontWeight: 600, marginTop: 4 }}>{tier.premiumReward?.label || '—'}</div>
                    <div style={{ marginTop: 8 }}>
                      {tier.premiumClaimed ? (
                        <span className="pill">Claimed</span>
                      ) : tier.canClaimPremium ? (
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ width: '100%' }}
                          disabled={busyKey === `premium:${tier.level}`}
                          onClick={() => handleClaim(tier.level, 'premium')}
                        >
                          {busyKey === `premium:${tier.level}` ? 'Claiming…' : 'Claim Premium'}
                        </button>
                      ) : (
                        <span className="muted" style={{ fontSize: 11.5 }}>
                          {bp.hasPremium ? 'Locked' : 'Requires Premium'}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="card stagger-card" style={{ marginTop: 16, animationDelay: '180ms' }}>
        <h2 style={{ margin: '0 0 10px', fontSize: 18 }}>Past Season Records</h2>
        {bp.seasonHistory.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Season 1 is the inaugural active season; archived seasons will appear here once completed.
          </p>
        ) : (
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {bp.seasonHistory.map((s) => (
              <li key={s.seasonId}>
                {s.name} ({formatShortDate(s.startsAt)} — {formatShortDate(s.endsAt)})
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
