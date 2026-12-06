import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getDashboardServerEnv } from '../../../../lib/env';
import { revokeServerSession } from '../../../../lib/auth';
import { verifySameOrigin } from '../../../../lib/security';

export const dynamic = 'force-dynamic';

export async function POST(request) {
  let env;
  try {
    env = getDashboardServerEnv();
  } catch {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  if (!verifySameOrigin(request, [env.redirectOrigin])) {
    return NextResponse.json({ error: 'Invalid request origin' }, { status: 403 });
  }

  const jar = await cookies();
  const rawToken = jar.get(env.sessionCookieName)?.value;
  if (rawToken) {
    await revokeServerSession(env.guildId, rawToken);
  }

  const prefersJson = (request.headers.get('accept') || '').includes('application/json');
  const response = prefersJson
    ? NextResponse.json({ ok: true })
    : NextResponse.redirect(new URL('/login?logged_out=1', request.url), 303);

  response.cookies.delete({ name: env.sessionCookieName, path: '/' });
  return response;
}
