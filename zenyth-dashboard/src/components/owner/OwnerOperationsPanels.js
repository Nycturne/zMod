'use client';

import { useState } from 'react';
import { formatDateTime } from '../../lib/formatters';

export function OwnerMatchesPanel({ matches, onRefresh, onFeedback, onError }) {
  const [editingId, setEditingId] = useState(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [busyId, setBusyId] = useState(null);

  async function saveNote(matchId) {
    setBusyId(matchId);
    try {
      const res = await fetch(`/api/owner/matches/${matchId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update_note', note: noteDraft })
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed updating match note.');
      setEditingId(null);
      onFeedback(`Updated match ${matchId} note.`);
      await onRefresh();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  async function voidMatch(matchId) {
    if (!window.confirm(`Void match ${matchId} and transactionally roll back ELO, XP, points, and W/L/D for both players?`)) {
      return;
    }
    setBusyId(matchId);
    try {
      const res = await fetch(`/api/owner/matches/${matchId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'void_rollback' })
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed voiding match.');
      onFeedback(`Voided match ${matchId} and rolled back player stats.`);
      await onRefresh();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="card">
      <h3 style={{ marginTop: 0 }}>Match Records & Corrections ({matches.length})</h3>
      {matches.length === 0 ? (
        <p className="muted">No recorded matches found.</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Match ID</th>
                <th>Players</th>
                <th>Outcome</th>
                <th>Status</th>
                <th>Note</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {matches.map((m) => (
                <tr key={m.id}>
                  <td><code>{m.id}</code></td>
                  <td>{m.player1Id} vs {m.player2Id}</td>
                  <td>{m.outcome === 'draw' ? 'Draw' : `Winner: ${m.winnerId}`}</td>
                  <td><span className="pill">{m.status || 'completed'}</span></td>
                  <td>
                    {editingId === m.id ? (
                      <input
                        className="input"
                        style={{ padding: '6px 8px', width: 180 }}
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                      />
                    ) : (
                      <span className="muted">{m.note || '—'}</span>
                    )}
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {editingId === m.id ? (
                        <>
                          <button type="button" className="btn btn-sm" disabled={busyId === m.id} onClick={() => saveNote(m.id)}>Save</button>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditingId(null)}>Cancel</button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => { setEditingId(m.id); setNoteDraft(m.note || ''); }}
                          >
                            Edit Note
                          </button>
                          {m.status !== 'voided' ? (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={busyId === m.id}
                              onClick={() => voidMatch(m.id)}
                            >
                              Void & Rollback
                            </button>
                          ) : null}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function OwnerGiveawaysEventsPanel({ giveaways, events, onRefresh, onFeedback, onError }) {
  const [editGwId, setEditGwId] = useState(null);
  const [gwDraft, setGwDraft] = useState({});
  const [editEvId, setEditEvId] = useState(null);
  const [evDraft, setEvDraft] = useState({});
  const [busyKey, setBusyKey] = useState('');

  async function patchCollection(collection, docId, patch, label) {
    setBusyKey(`${collection}:${docId}`);
    try {
      const res = await fetch(`/api/owner/collections/${collection}/${docId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch)
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Update failed.');
      onFeedback(label);
      await onRefresh();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusyKey('');
    }
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <section className="card">
        <h3 style={{ marginTop: 0 }}>Giveaways ({giveaways.length})</h3>
        {giveaways.length === 0 ? (
          <p className="muted">No giveaways recorded.</p>
        ) : (
          giveaways.map((g) => (
            <div key={g.id} style={{ borderTop: '1px solid var(--border)', padding: '12px 0' }}>
              <div className="controls-bar" style={{ marginBottom: 8 }}>
                <div>
                  <strong>{g.prize}</strong> <span className="pill">{g.status}</span>
                  <div className="muted" style={{ fontSize: 12 }}>
                    ID: {g.id} · Winners: {g.winnerCount} · Entries: {(g.entries || []).length} · Ends: {formatDateTime(g.endAt)}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setEditGwId(g.id);
                      setGwDraft({ prize: g.prize, winnerCount: g.winnerCount, status: g.status });
                    }}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busyKey === `giveaways:${g.id}`}
                    onClick={() => {
                      if (window.confirm(`Draw/reroll winners for giveaway "${g.prize}"?`)) {
                        patchCollection('giveaways', g.id, { reroll: true }, `Winners drawn/rerolled for ${g.prize}.`);
                      }
                    }}
                  >
                    Draw / Reroll
                  </button>
                  {g.status === 'active' ? (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busyKey === `giveaways:${g.id}`}
                      onClick={() => {
                        if (window.confirm(`Cancel giveaway "${g.prize}"?`)) {
                          patchCollection('giveaways', g.id, { status: 'cancelled' }, `Cancelled giveaway ${g.prize}.`);
                        }
                      }}
                    >
                      Cancel
                    </button>
                  ) : null}
                </div>
              </div>
              {editGwId === g.id ? (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                  <input className="input" value={gwDraft.prize} onChange={(e) => setGwDraft({ ...gwDraft, prize: e.target.value })} placeholder="Prize" />
                  <input className="input" type="number" min={1} max={20} value={gwDraft.winnerCount} onChange={(e) => setGwDraft({ ...gwDraft, winnerCount: Number(e.target.value) })} />
                  <select className="select" value={gwDraft.status} onChange={(e) => setGwDraft({ ...gwDraft, status: e.target.value })}>
                    <option value="active">active</option>
                    <option value="ended">ended</option>
                    <option value="cancelled">cancelled</option>
                  </select>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={async () => {
                      await patchCollection('giveaways', g.id, gwDraft, `Updated giveaway ${g.id}.`);
                      setEditGwId(null);
                    }}
                  >
                    Save
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditGwId(null)}>Cancel</button>
                </div>
              ) : null}
            </div>
          ))
        )}
      </section>

      <section className="card">
        <h3 style={{ marginTop: 0 }}>Clan Events ({events.length})</h3>
        {events.length === 0 ? (
          <p className="muted">No events recorded.</p>
        ) : (
          events.map((ev) => (
            <div key={ev.id} style={{ borderTop: '1px solid var(--border)', padding: '12px 0' }}>
              <div className="controls-bar" style={{ marginBottom: 8 }}>
                <div>
                  <strong>{ev.title}</strong> <span className="pill">{ev.status}</span>
                  <div className="muted" style={{ fontSize: 12 }}>
                    ID: {ev.id} · Starts: {formatDateTime(ev.startsAt)} · Registered: {(ev.registrations || []).length}
                    {ev.maxParticipants ? `/${ev.maxParticipants}` : ''} · XP: {ev.xpReward ?? 100}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setEditEvId(ev.id);
                      setEvDraft({
                        title: ev.title,
                        description: ev.description || '',
                        maxParticipants: ev.maxParticipants ?? '',
                        xpReward: ev.xpReward ?? 100,
                        status: ev.status
                      });
                    }}
                  >
                    Edit
                  </button>
                </div>
              </div>
              {editEvId === ev.id ? (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                  <input className="input" value={evDraft.title} onChange={(e) => setEvDraft({ ...evDraft, title: e.target.value })} placeholder="Title" />
                  <input className="input" value={evDraft.description} onChange={(e) => setEvDraft({ ...evDraft, description: e.target.value })} placeholder="Description" />
                  <input className="input" type="number" value={evDraft.maxParticipants} onChange={(e) => setEvDraft({ ...evDraft, maxParticipants: e.target.value })} placeholder="Max participants" />
                  <input className="input" type="number" value={evDraft.xpReward} onChange={(e) => setEvDraft({ ...evDraft, xpReward: Number(e.target.value) })} placeholder="XP reward" />
                  <select className="select" value={evDraft.status} onChange={(e) => setEvDraft({ ...evDraft, status: e.target.value })}>
                    <option value="scheduled">scheduled</option>
                    <option value="live">live</option>
                    <option value="completed">completed</option>
                    <option value="cancelled">cancelled</option>
                  </select>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={async () => {
                      await patchCollection('events', ev.id, evDraft, `Updated event ${ev.id}.`);
                      setEditEvId(null);
                    }}
                  >
                    Save
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditEvId(null)}>Cancel</button>
                </div>
              ) : null}
            </div>
          ))
        )}
      </section>
    </div>
  );
}

export function OwnerTicketsModerationPanel({ tickets, moderation, suggestions, polls, onRefresh, onFeedback, onError }) {
  const [expandedTicket, setExpandedTicket] = useState(null);
  const [busyKey, setBusyKey] = useState('');

  async function patchDoc(collection, docId, patch, label) {
    setBusyKey(`${collection}:${docId}`);
    try {
      const res = await fetch(`/api/owner/collections/${collection}/${docId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch)
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Operation failed.');
      onFeedback(label);
      await onRefresh();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusyKey('');
    }
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <section className="card">
        <h3 style={{ marginTop: 0 }}>Support Tickets ({tickets.length})</h3>
        {tickets.length === 0 ? <p className="muted">No tickets found.</p> : tickets.map((t) => (
          <div key={t.id} style={{ borderTop: '1px solid var(--border)', padding: '12px 0' }}>
            <div className="controls-bar" style={{ marginBottom: 6 }}>
              <div>
                <strong>Ticket {t.id}</strong> <span className="pill">{t.status}</span>
                <div className="muted" style={{ fontSize: 12 }}>
                  Owner: {t.ownerId} · Channel: {t.channelId} · Messages: {t.messageCount ?? 0}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setExpandedTicket(expandedTicket === t.id ? null : t.id)}>
                  {expandedTicket === t.id ? 'Hide Transcript' : 'Transcript'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busyKey === `tickets:${t.id}`}
                  onClick={() => {
                    const nextStatus = t.status === 'open' ? 'closed' : 'open';
                    if (window.confirm(`${nextStatus === 'closed' ? 'Close' : 'Reopen'} ticket ${t.id} and sync Discord channel permissions?`)) {
                      patchDoc('tickets', t.id, { status: nextStatus }, `Ticket ${t.id} marked ${nextStatus} and synced with Discord.`);
                    }
                  }}
                >
                  {t.status === 'open' ? 'Close Ticket' : 'Reopen Ticket'}
                </button>
              </div>
            </div>
            {expandedTicket === t.id ? (
              <pre style={{ background: '#090909', padding: 12, borderRadius: 8, overflowX: 'auto', fontSize: 12 }}>
                {t.transcript || 'No transcript archived yet.'}
              </pre>
            ) : null}
          </div>
        ))}
      </section>

      <section className="card">
        <h3 style={{ marginTop: 0 }}>Moderation Cases ({moderation.length})</h3>
        {moderation.length === 0 ? <p className="muted">No moderation cases found.</p> : moderation.map((c) => (
          <div key={c.id} style={{ borderTop: '1px solid var(--border)', padding: '10px 0', display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <span className="pill">{c.type}</span> <strong>Target: {c.targetId || 'Channel'}</strong>
              <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                Mod: {c.moderatorId} · {c.reason} · {formatDateTime(c.createdAt)}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busyKey === `moderation:${c.id}`}
                onClick={() => {
                  const newReason = window.prompt('Edit moderation reason:', c.reason || '');
                  if (newReason !== null && newReason.trim()) {
                    patchDoc('moderation', c.id, { reason: newReason.trim() }, `Updated case ${c.id} reason.`);
                  }
                }}
              >
                Edit Reason
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busyKey === `moderation:${c.id}`}
                onClick={() => {
                  if (window.confirm(`Delete moderation case ${c.id}${c.type === 'timeout' ? ' and clear any active Discord timeout' : ''}?`)) {
                    patchDoc('moderation', c.id, { deleteCase: true, clearDiscordTimeout: c.type === 'timeout' }, `Removed moderation case ${c.id}.`);
                  }
                }}
              >
                Revoke / Delete
              </button>
            </div>
          </div>
        ))}
      </section>

      <section className="card">
        <h3 style={{ marginTop: 0 }}>Suggestions ({suggestions.length}) & Polls ({polls.length})</h3>
        {suggestions.map((s) => (
          <div key={s.id} style={{ borderTop: '1px solid var(--border)', padding: '10px 0', display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <div>
              <span className="pill">{s.status}</span> <strong>{s.authorName || s.authorId}</strong>: {s.content}
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              {['open', 'approved', 'rejected'].map((st) => (
                <button key={st} type="button" className="btn btn-secondary btn-sm" onClick={() => patchDoc('suggestions', s.id, { status: st }, `Suggestion ${s.id} -> ${st}`)}>
                  {st}
                </button>
              ))}
            </div>
          </div>
        ))}
        {polls.map((p) => (
          <div key={p.id} style={{ borderTop: '1px solid var(--border)', padding: '10px 0', display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <div>
              <span className="pill">{p.status}</span> <strong>Poll:</strong> {p.question}
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => patchDoc('polls', p.id, { status: p.status === 'active' ? 'closed' : 'active' }, `Poll ${p.id} updated.`)}
            >
              {p.status === 'active' ? 'Close Poll' : 'Reopen Poll'}
            </button>
          </div>
        ))}
      </section>
    </div>
  );
}
