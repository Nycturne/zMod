'use client';

import { useEffect, useState } from 'react';
import DashboardNav from '../../components/DashboardNav';

export default function LeaderboardPage() {
  const [data, setData] = useState({ items: [], page: 1, totalPages: 1, total: 0 });
  const [isOwner, setIsOwner] = useState(false);
  const [by, setBy] = useState('elo');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      try {
        const [meRes, res] = await Promise.all([
          fetch('/api/me', { cache: 'no-store' }),
          fetch(`/api/leaderboard?by=${by}&page=${page}&pageSize=20`, { cache: 'no-store' })
        ]);
        if (res.status === 401) {
          if (active) {
            setError('Please sign in with Discord to view the clan leaderboard.');
            setLoading(false);
          }
          return;
        }
        if (!res.ok) throw new Error('Failed to load leaderboard');
        const [meData, payload] = await Promise.all([
          meRes.ok ? meRes.json() : Promise.resolve(null),
          res.json()
        ]);
        if (active) {
          setIsOwner(Boolean(meData?.user?.isOwner));
          setData(payload);
          setError('');
          setLoading(false);
        }
      } catch {
        if (active) {
          setError('Unable to load leaderboard data.');
          setLoading(false);
        }
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [by, page]);

  return (
    <main className="shell">
      <DashboardNav isOwner={isOwner} />

      <div className="controls-bar">
        <div>
          <h1 style={{ margin: 0 }}>Leaderboard</h1>
          <p className="muted" style={{ margin: '6px 0 0' }}>
            Live competitive rankings across {data.total} active Zenyth members
          </p>
        </div>

        <select
          className="select"
          value={by}
          onChange={(e) => {
            setBy(e.target.value);
            setPage(1);
          }}
          aria-label="Sort leaderboard by"
        >
          <option value="elo">Sort by ELO</option>
          <option value="xp">Sort by XP</option>
          <option value="points">Sort by Points</option>
          <option value="wins">Sort by Wins</option>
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
          <p className="muted">Loading rankings…</p>
        ) : data.items.length === 0 ? (
          <p className="muted">No synced clan members found.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Member</th>
                  <th>Rank</th>
                  <th>ELO</th>
                  <th>XP</th>
                  <th>Points</th>
                  <th>W / L / D</th>
                  <th>Win Rate</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((u) => (
                  <tr key={u.discordId}>
                    <td>{u.position}</td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <img className="avatar avatar-sm" src={u.avatarUrl} alt={u.username} />
                        <div>
                          <div style={{ fontWeight: 600 }}>{u.globalName || u.username}</div>
                          <div className="muted" style={{ fontSize: 12 }}>@{u.username}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                        <span className="pill">{u.competitiveRank?.name || u.clanRankName || 'Unranked'}</span>
                        {(u.clanRoles || []).slice(0, 2).map((cr) => (
                          <span key={cr.key || cr.id} className="pill" style={{ fontSize: 10 }}>
                            {cr.name}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td>{u.elo}</td>
                    <td>{u.xp}</td>
                    <td>{u.points}</td>
                    <td>{u.wins} / {u.losses} / {u.draws}</td>
                    <td>{u.winRate}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
