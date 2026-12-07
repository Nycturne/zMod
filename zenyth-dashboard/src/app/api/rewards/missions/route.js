import { NextResponse } from 'next/server';
import { guardMemberRequest } from '../../../../lib/member-guard';
import { claimWebMissionReward, getMemberRewardsOverview } from '../../../../lib/rewards-server';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const { errorResponse, user, env } = await guardMemberRequest(request, 'api:rewards:missions:get', { limit: 60 });
  if (errorResponse) return errorResponse;

  try {
    const overview = await getMemberRewardsOverview(env.guildId, user.discordId);
    return NextResponse.json({ missions: overview?.missions || [] });
  } catch (err) {
    console.error('[api/rewards/missions] GET error:', err.message);
    return NextResponse.json({ error: 'Failed to load missions' }, { status: 500 });
  }
}

export async function POST(request) {
  const { errorResponse, user, env } = await guardMemberRequest(request, 'api:rewards:missions:claim', {
    requireOrigin: true,
    limit: 30
  });
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json().catch(() => ({}));
    const missionId = String(body?.missionId || '').trim();
    if (!missionId) {
      return NextResponse.json({ error: 'missionId is required' }, { status: 400 });
    }
    const res = await claimWebMissionReward(env.guildId, user.discordId, missionId);
    if (!res.claimed) {
      return NextResponse.json(res, { status: 400 });
    }
    return NextResponse.json(res);
  } catch (err) {
    console.error('[api/rewards/missions] POST error:', err.message);
    return NextResponse.json({ error: 'Failed to claim mission reward' }, { status: 500 });
  }
}
