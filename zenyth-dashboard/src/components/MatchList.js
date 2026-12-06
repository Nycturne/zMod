'use client';

import { formatDateTime } from '../lib/formatters';

export default function MatchList({ matches, viewerId = null }) {
  if (!matches || matches.length === 0) {
    return <p className="muted">No recorded matches found.</p>;
  }

  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Outcome</th>
            <th>Matchup</th>
            <th>ELO Delta</th>
            <th>Points</th>
            <th>Date</th>
          </tr>
        </thead>
        <tbody>
          {matches.map((m) => {
            const p1 = m.player1;
            const p2 = m.player2;
            const viewerIsP1 = viewerId && p1.discordId === viewerId;
            const viewerIsP2 = viewerId && p2.discordId === viewerId;

            let outcomeLabel = 'Completed';
            if (m.outcome === 'draw') {
              outcomeLabel = 'Draw';
            } else if (viewerId && (viewerIsP1 || viewerIsP2)) {
              outcomeLabel = m.winnerId === viewerId ? 'Victory' : 'Defeat';
            } else if (m.winnerId) {
              const winnerName = m.winnerId === p1.discordId
                ? p1.globalName || p1.username
                : p2.globalName || p2.username;
              outcomeLabel = `${winnerName} Won`;
            }

            const deltaValue = viewerId && (viewerIsP1 || viewerIsP2)
              ? m.eloChanges?.[viewerId] ?? 0
              : m.eloChanges?.[p1.discordId] ?? 0;
            const deltaText = deltaValue >= 0 ? `+${deltaValue}` : String(deltaValue);

            const ptsValue = viewerId && (viewerIsP1 || viewerIsP2)
              ? m.pointsAwarded?.[viewerId] ?? 0
              : m.pointsAwarded?.[p1.discordId] ?? 0;

            return (
              <tr key={m.id}>
                <td>
                  <span className="pill">{outcomeLabel}</span>
                </td>
                <td>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <img
                      className="avatar avatar-sm"
                      src={p1.avatarUrl}
                      alt={p1.username}
                    />
                    <span>{p1.globalName || p1.username}</span>
                    <span className="muted">vs</span>
                    <img
                      className="avatar avatar-sm"
                      src={p2.avatarUrl}
                      alt={p2.username}
                    />
                    <span>{p2.globalName || p2.username}</span>
                  </div>
                </td>
                <td>{deltaText}</td>
                <td>+{ptsValue}</td>
                <td className="muted">{formatDateTime(m.createdAt)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
