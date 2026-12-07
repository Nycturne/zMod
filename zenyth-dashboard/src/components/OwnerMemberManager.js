'use client';

import { useEffect, useState } from 'react';
import DashboardNav from './DashboardNav';
import { formatDateTime } from '../lib/formatters';
import {
  OwnerGiveawaysEventsPanel,
  OwnerMatchesPanel,
  OwnerTicketsModerationPanel
} from './owner/OwnerOperationsPanels';
import {
  OwnerAuditLogsPanel,
  OwnerConfigSuitePanel,
  OwnerRankTiersPanel
} from './owner/OwnerConfigPanels';

const TABS = [
  ['members', 'Members & Stats'],
  ['ranks', 'Ranks & Role Mappings'],
  ['matches', 'Matches'],
  ['community', 'Giveaways & Events'],
  ['support', 'Tickets & Moderation'],
  ['config', 'Bot, Clan & Website Config'],
  ['logs', 'Sync & Audit Logs']
];

export default function OwnerMemberManager() {
  const [tab, setTab] = useState('members');
  const [members, setMembers] = useState([]);
  const [roleMappings, setRoleMappings] = useState({ communityRoles: [], competitiveRanks: [] });
  const [guildRoles, setGuildRoles] = useState([]);
  const [overview, setOverview] = useState(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [savingMappings, setSavingMappings] = useState(false);
  const [editingStatsId, setEditingStatsId] = useState(null);
  const [statDraft, setStatDraft] = useState({});
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [drafts, setDrafts] = useState({});
  const [roleAddPick, setRoleAddPick] = useState({});

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [membersRes, overviewRes] = await Promise.all([
        fetch('/api/owner/members', { cache: 'no-store' }),
        fetch('/api/owner/overview', { cache: 'no-store' })
      ]);
      if (!membersRes.ok) {
        const body = await membersRes.json().catch(() => ({}));
        throw new Error(body.error || 'Failed to load owner member management data.');
      }
      const data = await membersRes.json();
      const ovData = overviewRes.ok ? await overviewRes.json() : null;
      setMembers(data.members || []);
      setRoleMappings(data.roleMappings || { communityRoles: [], competitiveRanks: [] });
      setGuildRoles(data.guildRoles || []);
      if (ovData) setOverview(ovData);

      const initDrafts = {};
      for (const m of data.members || []) {
        initDrafts[m.discordId] = {
          clanRoleKeys: (m.clanRoles || []).map((r) => r.key || r.id),
          competitiveRankId: m.competitiveRank?.id || m.clanRankId || ''
        };
      }
      setDrafts(initDrafts);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  function toggleCommunityKey(discordId, key) {
    setDrafts((prev) => {
      const cur = prev[discordId] || { clanRoleKeys: [], competitiveRankId: '' };
      const exists = cur.clanRoleKeys.includes(key);
      return {
        ...prev,
        [discordId]: {
          ...cur,
          clanRoleKeys: exists
            ? cur.clanRoleKeys.filter((k) => k !== key)
            : [...cur.clanRoleKeys, key]
        }
      };
    });
  }

  function setMemberRank(discordId, competitiveRankId) {
    setDrafts((prev) => ({
      ...prev,
      [discordId]: {
        ...(prev[discordId] || { clanRoleKeys: [] }),
        competitiveRankId
      }
    }));
  }

  async function saveExplicitRoles(discordId, { addRoleIds = [], removeRoleIds = [] }) {
    setSavingId(discordId);
    setFeedback('');
    setError('');
    try {
      const res = await fetch(`/api/owner/members/${discordId}/roles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ addRoleIds, removeRoleIds })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Discord role update failed.');
      setMembers((prev) => prev.map((m) => (m.discordId === discordId ? data.member : m)));
      setFeedback(
        `Applied explicit Discord role change for ${data.member.username} (Audit: ${data.auditLogId || 'recorded'}).`
      );
    } catch (err) {
      setError(err.message);
      await loadAll();
    } finally {
      setSavingId(null);
    }
  }

  async function saveMemberRoles(discordId) {
    const draft = drafts[discordId];
    if (!draft) return;
    setSavingId(discordId);
    setFeedback('');
    setError('');
    try {
      const res = await fetch(`/api/owner/members/${discordId}/roles`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clanRoleKeys: draft.clanRoleKeys,
          competitiveRankId: draft.competitiveRankId || null
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed updating member roles.');
      setMembers((prev) => prev.map((m) => (m.discordId === discordId ? data.member : m)));
      setFeedback(`Updated selected roles for ${data.member.username}.`);
    } catch (err) {
      setError(err.message);
      await loadAll();
    } finally {
      setSavingId(null);
    }
  }

  async function saveMemberStats(discordId) {
    if (!window.confirm(`Save edited profile/statistics for member ${discordId}?`)) return;
    setSavingId(discordId);
    setFeedback('');
    setError('');
    try {
      const patch = {
        globalName: statDraft.globalName || null,
        isMember: Boolean(statDraft.isMember),
        elo: Number(statDraft.elo),
        xp: Number(statDraft.xp),
        points: Number(statDraft.points),
        wins: Number(statDraft.wins),
        losses: Number(statDraft.losses),
        draws: Number(statDraft.draws),
        adminPermissions: String(statDraft.adminPermissionsText || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      };
      if (statDraft.discordNick !== undefined && statDraft.discordNick !== '__UNCHANGED__') {
        patch.discordNick = statDraft.discordNick;
      }

      const res = await fetch(`/api/owner/members/${discordId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch)
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed saving member statistics.');
      setMembers((prev) => prev.map((m) => (m.discordId === discordId ? body.member : m)));
      setEditingStatsId(null);
      setFeedback(`Updated profile & stats for ${body.member.username} (Audit Log: ${body.logId}).`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingId(null);
    }
  }

  async function retrySync(discordId) {
    setSavingId(discordId);
    setFeedback('');
    setError('');
    try {
      const res = await fetch(`/api/owner/members/${discordId}/retry-sync`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Retry failed');
      setMembers((prev) => prev.map((m) => (m.discordId === discordId ? data.member : m)));
      setFeedback(`Retry succeeded for ${data.member.username}.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingId(null);
    }
  }

  async function saveRoleMappings() {
    setSavingMappings(true);
    setFeedback('');
    setError('');
    try {
      const res = await fetch('/api/owner/role-mappings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(roleMappings)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed saving mappings');
      setRoleMappings(data.roleMappings);
      setFeedback('Role mappings saved to Firestore.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingMappings(false);
    }
  }

  const needle = search.trim().toLowerCase();
  const filteredMembers = members.filter(
    (m) =>
      !needle ||
      m.username.toLowerCase().includes(needle) ||
      (m.globalName && m.globalName.toLowerCase().includes(needle)) ||
      m.discordId.includes(needle)
  );

  return (
    <main className="shell">
      <DashboardNav isOwner />

      <div className="controls-bar">
        <div>
          <span className="pill">Exclusive Owner Control · ZENYTH_OWNER_DISCORD_ID</span>
          <h1 style={{ margin: '10px 0 4px' }}>Owner Control Center</h1>
          <p className="muted" style={{ margin: 0 }}>
            Full owner administration across members, stats, ranks, roles, matches, giveaways, events, tickets, moderation, bot settings, and website display.
          </p>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 20 }}>
        {TABS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={tab === key ? 'btn btn-sm' : 'btn btn-secondary btn-sm'}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {feedback ? <div className="notice-box" style={{ marginBottom: 16 }}>{feedback}</div> : null}
      {error ? <div className="error-box" style={{ marginBottom: 16 }}>{error}</div> : null}

      {loading ? <p className="muted">Loading owner workspace…</p> : null}

      {!loading && tab === 'ranks' ? (
        <>
          {overview ? (
            <OwnerRankTiersPanel
              rankTiers={overview.rankTiers || []}
              guildRoles={guildRoles}
              onRefresh={loadAll}
              onFeedback={setFeedback}
              onError={setError}
            />
          ) : null}

          <section className="card" style={{ marginBottom: 20 }}>
            <div className="controls-bar">
              <h3 style={{ margin: 0 }}>Discord Role Mappings</h3>
              <button type="button" className="btn btn-sm" disabled={savingMappings} onClick={saveRoleMappings}>
                {savingMappings ? 'Saving…' : 'Save Mappings'}
              </button>
            </div>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
              <div>
                <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>COMMUNITY DISPLAY ROLES</div>
                {roleMappings.communityRoles.map((role, idx) => (
                  <div key={role.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                    <span style={{ fontSize: 13 }}>{role.name}</span>
                    <select
                      className="select"
                      style={{ maxWidth: 180, padding: '6px 8px', fontSize: 12 }}
                      value={role.roleId || ''}
                      onChange={(e) => {
                        const next = [...roleMappings.communityRoles];
                        next[idx] = { ...next[idx], roleId: e.target.value || null };
                        setRoleMappings({ ...roleMappings, communityRoles: next });
                      }}
                    >
                      <option value="">Auto by exact name</option>
                      {guildRoles.map((gr) => <option key={gr.id} value={gr.id}>{gr.name}</option>)}
                    </select>
                  </div>
                ))}
              </div>

              <div>
                <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>COMPETITIVE RANK ROLES</div>
                {roleMappings.competitiveRanks.map((rank, idx) => (
                  <div key={rank.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                    <span style={{ fontSize: 13 }}>{rank.name}</span>
                    <select
                      className="select"
                      style={{ maxWidth: 180, padding: '6px 8px', fontSize: 12 }}
                      value={rank.roleId || ''}
                      onChange={(e) => {
                        const next = [...roleMappings.competitiveRanks];
                        next[idx] = { ...next[idx], roleId: e.target.value || null };
                        setRoleMappings({ ...roleMappings, competitiveRanks: next });
                      }}
                    >
                      <option value="">Auto by exact name</option>
                      {guildRoles.map((gr) => <option key={gr.id} value={gr.id}>{gr.name}</option>)}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </>
      ) : null}

      {!loading && tab === 'members' ? (
        <>
          <div className="controls-bar">
            <h3 style={{ margin: 0 }}>Members ({filteredMembers.length})</h3>
            <input
              type="search"
              className="input"
              placeholder="Search username or Discord ID…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="grid" style={{ gridTemplateColumns: '1fr' }}>
            {filteredMembers.slice(0, 60).map((m) => {
              const draft = drafts[m.discordId] || { clanRoleKeys: [], competitiveRankId: '' };
              const isFailed = m.roleSyncStatus?.status === 'failed';
              const isEditingStats = editingStatsId === m.discordId;
              return (
                <div className="card" key={m.discordId}>
                  <div className="profile-header">
                    <div className="profile-identity">
                      <img className="avatar avatar-sm" src={m.avatarUrl} alt={m.username} />
                      <div>
                        <strong>{m.globalName || m.username}</strong>{' '}
                        <span className="muted" style={{ fontSize: 12 }}>
                          (@{m.username} · {m.discordId})
                        </span>
                        <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                          Assigned Rank: <strong>{m.competitiveRank?.name || m.clanRankName}</strong>
                          {m.calculatedRank?.name ? ` · Calculated: ${m.calculatedRank.name}` : ''}
                          {m.roleDiscrepancy ? ' (Manual Override Active)' : ''} · ELO: {m.elo} · XP: {m.xp} · Pts: {m.points} · {m.wins}W/{m.losses}L/{m.draws}D · Updated: {formatDateTime(m.roleSyncedAt)}
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {isFailed ? (
                        <button type="button" className="btn btn-secondary btn-sm" disabled={savingId === m.discordId} onClick={() => retrySync(m.discordId)}>
                          Retry Sync
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          if (isEditingStats) {
                            setEditingStatsId(null);
                          } else {
                            setEditingStatsId(m.discordId);
                            setStatDraft({
                              globalName: m.globalName || '',
                              isMember: m.isMember !== false,
                              elo: m.elo ?? 1000,
                              xp: m.xp ?? 0,
                              points: m.points ?? 0,
                              wins: m.wins ?? 0,
                              losses: m.losses ?? 0,
                              draws: m.draws ?? 0,
                              adminPermissionsText: (m.adminPermissions || []).join(', '),
                              discordNick: '__UNCHANGED__'
                            });
                          }
                        }}
                      >
                        {isEditingStats ? 'Close Editor' : 'Edit Profile & Stats'}
                      </button>
                      <button type="button" className="btn btn-sm" disabled={savingId === m.discordId} onClick={() => saveMemberRoles(m.discordId)}>
                        {savingId === m.discordId ? 'Syncing…' : 'Save & Sync Roles'}
                      </button>
                    </div>
                  </div>

                  {isFailed && m.roleSyncStatus?.error ? (
                    <div className="error-box" style={{ marginTop: 10 }}>
                      Sync failure: {m.roleSyncStatus.error}
                    </div>
                  ) : null}

                  {isEditingStats ? (
                    <div className="card" style={{ marginTop: 12, background: '#171717' }}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
                        <label style={{ fontSize: 12 }}>Display Name <input className="input" style={{ width: '100%' }} value={statDraft.globalName} onChange={(e) => setStatDraft({ ...statDraft, globalName: e.target.value })} /></label>
                        <label style={{ fontSize: 12 }}>Discord Nick (optional) <input className="input" style={{ width: '100%' }} placeholder="Leave unchanged or set" value={statDraft.discordNick === '__UNCHANGED__' ? '' : statDraft.discordNick} onChange={(e) => setStatDraft({ ...statDraft, discordNick: e.target.value })} /></label>
                        <label style={{ fontSize: 12 }}>ELO <input className="input" type="number" style={{ width: '100%' }} value={statDraft.elo} onChange={(e) => setStatDraft({ ...statDraft, elo: e.target.value })} /></label>
                        <label style={{ fontSize: 12 }}>XP <input className="input" type="number" style={{ width: '100%' }} value={statDraft.xp} onChange={(e) => setStatDraft({ ...statDraft, xp: e.target.value })} /></label>
                        <label style={{ fontSize: 12 }}>Points <input className="input" type="number" style={{ width: '100%' }} value={statDraft.points} onChange={(e) => setStatDraft({ ...statDraft, points: e.target.value })} /></label>
                        <label style={{ fontSize: 12 }}>Wins <input className="input" type="number" style={{ width: '100%' }} value={statDraft.wins} onChange={(e) => setStatDraft({ ...statDraft, wins: e.target.value })} /></label>
                        <label style={{ fontSize: 12 }}>Losses <input className="input" type="number" style={{ width: '100%' }} value={statDraft.losses} onChange={(e) => setStatDraft({ ...statDraft, losses: e.target.value })} /></label>
                        <label style={{ fontSize: 12 }}>Draws <input className="input" type="number" style={{ width: '100%' }} value={statDraft.draws} onChange={(e) => setStatDraft({ ...statDraft, draws: e.target.value })} /></label>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 10, alignItems: 'center' }}>
                        <label style={{ fontSize: 13 }}>
                          <input type="checkbox" checked={Boolean(statDraft.isMember)} onChange={(e) => setStatDraft({ ...statDraft, isMember: e.target.checked })} /> Active Member (`isMember`)
                        </label>
                        <input className="input" style={{ flex: 1, minWidth: 220 }} placeholder="Server-side adminPermissions (comma separated)" value={statDraft.adminPermissionsText} onChange={(e) => setStatDraft({ ...statDraft, adminPermissionsText: e.target.value })} />
                        <button type="button" className="btn btn-sm" disabled={savingId === m.discordId} onClick={() => saveMemberStats(m.discordId)}>Save Stats</button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditingStatsId(null)}>Cancel</button>
                      </div>
                    </div>
                  ) : null}

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 14, alignItems: 'center' }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                      {roleMappings.communityRoles.map((cr) => (
                        <label key={cr.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                          <input type="checkbox" checked={draft.clanRoleKeys.includes(cr.key)} onChange={() => toggleCommunityKey(m.discordId, cr.key)} />
                          {cr.name}
                        </label>
                      ))}
                    </div>

                    <select className="select" style={{ padding: '6px 10px', fontSize: 13 }} value={draft.competitiveRankId} onChange={(e) => setMemberRank(m.discordId, e.target.value)}>
                      <option value="">Auto / Unranked</option>
                      {roleMappings.competitiveRanks.map((rank) => <option key={rank.id} value={rank.id}>{rank.name}</option>)}
                    </select>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12, alignItems: 'center' }}>
                    <select
                      className="select"
                      style={{ padding: '6px 10px', fontSize: 12 }}
                      value={roleAddPick[m.discordId] || ''}
                      onChange={(e) => setRoleAddPick({ ...roleAddPick, [m.discordId]: e.target.value })}
                    >
                      <option value="">Select Discord role to explicitly add…</option>
                      {guildRoles
                        .filter((gr) => !gr.managed && gr.name !== '@everyone' && !(m.discordRoles || []).includes(gr.id))
                        .map((gr) => (
                          <option key={gr.id} value={gr.id}>{gr.name}</option>
                        ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={savingId === m.discordId || !roleAddPick[m.discordId]}
                      onClick={() => saveExplicitRoles(m.discordId, { addRoleIds: [roleAddPick[m.discordId]] })}
                    >
                      Add Selected Role
                    </button>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                    {(m.roles || []).map((r) => (
                      <span
                        key={r.id}
                        className="pill"
                        style={{ fontSize: 10, textTransform: 'none', letterSpacing: 0, display: 'inline-flex', alignItems: 'center', gap: 6 }}
                      >
                        {r.name}
                        <button
                          type="button"
                          title={`Remove ${r.name} in Discord`}
                          disabled={savingId === m.discordId}
                          onClick={() => {
                            if (window.confirm(`Remove Discord role "${r.name}" from ${m.username}?`)) {
                              saveExplicitRoles(m.discordId, { removeRoleIds: [r.id] });
                            }
                          }}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: '#f87171',
                            cursor: 'pointer',
                            padding: 0,
                            fontWeight: 700
                          }}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : null}

      {!loading && overview && tab === 'matches' ? (
        <OwnerMatchesPanel matches={overview.matches || []} onRefresh={loadAll} onFeedback={setFeedback} onError={setError} />
      ) : null}

      {!loading && overview && tab === 'community' ? (
        <OwnerGiveawaysEventsPanel giveaways={overview.giveaways || []} events={overview.events || []} onRefresh={loadAll} onFeedback={setFeedback} onError={setError} />
      ) : null}

      {!loading && overview && tab === 'support' ? (
        <OwnerTicketsModerationPanel
          tickets={overview.tickets || []}
          moderation={overview.moderation || []}
          suggestions={overview.suggestions || []}
          polls={overview.polls || []}
          onRefresh={loadAll}
          onFeedback={setFeedback}
          onError={setError}
        />
      ) : null}

      {!loading && overview && tab === 'config' ? (
        <OwnerConfigSuitePanel
          guild={overview.guild}
          guildChannels={overview.guildChannels || []}
          guildRoles={guildRoles}
          configs={overview.configs}
          onRefresh={loadAll}
          onFeedback={setFeedback}
          onError={setError}
        />
      ) : null}

      {!loading && overview && tab === 'logs' ? (
        <OwnerAuditLogsPanel logs={overview.logs || []} onRefresh={loadAll} onFeedback={setFeedback} onError={setError} />
      ) : null}
    </main>
  );
}
