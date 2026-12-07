import { NextResponse } from 'next/server';
import { guardMemberRequest } from '../../../../lib/member-guard';
import { getMemberRewardsOverview } from '../../../../lib/rewards-server';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const { errorResponse, user, env } = await guardMemberRequest(request, 'api:rewards:overview', { limit: 60 });
  if (errorResponse) return errorResponse;

  try {
    const overview = await getMemberRewardsOverview(env.guildId, user.discordId);
    if (!overview) {
      return NextResponse.json({ error: 'Member profile not found' }, { status: 404 });
    }
    return NextResponse.json(overview);
  } catch (err) {
    console.error('[api/rewards/overview] Error:', err.message);
    return NextResponse.json({ error: 'Failed to load rewards overview' }, { status: 500 });
  }
}
