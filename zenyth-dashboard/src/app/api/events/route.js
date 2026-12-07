import { NextResponse } from 'next/server';
import { guardMemberRequest } from '../../../lib/member-guard.js';
import { getGuildRefs } from '../../../lib/firebase-admin.js';
import { serializeTimestamp } from '../../../lib/formatters.js';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const { errorResponse, env } = await guardMemberRequest(request, 'api:events:list', { limit: 60 });
  if (errorResponse) return errorResponse;

  try {
    const refs = getGuildRefs(env.guildId);
    const snap = await refs.events.orderBy('startsAt', 'desc').limit(30).get();
    const events = snap.docs.map((doc) => {
      const d = doc.data();
      return {
        id: doc.id,
        title: d.title || 'Clan Event',
        description: d.description || '',
        hostId: d.hostId || null,
        status: d.status || 'scheduled',
        xpReward: Number(d.xpReward) || 0,
        maxParticipants: d.maxParticipants ?? null,
        registrationsCount: Array.isArray(d.registrations) ? d.registrations.length : 0,
        attendeesCount: Array.isArray(d.attendees) ? d.attendees.length : 0,
        startsAt: serializeTimestamp(d.startsAt),
        startedAt: serializeTimestamp(d.startedAt),
        completedAt: serializeTimestamp(d.completedAt)
      };
    });

    return NextResponse.json({ events });
  } catch (err) {
    console.error('[api/events] Error:', err.message);
    return NextResponse.json({ error: 'Failed to load clan events' }, { status: 500 });
  }
}
