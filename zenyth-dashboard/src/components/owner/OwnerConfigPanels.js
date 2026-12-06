'use client';

import { useState } from 'react';
import { formatDateTime } from '../../lib/formatters';

export function OwnerRankTiersPanel({ rankTiers, guildRoles, onRefresh, onFeedback, onError }) {
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);

  async function saveTier() {
    if (!editing) return;
    setBusy(true);
    try {
      const res = await fetch('/api/owner/rank-tiers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...editing,
          order: Number(editing.order),
          minElo: Number(editing.minElo),
          minXp: Number(editing.minXp),
          roleId: editing.roleId || null
        })
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed saving rank tier.');
      setEditing(null);
      onFeedback(`Saved rank tier ${body.tier.name}.`);
      await onRefresh();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function deleteTier(tierId) {
    if (!window.confirm(`Delete rank tier "${tierId}"?`)) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/owner/rank-tiers?id=${encodeURIComponent(tierId)}`, { method: 'DELETE' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed deleting rank tier.');
      onFeedback(`Deleted rank tier ${tierId}.`);
      await onRefresh();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" style={{ marginBottom: 20 }}>
      <div className="controls-bar">
        <h3 style={{ margin: 0 }}>Configurable Rank Tiers ({rankTiers.length})</h3>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => setEditing({ id: '', name: '', order: rankTiers.length, minElo: 1000, minXp: 0, roleId: '', isDefault: false })}
        >
          Add Rank Tier
        </button>
      </div>

      {editing ? (
        <div className="card" style={{ marginBottom: 16, background: '#171717' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <input className="input" placeholder="Slug id (e.g. s_elite)" value={editing.id} onChange={(e) => setEditing({ ...editing, id: e.target.value })} />
            <input className="input" placeholder="Display Name" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            <input className="input" type="number" placeholder="Order" value={editing.order} onChange={(e) => setEditing({ ...editing, order: e.target.value })} style={{ width: 90 }} />
            <input className="input" type="number" placeholder="Min ELO" value={editing.minElo} onChange={(e) => setEditing({ ...editing, minElo: e.target.value })} style={{ width: 110 }} />
            <input className="input" type="number" placeholder="Min XP" value={editing.minXp} onChange={(e) => setEditing({ ...editing, minXp: e.target.value })} style={{ width: 110 }} />
            <select className="select" value={editing.roleId || ''} onChange={(e) => setEditing({ ...editing, roleId: e.target.value })}>
              <option value="">No Discord role</option>
              {guildRoles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button type="button" className="btn btn-sm" disabled={busy} onClick={saveTier}>Save Tier</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </div>
      ) : null}

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th>Order</th><th>ID</th><th>Name</th><th>Min ELO</th><th>Min XP</th><th>Discord Role</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {rankTiers.map((t) => (
              <tr key={t.id}>
                <td>{t.order}</td>
                <td><code>{t.id}</code></td>
                <td>{t.name}</td>
                <td>{t.minElo}</td>
                <td>{t.minXp}</td>
                <td>{t.roleId || 'None'}</td>
                <td>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing({ ...t, roleId: t.roleId || '' })}>Edit</button>
                    <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => deleteTier(t.id)}>Delete</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function OwnerConfigSuitePanel({ guild, guildChannels, guildRoles, configs, onRefresh, onFeedback, onError }) {
  const [guildName, setGuildName] = useState(guild?.name || 'Zenyth');
  const [general, setGeneral] = useState(configs.general);
  const [xp, setXp] = useState(configs.xp);
  const [automod, setAutomod] = useState(configs.automod);
  const [features, setFeatures] = useState(configs.features);
  const [website, setWebsite] = useState(configs.website);
  const [announce, setAnnounce] = useState({ channelId: '', title: '', message: '' });
  const [busy, setBusy] = useState('');

  const textChannels = guildChannels.filter((c) => c.type === 0 || c.type === 5);
  const categories = guildChannels.filter((c) => c.type === 4);

  async function saveSection(section, patch) {
    setBusy(section);
    try {
      const res = await fetch('/api/owner/config', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ section, patch })
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || `Failed saving ${section}.`);
      onFeedback(`Saved ${section} configuration to Firestore.`);
      await onRefresh();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function sendAnnouncement() {
    if (!window.confirm(`Send announcement "${announce.title}" to Discord channel ${announce.channelId}?`)) return;
    setBusy('announce');
    try {
      const res = await fetch('/api/owner/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'announce', payload: announce })
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed sending announcement.');
      setAnnounce({ ...announce, title: '', message: '' });
      onFeedback('Announcement published to Discord.');
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy('');
    }
  }

  const csvJoin = (arr) => (Array.isArray(arr) ? arr.join(', ') : '');
  const csvSplit = (str) => String(str || '').split(',').map((s) => s.trim()).filter(Boolean);

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <section className="card">
        <h3 style={{ marginTop: 0 }}>Clan Identity, Channels, Welcome & Logging</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 12 }}>
          <label style={{ fontSize: 13 }}>
            Clan Name
            <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
              <input className="input" style={{ width: '100%' }} value={guildName} onChange={(e) => setGuildName(e.target.value)} />
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy === 'guild'}
                onClick={async () => {
                  setBusy('guild');
                  try {
                    const res = await fetch('/api/owner/actions', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ action: 'update_guild', payload: { name: guildName } })
                    });
                    const body = await res.json();
                    if (!res.ok) throw new Error(body.error);
                    onFeedback('Updated clan name.');
                    await onRefresh();
                  } catch (e) { onError(e.message); } finally { setBusy(''); }
                }}
              >
                Save
              </button>
            </div>
          </label>

          {[
            ['welcomeChannelId', 'Welcome Channel', textChannels],
            ['goodbyeChannelId', 'Goodbye Channel', textChannels],
            ['logChannelId', 'Log Channel', textChannels],
            ['eventChannelId', 'Event Channel', textChannels],
            ['suggestionChannelId', 'Suggestion Channel', textChannels],
            ['ticketCategoryId', 'Ticket Category', categories],
            ['autoMemberRoleId', 'Auto Join Role', guildRoles]
          ].map(([key, label, opts]) => (
            <label key={key} style={{ fontSize: 13 }}>
              {label}
              <select className="select" style={{ width: '100%', marginTop: 4 }} value={general[key] || ''} onChange={(e) => setGeneral({ ...general, [key]: e.target.value || null })}>
                <option value="">Not set</option>
                {opts.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </label>
          ))}
        </div>

        <div style={{ display: 'grid', gap: 10, marginTop: 12 }}>
          <input className="input" placeholder="Welcome template ({member}, {username}, {guild})" value={general.welcomeMessageTemplate || ''} onChange={(e) => setGeneral({ ...general, welcomeMessageTemplate: e.target.value || null })} />
          <input className="input" placeholder="Goodbye template ({username}, {guild})" value={general.goodbyeMessageTemplate || ''} onChange={(e) => setGeneral({ ...general, goodbyeMessageTemplate: e.target.value || null })} />
          <input className="input" placeholder="Bot Admin Role IDs (comma separated)" value={csvJoin(general.adminRoleIds)} onChange={(e) => setGeneral({ ...general, adminRoleIds: csvSplit(e.target.value) })} />
          <input className="input" placeholder="Bot Leader Role IDs (comma separated)" value={csvJoin(general.leaderRoleIds)} onChange={(e) => setGeneral({ ...general, leaderRoleIds: csvSplit(e.target.value) })} />
          <input className="input" placeholder="Ticket Staff Role IDs (comma separated)" value={csvJoin(general.staffRoleIds)} onChange={(e) => setGeneral({ ...general, staffRoleIds: csvSplit(e.target.value) })} />
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <button type="button" className="btn btn-sm" disabled={busy === 'general'} onClick={() => saveSection('general', general)}>Save General & Welcome Config</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setGeneral(configs.general)}>Cancel</button>
        </div>
      </section>

      <section className="card">
        <h3 style={{ marginTop: 0 }}>Publish Discord Announcement</h3>
        <div style={{ display: 'grid', gap: 10 }}>
          <select className="select" value={announce.channelId} onChange={(e) => setAnnounce({ ...announce, channelId: e.target.value })}>
            <option value="">Select target channel…</option>
            {textChannels.map((c) => <option key={c.id} value={c.id}>#{c.name}</option>)}
          </select>
          <input className="input" placeholder="Announcement Title" value={announce.title} onChange={(e) => setAnnounce({ ...announce, title: e.target.value })} />
          <textarea className="input" rows={3} placeholder="Announcement message" value={announce.message} onChange={(e) => setAnnounce({ ...announce, message: e.target.value })} />
          <button type="button" className="btn btn-sm" disabled={busy === 'announce'} onClick={sendAnnouncement}>Send Announcement to Discord</button>
        </div>
      </section>

      <section className="card">
        <h3 style={{ marginTop: 0 }}>XP, ELO & Bot Feature Settings</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
          {[
            ['messageXpAmount', 'Message XP'],
            ['messageCooldownSeconds', 'XP Cooldown (s)'],
            ['matchWinXp', 'Match Win XP'],
            ['matchLossXp', 'Match Loss XP'],
            ['matchDrawXp', 'Match Draw XP'],
            ['eventParticipationXp', 'Event XP'],
            ['defaultWinPoints', 'Win Points'],
            ['eloKFactor', 'ELO K-Factor']
          ].map(([k, label]) => (
            <label key={k} style={{ fontSize: 12 }}>
              {label}
              <input className="input" type="number" style={{ width: '100%', marginTop: 4 }} value={xp[k] ?? 0} onChange={(e) => setXp({ ...xp, [k]: Number(e.target.value) })} />
            </label>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <button type="button" className="btn btn-sm" disabled={busy === 'xp'} onClick={() => saveSection('xp', xp)}>Save XP & ELO Settings</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setXp(configs.xp)}>Cancel</button>
        </div>

        <hr style={{ borderColor: 'var(--border)', margin: '18px 0' }} />

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
          {['xpEnabled', 'giveawaysEnabled', 'eventsEnabled', 'ticketsEnabled', 'pollsEnabled', 'suggestionsEnabled'].map((flag) => (
            <label key={flag} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              <input type="checkbox" checked={features[flag] !== false} onChange={(e) => setFeatures({ ...features, [flag]: e.target.checked })} />
              {flag}
            </label>
          ))}
        </div>
        <input className="input" style={{ width: '100%', marginTop: 10 }} placeholder="Disabled slash commands (comma separated, e.g. poll, suggest)" value={csvJoin(features.disabledCommands)} onChange={(e) => setFeatures({ ...features, disabledCommands: csvSplit(e.target.value) })} />
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <button
            type="button"
            className="btn btn-sm"
            disabled={busy === 'features'}
            onClick={() => {
              if (window.confirm('Apply bot command/feature toggles?')) saveSection('features', features);
            }}
          >
            Save Feature Settings
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setFeatures(configs.features)}>Cancel</button>
        </div>
      </section>

      <section className="card">
        <h3 style={{ marginTop: 0 }}>Automoderation Rules</h3>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginBottom: 10 }}>
          <label style={{ fontSize: 13 }}><input type="checkbox" checked={automod.enabled !== false} onChange={(e) => setAutomod({ ...automod, enabled: e.target.checked })} /> Enabled</label>
          <label style={{ fontSize: 13 }}><input type="checkbox" checked={Boolean(automod.blockInvites)} onChange={(e) => setAutomod({ ...automod, blockInvites: e.target.checked })} /> Block Discord Invites</label>
          <label style={{ fontSize: 13 }}><input type="checkbox" checked={automod.deleteViolations !== false} onChange={(e) => setAutomod({ ...automod, deleteViolations: e.target.checked })} /> Delete Violations</label>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
          <label style={{ fontSize: 12 }}>Max Msgs/Window <input className="input" type="number" style={{ width: '100%' }} value={automod.rateMaxMessages} onChange={(e) => setAutomod({ ...automod, rateMaxMessages: Number(e.target.value) })} /></label>
          <label style={{ fontSize: 12 }}>Repeat Threshold <input className="input" type="number" style={{ width: '100%' }} value={automod.repeatThreshold} onChange={(e) => setAutomod({ ...automod, repeatThreshold: Number(e.target.value) })} /></label>
          <label style={{ fontSize: 12 }}>Max Mentions <input className="input" type="number" style={{ width: '100%' }} value={automod.maxMentions} onChange={(e) => setAutomod({ ...automod, maxMentions: Number(e.target.value) })} /></label>
          <label style={{ fontSize: 12 }}>Timeout (ms) <input className="input" type="number" style={{ width: '100%' }} value={automod.timeoutMs} onChange={(e) => setAutomod({ ...automod, timeoutMs: Number(e.target.value) })} /></label>
        </div>
        <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
          <input className="input" placeholder="Blocked words (comma separated)" value={csvJoin(automod.blockedWords)} onChange={(e) => setAutomod({ ...automod, blockedWords: csvSplit(e.target.value) })} />
          <input className="input" placeholder="Exempt Role IDs (comma separated)" value={csvJoin(automod.exemptRoleIds)} onChange={(e) => setAutomod({ ...automod, exemptRoleIds: csvSplit(e.target.value) })} />
          <input className="input" placeholder="Exempt Channel IDs (comma separated)" value={csvJoin(automod.exemptChannelIds)} onChange={(e) => setAutomod({ ...automod, exemptChannelIds: csvSplit(e.target.value) })} />
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <button type="button" className="btn btn-sm" disabled={busy === 'automod'} onClick={() => saveSection('automod', automod)}>Save Automod Config</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAutomod(configs.automod)}>Cancel</button>
        </div>
      </section>

      <section className="card">
        <h3 style={{ marginTop: 0 }}>Website Dashboard Content & Display Settings</h3>
        <div style={{ display: 'grid', gap: 10 }}>
          <input className="input" placeholder="Brand Title" value={website.brandTitle || ''} onChange={(e) => setWebsite({ ...website, brandTitle: e.target.value })} />
          <input className="input" placeholder="Hero Tagline" value={website.tagline || ''} onChange={(e) => setWebsite({ ...website, tagline: e.target.value })} />
          <textarea className="input" rows={2} placeholder="Landing Hero Description" value={website.heroDescription || ''} onChange={(e) => setWebsite({ ...website, heroDescription: e.target.value })} />
          <textarea className="input" rows={2} placeholder="Login Page Description" value={website.loginDescription || ''} onChange={(e) => setWebsite({ ...website, loginDescription: e.target.value })} />
          <input className="input" placeholder="Member Dashboard Announcement Banner (optional)" value={website.announcementBanner || ''} onChange={(e) => setWebsite({ ...website, announcementBanner: e.target.value })} />
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <button type="button" className="btn btn-sm" disabled={busy === 'website'} onClick={() => saveSection('website', website)}>Save Website Settings</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setWebsite(configs.website)}>Cancel</button>
        </div>
      </section>
    </div>
  );
}

export function OwnerAuditLogsPanel({ logs, onRefresh, onFeedback, onError }) {
  const [busy, setBusy] = useState(false);

  async function runFullSync() {
    if (!window.confirm('Run full Discord -> Firestore member and role synchronization now?')) return;
    setBusy(true);
    try {
      const res = await fetch('/api/owner/actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'full_sync' })
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Full sync failed.');
      onFeedback(`Synchronized ${body.synced} member(s) from Discord.`);
      await onRefresh();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function rollbackFromLog(targetId, logId) {
    if (!window.confirm(`Roll back member ${targetId} profile & stats to the snapshot before audit log ${logId}?`)) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/owner/members/${targetId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'rollback', logId })
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Rollback failed.');
      onFeedback(`Rolled back member ${targetId} cleanly.`);
      await onRefresh();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card">
      <div className="controls-bar">
        <h3 style={{ margin: 0 }}>Sync Operations & Audit History ({logs.length})</h3>
        <button type="button" className="btn btn-sm" disabled={busy} onClick={runFullSync}>
          {busy ? 'Syncing…' : 'Force Full Discord Sync'}
        </button>
      </div>
      {logs.map((log) => (
        <div key={log.id} style={{ borderTop: '1px solid var(--border)', padding: '10px 0', display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <div>
            <span className="pill">{log.category}</span> <strong>{log.action}</strong>
            <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
              Actor: {log.actorId || 'system'} · Target: {log.targetId || '—'} · {formatDateTime(log.createdAt)}
            </div>
          </div>
          {log.details?.previousSnapshot && log.targetId ? (
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => rollbackFromLog(log.targetId, log.id)}>
              Rollback Snapshot
            </button>
          ) : null}
        </div>
      ))}
    </section>
  );
}
