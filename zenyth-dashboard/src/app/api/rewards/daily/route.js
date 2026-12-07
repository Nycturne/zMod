import { NextResponse } from 'next/server';
import { guardMemberRequest } from '../../../../lib/member-guard';
import { claimWebDailyReward } from '../../../../lib/rewards-server';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  const { errorResponse, user, env } = await guardMemberRequest(request, 'api:rewards:daily', {
    requireOrigin: true,
    limit: 20
  });
  if (errorResponse) return errorResponse;

  try {
    const res = await claimWebDailyReward(env.guildId, user.discordId);
    if (!res.claimed) {
      const status = res.reason === 'already_claimed' ? 409 : 400;
      return NextResponse.json(res, { status });
    }
    return NextResponse.json(res);
  } catch (err) {
    console.error('[api/rewards/daily] Error:', err.message);
    return NextResponse.json({ error: 'Failed to claim daily reward' }, { status: 500 });
  }
}
