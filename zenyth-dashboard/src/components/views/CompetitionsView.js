'use client';

import { useEffect, useState } from 'react';
import MatchList from '../MatchList';
import { formatDateTime } from '../../lib/formatters';

export default function CompetitionsView() {
  const [matchData, setMatchData] = useState({ items: [], page: 1, totalPages: 1, total: 0 });
  const [events, setEvents] = useState([]);
  const [viewerId, setViewerId] = useState(null);
  const [scope, setScope] = useState('all');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      try {
        const [meRes, matchRes, eventsRes] = await Promise.all([
          fetch('/api/me', { cache: 'no-store' }),
          fetch(`/api/matches?scope=${scope}&page=${page}&pageSize=20`, { cache: 'no-store' }),
          fetch('/api/events', { cache: 'no-store' })
        ]);

        if (meRes.status === 401 || matchRes.status === 401) {
          if (active) {
            setError('Please sign in with Discord to view clan competitions and match results.');
            setLoading(false);
          }
          return;
        }
        if (!matchRes.ok) throw new Error('Failed loading competitions');

        const meJson = meRes.ok ? await meRes.json() : null;
        const mJson = await matchRes.json();
        const eJson = eventsRes.ok ? await eventsRes.json() : { events: [] };

        if (active) {
          setViewerId(meJson?.user?.discordId ?? null);
          setMatchData(mJson);
          setEvents(eJson.events || []);
          setError('');
          setLoading(false);
        }
      } catch {
        if (active) {
          setError('Unable to load competition records right now.');
          setLoading(false);
        }
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [scope, page]);

  return (
    <main className="shell">
      <div className="controls-bar">
        <div>
          <h1 style={{ margin: 0, fontSize: 30, letterSpacing: '-0.02em' }}>Competitions &amp; Matches</h1>
          <p className="muted" style={{ margin: '6px 0 0', fontSize: 14 }}>
            Live Zenyth clan tournaments, scrim events, and verified 1v1 ELO match logs.
          </p>
        </div>
        <select
          className="select"
          value={scope}
          onChange={(e) => {
            setScope(e.target.value);
            setPage(1);
          }}
          aria-label="Match filter"
        >
          <option value="all">All Clan Matches</option>
          <option value="mine">My Matches Only</option>
        </select>
      </div>

      {error ? (
        <div className="error-box" style={{ marginBottom: 16 }}>
          {error}{' '}
          <a href="/api/auth/discord" style={{ textDecoration: 'underline', marginLeft: 6 }}>
            Login with Discord
          </a>
        </div>
      ) : null}

      <section className="card stagger-card" style={{ marginBottom: 18 }}>
        <h2 style={{ margin: '0 0 14px', fontSize: 19 }}>Tournaments &amp; Clan Events</h2>
        {loading ? (
          <p className="muted">Loading events…</p>
        ) : events.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>No clan events have been scheduled in Discord yet.</p>
        ) : (
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
            {events.map((ev) => (
              <article key={ev.id} className="card card-interactive" style={{ background: 'var(--surface-elevated)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span className={`pill ${ev.status === 'live' ? 'pill-silver' : ''}`}>
                    {String(ev.status).toUpperCase()}
                  </span>
                  <span className="muted" style={{ fontSize: 12 }}>+{ev.xpReward} XP</span>
                </div>
                <h3 style={{ margin: '10px 0 6px', fontSize: 17 }}>{ev.title}</h3>
                <p className="muted" style={{ margin: '0 0 12px', fontSize: 13 }}>
                  {ev.description || 'Official Zenyth competition event.'}
                </p>
                <div className="muted" style={{ fontSize: 12 }}>
                  Participants: <strong>{ev.status === 'completed' ? ev.attendeesCount : ev.registrationsCount}</strong>
                  {ev.maxParticipants ? ` / ${ev.maxParticipants}` : ''} · {formatDateTime(ev.startsAt)}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="card stagger-card" style={{ animationDelay: '70ms' }}>
        <div className="controls-bar">
          <h2 style={{ margin: 0, fontSize: 19 }}>Recorded 1v1 Matches ({matchData.total})</h2>
        </div>
        {loading ? (
          <p className="muted">Loading match brackets &amp; history…</p>
        ) : (
          <MatchList matches={matchData.items} viewerId={scope === 'mine' ? viewerId : null} />
        )}

        <div className="pagination">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </button>
          <span className="muted" style={{ fontSize: 13 }}>
            Page {matchData.page} of {matchData.totalPages}
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={page >= matchData.totalPages || loading}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </button>
        </div>
      </section>
    </main>
  );
}
