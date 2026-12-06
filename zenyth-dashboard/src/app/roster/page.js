'use client';

import { useEffect, useState } from 'react';
import DashboardNav from '../../components/DashboardNav';

export default function RosterPage() {
  const [data, setData] = useState({ items: [], page: 1, totalPages: 1, total: 0 });
  const [isOwner, setIsOwner] = useState(false);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('active');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          page: String(page),
          pageSize: '24',
          status,
          search
        });
        const [meRes, res] = await Promise.all([
          fetch('/api/me', { cache: 'no-store' }),
          fetch(`/api/roster?${params.toString()}`, { cache: 'no-store' })
        ]);
        if (res.status === 401) {
          if (active) {
            setError('Please sign in with Discord to view the clan roster.');
            setLoading(false);
          }
          return;
        }
        if (!res.ok) throw new Error('Failed to load roster');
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
          setError('Unable to load clan roster.');
          setLoading(false);
        }
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [page, search, status]);

  return (
    <main className="shell">
      <DashboardNav isOwner={isOwner} />

      <div className="controls-bar">
        <div>
          <h1 style={{ margin: 0 }}>Clan Roster</h1>
          <p className="muted" style={{ margin: '6px 0 0' }}>
            {data.total} member(s) matching current filter
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <input
            type="search"
            className="input"
            placeholder="Search username or rank…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <select
            className="select"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by membership status"
          >
            <option value="active">Active Members</option>
            <option value="former">Former Members</option>
            <option value="all">All Recorded</option>
          </select>
        </div>
      </div>

      {error ? (
        <div className="error-box" style={{ marginBottom: 16 }}>
          {error}{' '}
          <a href="/api/auth/discord" style={{ textDecoration: 'underline' }}>
            Login with Discord
          </a>
        </div>
      ) : null}

      {loading ? (
        <p className="muted">Loading clan roster…</p>
      ) : data.items.length === 0 ? (
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>No members match your filter.</p>
        </div>
      ) : (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
          {data.items.map((u) => (
            <article className="card" key={u.discordId}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <img className="avatar avatar-sm" src={u.avatarUrl} alt={u.username} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {u.globalName || u.username}
                  </div>
                  <div className="muted" style={{ fontSize: 12 }}>@{u.username}</div>
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
                <span className="pill">{u.competitiveRank?.name || u.clanRankName || 'Unranked'}</span>
                <span className="pill">{u.isMember ? 'Active' : 'Left Server'}</span>
                {(u.clanRoles || []).map((cr) => (
                  <span key={cr.key || cr.id} className="pill">
                    {cr.name}
                  </span>
                ))}
              </div>

              <div className="muted" style={{ fontSize: 13, marginTop: 12 }}>
                <strong style={{ color: '#f5f5f5' }}>{u.elo}</strong> ELO ·{' '}
                <strong style={{ color: '#f5f5f5' }}>{u.xp}</strong> XP
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 12 }}>
                {(u.roles || []).slice(0, 6).map((role) => (
                  <span
                    key={role.id}
                    className="pill"
                    style={{ fontSize: 10, padding: '3px 8px', textTransform: 'none', letterSpacing: 0 }}
                  >
                    {role.name}
                  </span>
                ))}
                {(u.roles || []).length > 6 ? (
                  <span className="muted" style={{ fontSize: 11 }}>
                    +{u.roles.length - 6} more
                  </span>
                ) : null}
              </div>
            </article>
          ))}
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
    </main>
  );
}
