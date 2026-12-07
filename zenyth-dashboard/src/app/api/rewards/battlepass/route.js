import { NextResponse } from 'next/server';
import { guardMemberRequest } from '../../../../lib/member-guard';
import { claimWebBattlePassReward, getWebBattlePassOverview } from '../../../../lib/rewards-server';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const { errorResponse, user, env } = await guardMemberRequest(request, 'api:rewards:bp:get', { limit: 60 });
  if (errorResponse) return errorResponse;

  try {
    const view = await getWebBattlePassOverview(env.guildId, user.discordId, 'season_1');
    return NextResponse.json(view);
  } catch (err) {
    console.error('[api/rewards/battlepass] GET error:', err.message);
    return NextResponse.json({ error: 'Failed to load Battle Pass' }, { status: 500 });
  }
}

export async function POST(request) {
  const { errorResponse, user, env } = await guardMemberRequest(request, 'api:rewards:bp:post', {
    requireOrigin: true,
    limit: 30
  });
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json().catch(() => ({}));
    const level = Number(body?.level);
    const track = String(body?.track || 'free');
    const seasonId = String(body?.seasonId || 'season_1');

    const res = await claimWebBattlePassReward(env.guildId, user.discordId, level, track, seasonId);
    if (!res.claimed) {
      return NextResponse.json(res, { status: 400 });
    }
    return NextResponse.json(res);
  } catch (err) {
    console.error('[api/rewards/battlepass] POST error:', err.message);
    return NextResponse.json({ error: 'Failed to claim Battle Pass reward' }, { status: 500 });
  }
}
