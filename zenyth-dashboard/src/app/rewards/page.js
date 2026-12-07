'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import StatCard from '../../components/StatCard';
import { useZenythSession } from '../../components/ZenythSessionContext';
import { formatDateTime } from '../../lib/formatters';

function formatCountdown(targetMs) {
  const diff = Math.max(0, (Number(targetMs) || 0) - Date.now());
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  return `${h}h ${m}m`;
}

export default function RewardsPage() {
  const { refreshSession } = useZenythSession();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  async function loadAll() {
    try {
      const ovRes = await fetch('/api/rewards/overview', { cache: 'no-store' });
      if (ovRes.status === 401) {
        setFeedback({ type: 'error', text: 'Please sign in with Discord to access Zenyth Rewards.' });
        setLoading(false);
        return;
      }
      if (!ovRes.ok) throw new Error('Failed to load rewards');
      const ovJson = await ovRes.json();
      setData(ovJson);
      setLoading(false);
    } catch {
      setFeedback({ type: 'error', text: 'Unable to load your rewards data right now.' });
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleClaimDaily() {
    setBusy('daily');
    setFeedback({ type: '', text: '' });
    try {
      const res = await fetch('/api/rewards/daily', { method: 'POST' });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.message || json.error || 'Daily claim failed.' });
      } else {
        setFeedback({
          type: 'ok',
          text: `Claimed ${json.cycleLabel}: +${json.xpEarned} XP, +${json.tokensEarned} ZT (Streak: ${json.streak} days).`
        });
        await Promise.all([loadAll(), refreshSession()]);
      }
    } catch {
      setFeedback({ type: 'error', text: 'Network error claiming daily reward.' });
    } finally {
      setBusy('');
    }
  }

  async function handleClaimMission(missionId) {
    setBusy(`mission:${missionId}`);
    setFeedback({ type: '', text: '' });
    try {
      const res = await fetch('/api/rewards/missions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ missionId })
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: json.message || json.error || 'Mission claim failed.' });
      } else {
        setFeedback({
          type: 'ok',
          text: `Claimed "${json.title}": +${json.tokensEarned} ZT, +${json.xpEarned} XP, +${json.seasonXpEarned} Season XP.`
        });
        await Promise.all([loadAll(), refreshSession()]);
      }
    } catch {
      setFeedback({ type: 'error', text: 'Failed to claim mission.' });
    } finally {
      setBusy('');
    }
  }

  if (loading) {
    return <main className="shell"><p className="muted">Loading Zenyth Rewards…</p></main>;
  }

  if (!data) {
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

  const { wallet, daily, missions, achievements, transactions, tokenLeaderboard } = data;

  return (
    <main className="shell">
      <div className="controls-bar">
        <div>
          <span className="pill pill-silver">Member Economy</span>
          <h1 style={{ margin: '10px 0 4px', fontSize: 30, letterSpacing: '-0.02em' }}>Daily Rewards &amp; Missions</h1>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            XP advances competitive rank thresholds. Zenyth Tokens (ZT) unlock cosmetics in the Shop. Season XP fuels the Battle Pass.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Link href="/shop" className="btn btn-secondary btn-sm">Open Shop</Link>
          <Link href="/battle-pass" className="btn btn-secondary btn-sm">Battle Pass</Link>
        </div>
      </div>

      {feedback.text ? (
        <div
          className={feedback.type === 'error' ? 'error-box' : 'notice-box'}
          style={{ marginBottom: 16 }}
        >
          {feedback.text}
        </div>
      ) : null}

      <section className="grid">
        <StatCard label="Zenyth Tokens (ZT)" numericValue={wallet.tokens} suffix=" ZT" subtext={`Lifetime earned: ${wallet.lifetimeTokensEarned} ZT`} delayMs={30} />
        <StatCard label="Permanent XP" numericValue={wallet.xp} suffix=" XP" subtext="Non-spendable rank & level XP" delayMs={60} />
        <StatCard label="Season XP" numericValue={wallet.seasonXp} suffix=" SXP" subtext="Battle Pass progression only" delayMs={90} />
        <StatCard
          label="Daily Streak"
          value={`${daily.currentStreak} day(s)`}
          subtext={`Longest: ${daily.longestStreak}d · Freezes: ${daily.streakFreezes}`}
          delayMs={120}
        />
      </section>

      <section className="card" style={{ marginTop: 18 }}>
        <div className="controls-bar">
          <div>
            <h2 style={{ margin: 0, fontSize: 20 }}>Daily Login Check-In</h2>
            <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
              Calendar Day ({daily.timezone}): <strong>{daily.todayKey}</strong> · Next reset in <strong>{formatCountdown(daily.nextResetAtMs)}</strong>
            </div>
          </div>
          <button
            type="button"
            className="btn"
            disabled={daily.alreadyClaimedToday || busy === 'daily'}
            onClick={handleClaimDaily}
          >
            {daily.alreadyClaimedToday
              ? 'Claimed Today'
              : busy === 'daily'
                ? 'Claiming…'
                : `Claim Day ${daily.nextCycleDay} (+${daily.nextReward.tokens} ZT, +${daily.nextReward.xp} XP)`}
          </button>
        </div>

        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10 }}>
          {daily.cycleSchedule.map((dayItem) => {
            const isNext = !daily.alreadyClaimedToday && dayItem.day === daily.nextCycleDay;
            const isCurrentDone = daily.alreadyClaimedToday && dayItem.day === daily.nextCycleDay;
            return (
              <div
                key={dayItem.day}
                style={{
                  padding: 12,
                  borderRadius: 10,
                  border: isNext || isCurrentDone ? '1px solid #f5f5f5' : '1px solid var(--border)',
                  background: 'var(--surface-elevated)'
                }}
              >
                <div className="muted" style={{ fontSize: 11, textTransform: 'uppercase' }}>Day {dayItem.day}</div>
                <div style={{ fontWeight: 700, marginTop: 4 }}>{dayItem.tokens} ZT</div>
                <div className="muted" style={{ fontSize: 12 }}>+{dayItem.xp} XP</div>
                {dayItem.weeklyBonus ? <span className="pill" style={{ marginTop: 6 }}>Weekly Apex</span> : null}
              </div>
            );
          })}
        </div>

        <div style={{ marginTop: 18 }}>
          <h3 style={{ margin: '0 0 10px', fontSize: 15 }}>Streak Milestones</h3>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
            {daily.milestones.map((m) => (
              <div
                key={m.id}
                style={{
                  padding: 12,
                  borderRadius: 8,
                  border: m.unlocked ? '1px solid #a3e635' : '1px solid var(--border)',
                  background: 'var(--bg)'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                  <strong>{m.days} Days</strong>
                  <span className="muted">{m.unlocked ? 'Unlocked' : `${m.progress}/${m.days}`}</span>
                </div>
                <div style={{ marginTop: 4, fontSize: 13 }}>+{m.tokens} ZT · {m.recognition}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="card" style={{ marginTop: 18 }}>
        <h2 style={{ margin: '0 0 14px', fontSize: 20 }}>Active Missions (Daily / Weekly / Seasonal)</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Mission</th>
                <th>Cadence</th>
                <th>Progress</th>
                <th>Reward</th>
                <th>Expires</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {missions.map((m) => (
                <tr key={m.id}>
                  <td>
                    <strong>{m.title}</strong>
                    <div className="muted" style={{ fontSize: 12 }}>{m.description}</div>
                  </td>
                  <td><span className="pill">{m.type}</span></td>
                  <td>{m.progress} / {m.target}</td>
                  <td>
                    {m.seasonXpReward > 0
                      ? `+${m.seasonXpReward} Season XP`
                      : `+${m.tokenReward} ZT${m.xpReward ? ` · +${m.xpReward} XP` : ''}`}
                  </td>
                  <td className="muted">{formatCountdown(m.expiresAtMs)}</td>
                  <td>
                    {m.claimed ? (
                      <span className="pill">Claimed</span>
                    ) : m.completed ? (
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={busy === `mission:${m.id}`}
                        onClick={() => handleClaimMission(m.id)}
                      >
                        {busy === `mission:${m.id}` ? 'Claiming…' : 'Claim'}
                      </button>
                    ) : (
                      <span className="muted" style={{ fontSize: 12 }}>{m.remaining} remaining</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="grid" style={{ marginTop: 18, gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
        <div className="card">
          <h2 style={{ margin: '0 0 12px', fontSize: 18 }}>Achievements</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {achievements.map((a) => (
              <div
                key={a.id}
                style={{
                  padding: 12,
                  borderRadius: 8,
                  border: a.unlocked ? '1px solid #a3e635' : '1px solid var(--border)',
                  background: 'var(--surface-elevated)'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <strong>{a.name}</strong>
                  <span className="pill">{a.unlocked ? 'Unlocked' : `+${a.tokenReward} ZT`}</span>
                </div>
                <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>{a.description}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <h2 style={{ margin: '0 0 12px', fontSize: 18 }}>Token Leaderboard (Top 10)</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Member</th>
                  <th>Tokens</th>
                  <th>Streak</th>
                </tr>
              </thead>
              <tbody>
                {tokenLeaderboard.length === 0 ? (
                  <tr><td colSpan={4} className="muted">No token earners ranked yet.</td></tr>
                ) : (
                  tokenLeaderboard.map((row) => (
                    <tr key={row.discordId}>
                      <td>#{row.rank}</td>
                      <td>{row.username}</td>
                      <td><strong>{row.tokens} ZT</strong></td>
                      <td className="muted">{row.streak}d</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="card" style={{ marginTop: 18 }}>
        <h2 style={{ margin: '0 0 12px', fontSize: 18 }}>Immutable Rewards Ledger History</h2>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Type</th>
                <th>Currency</th>
                <th>Amount</th>
                <th>Balance After</th>
                <th>Description</th>
              </tr>
            </thead>
            <tbody>
              {transactions.length === 0 ? (
                <tr><td colSpan={6} className="muted">No transactions recorded yet.</td></tr>
              ) : (
                transactions.map((t) => (
                  <tr key={t.id}>
                    <td className="muted">{formatDateTime(t.createdAt)}</td>
                    <td><span className="pill">{t.type}</span></td>
                    <td>{t.currency}</td>
                    <td><strong>{t.type === 'debit' ? `-${t.amount}` : `+${t.amount}`}</strong></td>
                    <td>{t.balanceAfter}</td>
                    <td className="muted">{t.note || t.source}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
