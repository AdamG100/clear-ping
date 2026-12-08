import { NextRequest, NextResponse } from 'next/server';
import { initializeServer } from '@/lib/init';
import { receivePing, type HeartbeatEvent } from '@/lib/heartbeat/ping';
import { clientAddress } from '@/lib/security/http';

/**
 * GET or POST /api/heartbeat/<token>          the job ran
 *                          /<token>/start     the job is starting
 *                          /<token>/fail      the job failed
 *
 * Open to anyone who has the token and to no one else: there is no session
 * here (see routeKind in security/access.ts), and nothing else under /api is
 * opened by it. Whatever is wrong with a request, the answer is the same
 * "Not found". See lib/heartbeat/ping.ts.
 */
async function handle(request: NextRequest, { params }: { params: Promise<{ token: string; action?: string[] }> }) {
  const { token, action } = await params;
  const event: HeartbeatEvent | null = !action || action.length === 0 ? 'ping' : action.length === 1 && (action[0] === 'start' || action[0] === 'fail') ? action[0] : null;

  try {
    await initializeServer();
    const answer = event ? await receivePing(token, event, clientAddress(request)) : { status: 404 as const, body: 'Not found' };
    return new NextResponse(answer.body, {
      status: answer.status,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...(answer.retryAfter ? { 'Retry-After': String(answer.retryAfter) } : {}) },
    });
  } catch (error) {
    console.error('Error taking a heartbeat:', error);
    return new NextResponse('Failed', { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}

export const GET = handle;
export const POST = handle;
