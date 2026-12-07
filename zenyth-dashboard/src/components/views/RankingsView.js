'use client';

import { useEffect, useMemo, useState } from 'react';
import { formatShortDate } from '../../lib/formatters';

const RANK_FILTERS = [
  'All Tiers',
  'SSS',
  'SS',
  'S',
  'A',
  'B',
  'C',
  'D',
  'Unranked'
];

function matchesTierFilter(rankName = 'Unranked', filter = 'All Tiers') {
  if (filter === 'All Tiers') return true;
  if (filter === 'Unranked') return rankName.toLowerCase().includes('unranked');
  // Match canonical Zenyth labels like "✦ S • Elite" accurately
  return rankName.includes(` ${filter} `) || rankName.startsWith(`${filter} `) || rankName === filter;
}

export default function RankingsView({ initialTab = 'leaderboard' }) {
  const [tab, setTab] = useState(initialTab);
  const [by, setBy] = useState('elo');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState('All Tiers');
  const [rosterStatus, setRosterStatus] = useState('active');
  const [lbData, setLbData] = useState({ items: [], page: 1, totalPages: 1, total: 0 });
  const [rosterData, setRosterData] = useState({ items: [], page: 1, totalPages: 1, total: 0 });
  const [selectedMember, setSelectedMember] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      try {
        if (tab === 'leaderboard') {
          const res = await fetch(`/api/leaderboard?by=${by}&page=${page}&pageSize=30`, { cache: 'no-store' });
          if (res.status === 401) {
            if (active) {
              setError('Please sign in with Discord to view Zenyth clan rankings.');
              setLoading(false);
            }
            return;
          }
          if (!res.ok) throw new Error('Failed');
          const json = await res.json();
          if (active) {
            setLbData(json);
            setError('');
            setLoading(false);
          }
        } else {
          const params = new URLSearchParams({
            page: String(page),
            pageSize: '24',
            status: rosterStatus,
            search
          });
          const res = await fetch(`/api/roster?${params.toString()}`, { cache: 'no-store' });
          if (res.status === 401) {
            if (active) {
              setError('Please sign in with Discord to view the Zenyth roster.');
              setLoading(false);
            }
            return;
          }
          if (!res.ok) throw new Error('Failed');
          const json = await res.json();
          if (active) {
            setRosterData(json);
            setError('');
            setLoading(false);
          }
        }
      } catch {
        if (active) {
          setError('Unable to load live Zenyth rankings data.');
          setLoading(false);
        }
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [tab, by, page, rosterStatus, search]);

  const filteredLeaderboard = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (lbData.items || []).filter((u) => {
      const tierOk = matchesTierFilter(u.clanRankName || 'Unranked', tierFilter);
      const searchOk = !q ||
        (u.username || '').toLowerCase().includes(q) ||
        (u.globalName || '').toLowerCase().includes(q) ||
        (u.clanRankName || '').toLowerCase().includes(q);
      return tierOk && searchOk;
    });
  }, [lbData.items, search, tierFilter]);

  const filteredRoster = useMemo(() => {
    return (rosterData.items || []).filter((u) =>
      matchesTierFilter(u.clanRankName || 'Unranked', tierFilter)
    );
  }, [rosterData.items, tierFilter]);

  return (
    <main className="shell">
      <div className="controls-bar">
        <div>
          <h1 style={{ margin: 0, fontSize: 30, letterSpacing: '-0.02em' }}>Clan Rankings &amp; Roster</h1>
          <p className="muted" style={{ margin: '6px 0 0', fontSize: 14 }}>
            Live competitive standings across {tab === 'leaderboard' ? lbData.total : rosterData.total} verified Zenyth members. Click any member to inspect stats.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`filter-pill ${tab === 'leaderboard' ? 'active' : ''}`}
            onClick={() => {
              setTab('leaderboard');
              setPage(1);
            }}
          >
            Competitive Standings
          </button>
          <button
            type="button"
            className={`filter-pill ${tab === 'roster' ? 'active' : ''}`}
            onClick={() => {
              setTab('roster');
              setPage(1);
            }}
          >
            Full Clan Roster
          </button>
        </div>
      </div>

      {error ? (
        <div className="error-box" style={{ marginBottom: 16 }}>
          {error}{' '}
          <a href="/api/auth/discord" style={{ textDecoration: 'underline', marginLeft: 6 }}>
            Login with Discord
          </a>
        </div>
      ) : null}

      <section className="card" style={{ marginBottom: 16 }}>
        <div className="controls-bar" style={{ marginBottom: 12 }}>
          <input
            type="search"
            className="input"
            style={{ flex: '1 1 240px', maxWidth: 360 }}
            placeholder="Search username, display name, or rank…"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {tab === 'leaderboard' ? (
              <select
                className="select"
                value={by}
                onChange={(e) => {
                  setBy(e.target.value);
                  setPage(1);
                }}
              >
                <option value="elo">Sort by ELO</option>
                <option value="xp">Sort by XP</option>
                <option value="points">Sort by Points</option>
                <option value="wins">Sort by Wins</option>
              </select>
            ) : (
              <select
                className="select"
                value={rosterStatus}
                onChange={(e) => {
                  setRosterStatus(e.target.value);
                  setPage(1);
                }}
              >
                <option value="active">Active Members</option>
                <option value="former">Former Members</option>
                <option value="all">All Recorded</option>
              </select>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
          {RANK_FILTERS.map((tier) => (
            <button
              key={tier}
              type="button"
              className={`filter-pill ${tierFilter === tier ? 'active' : ''}`}
              onClick={() => setTierFilter(tier)}
            >
              {tier}
            </button>
          ))}
        </div>
      </section>

      {tab === 'leaderboard' ? (
        <div className="card stagger-card">
          {loading ? (
            <p className="muted">Loading live standings…</p>
          ) : filteredLeaderboard.length === 0 ? (
            <p className="muted">No members match your filter criteria.</p>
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
                  {filteredLeaderboard.map((u) => (
                    <tr
                      key={u.discordId}
                      className="clickable-row"
                      onClick={() => setSelectedMember(u)}
                    >
                      <td><strong>#{u.position}</strong></td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <img className="avatar avatar-sm" src={u.avatarUrl} alt={u.username} />
                          <div>
                            <div style={{ fontWeight: 600 }}>{u.globalName || u.username}</div>
                            <div className="muted" style={{ fontSize: 12 }}>@{u.username}</div>
                          </div>
                        </div>
                      </td>
                      <td><span className="pill">{u.clanRankName || 'Unranked'}</span></td>
                      <td><strong>{u.elo}</strong></td>
                      <td>{u.xp}</td>
                      <td>{u.points}</td>
                      <td className="muted">{u.wins} / {u.losses} / {u.draws}</td>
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
              Page {lbData.page} of {lbData.totalPages}
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={page >= lbData.totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </div>
      ) : (
        <>
          {loading ? (
            <p className="muted">Loading clan roster…</p>
          ) : filteredRoster.length === 0 ? (
            <div className="card"><p className="muted" style={{ margin: 0 }}>No members match your filter.</p></div>
          ) : (
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(265px, 1fr))' }}>
              {filteredRoster.map((u) => (
                <article
                  key={u.discordId}
                  className="card card-interactive stagger-card"
                  style={{ cursor: 'pointer' }}
                  onClick={() => setSelectedMember(u)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <img className="avatar avatar-sm" src={u.avatarUrl} alt={u.username} />
                    <div>
                      <div style={{ fontWeight: 650 }}>{u.globalName || u.username}</div>
                      <div className="muted" style={{ fontSize: 12 }}>@{u.username}</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 14, alignItems: 'center' }}>
                    <span className="pill">{u.clanRankName || 'Unranked'}</span>
                    <span className="muted" style={{ fontSize: 12.5 }}>{u.elo} ELO · {u.xp} XP</span>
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
              Page {rosterData.page} of {rosterData.totalPages}
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={page >= rosterData.totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </>
      )}

      {selectedMember ? (
        <div className="modal-backdrop" onClick={() => setSelectedMember(null)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <img className="avatar" src={selectedMember.avatarUrl} alt={selectedMember.username} />
                <div>
                  <h2 style={{ margin: 0, fontSize: 21 }}>{selectedMember.globalName || selectedMember.username}</h2>
                  <div className="muted" style={{ fontSize: 13 }}>@{selectedMember.username}</div>
                  <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <span className="pill pill-silver">{selectedMember.clanRankName || 'Unranked'}</span>
                    {(selectedMember.clanRoles || []).map((cr) => (
                      <span key={cr.key || cr.id} className="pill">{cr.name}</span>
                    ))}
                  </div>
                </div>
              </div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelectedMember(null)}>
                Close
              </button>
            </div>

            <div className="grid" style={{ marginTop: 18, gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
              <div className="card" style={{ padding: 12 }}>
                <div className="muted" style={{ fontSize: 11 }}>ELO RATING</div>
                <div style={{ fontSize: 22, fontWeight: 750, marginTop: 4 }}>{selectedMember.elo ?? 1000}</div>
              </div>
              <div className="card" style={{ padding: 12 }}>
                <div className="muted" style={{ fontSize: 11 }}>TOTAL XP</div>
                <div style={{ fontSize: 22, fontWeight: 750, marginTop: 4 }}>{selectedMember.xp ?? 0}</div>
              </div>
              <div className="card" style={{ padding: 12 }}>
                <div className="muted" style={{ fontSize: 11 }}>RECORD (WIN RATE)</div>
                <div style={{ fontSize: 17, fontWeight: 700, marginTop: 4 }}>
                  {selectedMember.wins}W / {selectedMember.losses}L / {selectedMember.draws}D ({selectedMember.winRate}%)
                </div>
              </div>
              <div className="card" style={{ padding: 12 }}>
                <div className="muted" style={{ fontSize: 11 }}>ZENYTH TOKENS</div>
                <div style={{ fontSize: 17, fontWeight: 700, marginTop: 4 }}>
                  {selectedMember.tokens ?? 0} ZT · {selectedMember.streak ?? 0}d Streak
                </div>
              </div>
            </div>

            <div className="muted" style={{ fontSize: 12, marginTop: 14 }}>
              Joined Server: {formatShortDate(selectedMember.joinedAt)}
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
