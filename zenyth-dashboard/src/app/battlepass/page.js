'use client';

import { useEffect, useState } from 'react';
import DashboardNav from '../../components/DashboardNav';
import StatCard from '../../components/StatCard';
import { formatShortDate } from '../../lib/formatters';

export default function BattlePassPage() {
  const [bp, setBp] = useState(null);
  const [me, setMe] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState('');
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  async function loadPass() {
    try {
      const [meRes, bpRes] = await Promise.all([
        fetch('/api/me', { cache: 'no-store' }),
        fetch('/api/rewards/battlepass', { cache: 'no-store' })
      ]);
      if (meRes.status === 401 || bpRes.status === 401) {
        setFeedback({ type: 'error', text: 'Please sign in with Discord to view the Battle Pass.' });
        setLoading(false);
        return;
      }
      if (!bpRes.ok) throw new Error('Failed');
      const meJson = meRes.ok ? await meRes.json() : null;
      const bpJson = await bpRes.json();
      setMe(meJson?.user || null);
      setBp(bpJson);
      setLoading(false);
    } catch {
      setFeedback({ type: 'error', text: 'Unable to load Battle Pass.' });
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
        await loadPass();
      }
    } catch {
      setFeedback({ type: 'error', text: 'Failed to claim Battle Pass tier.' });
    } finally {
      setBusyKey('');
    }
  }

  if (loading) return <main className="shell"><p className="muted">Loading Battle Pass…</p></main>;
  if (!bp) {
    return (
      <main className="shell hero">
        <div className="hero-inner">
          <div className="error-box">{feedback.text || 'Authentication required.'}</div>
          <a href="/api/auth/discord" className="btn">Login with Discord</a>
        </div>
      </main>
    );
  }

  const pct = Math.min(100, Math.round((bp.currentLevelProgressXp / Math.max(1, bp.xpPerLevel)) * 100));

  return (
    <main className="shell">
      <DashboardNav isOwner={Boolean(me?.isOwner)} />

      <div className="controls-bar">
        <div>
          <h1 style={{ margin: 0, fontSize: 28 }}>{bp.season.name}</h1>
          <p className="muted" style={{ margin: '4px 0 0', fontSize: 14 }}>
            {bp.season.description} Ends: {formatShortDate(bp.season.endsAt)}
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
        <StatCard label="Battle Pass Level" value={`${bp.level} / ${bp.maxLevel}`} />
        <StatCard label="Season XP" value={`${bp.seasonXp} SXP`} subtext={`${bp.currentLevelProgressXp}/${bp.xpPerLevel} XP to next tier`} />
        <StatCard label="Premium Access" value={bp.hasPremium ? 'Unlocked' : 'Locked'} subtext={bp.compliance?.checkoutAllowed ? 'Available' : 'Checkout pending compliance'} />
      </section>

      <section className="card" style={{ marginTop: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, fontSize: 13 }}>
          <strong>Next Level Progress</strong>
          <span className="muted">{pct}% ({bp.currentLevelProgressXp} / {bp.xpPerLevel} SXP)</span>
        </div>
        <div style={{ height: 10, borderRadius: 999, background: 'var(--bg)', border: '1px solid var(--border)', overflow: 'hidden' }}>
          <div style={{ width: `${pct}%`, height: '100%', background: '#f5f5f5' }} />
        </div>
      </section>

      <section className="card" style={{ marginTop: 18 }}>
        <h2 style={{ margin: '0 0 14px', fontSize: 20 }}>30-Tier Seasonal Track (Free vs Premium)</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Tier</th>
                <th>Req. Season XP</th>
                <th>Free Track Reward</th>
                <th>Free Status</th>
                <th>Premium Track Reward (Cosmetic)</th>
                <th>Premium Status</th>
              </tr>
            </thead>
            <tbody>
              {bp.tiers.map((tier) => (
                <tr key={tier.level} style={{ opacity: tier.unlocked ? 1 : 0.65 }}>
                  <td><strong>Level {tier.level}</strong></td>
                  <td className="muted">{tier.requiredSeasonXp} SXP</td>
                  <td>{tier.freeReward?.label || '—'}</td>
                  <td>
                    {tier.freeClaimed ? (
                      <span className="pill">Claimed</span>
                    ) : tier.canClaimFree ? (
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={busyKey === `free:${tier.level}`}
                        onClick={() => handleClaim(tier.level, 'free')}
                      >
                        {busyKey === `free:${tier.level}` ? 'Claiming…' : 'Claim Free'}
                      </button>
                    ) : (
                      <span className="muted" style={{ fontSize: 12 }}>Locked</span>
                    )}
                  </td>
                  <td>{tier.premiumReward?.label || '—'}</td>
                  <td>
                    {tier.premiumClaimed ? (
                      <span className="pill">Claimed</span>
                    ) : tier.canClaimPremium ? (
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={busyKey === `premium:${tier.level}`}
                        onClick={() => handleClaim(tier.level, 'premium')}
                      >
                        {busyKey === `premium:${tier.level}` ? 'Claiming…' : 'Claim Premium'}
                      </button>
                    ) : (
                      <span className="muted" style={{ fontSize: 12 }}>{bp.hasPremium ? 'Locked' : 'Requires Premium'}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card" style={{ marginTop: 18 }}>
        <h2 style={{ margin: '0 0 10px', fontSize: 18 }}>Past Season Records</h2>
        {bp.seasonHistory.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>Season 1 is the inaugural active season; archived seasons will appear here.</p>
        ) : (
          <ul>
            {bp.seasonHistory.map((s) => (
              <li key={s.seasonId}>{s.name} ({formatShortDate(s.startsAt)} — {formatShortDate(s.endsAt)})</li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
