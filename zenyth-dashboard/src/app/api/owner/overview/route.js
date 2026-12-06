import { NextResponse } from 'next/server';
import { guardOwnerRequest } from '../../../../lib/owner-guard';
import { getOwnerFullOverview } from '../../../../lib/owner-records';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const guard = await guardOwnerRequest(request, 'api:owner:overview', { limit: 60 });
  if (guard.errorResponse) return guard.errorResponse;

  try {
    const data = await getOwnerFullOverview(guard.env);
    return NextResponse.json(data);
  } catch (err) {
    console.error('[api/owner/overview] Error:', err.message);
    return NextResponse.json({ error: 'Failed to load owner overview' }, { status: 500 });
  }
}
