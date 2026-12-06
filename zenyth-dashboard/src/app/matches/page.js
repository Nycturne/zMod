'use client';

import { useEffect, useState } from 'react';
import DashboardNav from '../../components/DashboardNav';
import MatchList from '../../components/MatchList';

export default function MatchesPage() {
  const [data, setData] = useState({ items: [], page: 1, totalPages: 1, total: 0 });
  const [viewerId, setViewerId] = useState(null);
  const [isOwner, setIsOwner] = useState(false);
  const [scope, setScope] = useState('mine');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      try {
        const [meRes, matchRes] = await Promise.all([
          fetch('/api/me', { cache: 'no-store' }),
          fetch(`/api/matches?scope=${scope}&page=${page}&pageSize=20`, { cache: 'no-store' })
        ]);

        if (meRes.status === 401 || matchRes.status === 401) {
          if (active) {
            setError('Please sign in with Discord to view match history.');
            setLoading(false);
          }
          return;
        }
        if (!matchRes.ok) throw new Error('Failed to load match history');

        const meData = meRes.ok ? await meRes.json() : null;
        const matchData = await matchRes.json();

        if (active) {
          setViewerId(meData?.user?.discordId ?? null);
          setIsOwner(Boolean(meData?.user?.isOwner));
          setData(matchData);
          setError('');
          setLoading(false);
        }
      } catch {
        if (active) {
          setError('Unable to load match history.');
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
      <DashboardNav isOwner={isOwner} />

      <div className="controls-bar">
        <div>
          <h1 style={{ margin: 0 }}>Match History</h1>
          <p className="muted" style={{ margin: '6px 0 0' }}>
            Competitive 1v1 records ({data.total} total)
          </p>
        </div>

        <select
          className="select"
          value={scope}
          onChange={(e) => {
            setScope(e.target.value);
            setPage(1);
          }}
          aria-label="Match history scope"
        >
          <option value="mine">My Matches</option>
          <option value="all">All Clan Matches</option>
        </select>
      </div>

      {error ? (
        <div className="error-box" style={{ marginBottom: 16 }}>
          {error}{' '}
          <a href="/api/auth/discord" style={{ textDecoration: 'underline' }}>
            Login with Discord
          </a>
        </div>
      ) : null}

      <div className="card">
        {loading ? (
          <p className="muted">Loading match records…</p>
        ) : (
          <MatchList matches={data.items} viewerId={scope === 'mine' ? viewerId : null} />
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
            Page {data.page} of {data.totalPages}
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={page >= data.totalPages || loading}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </button>
        </div>
      </div>
    </main>
  );
}
