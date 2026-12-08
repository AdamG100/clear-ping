import { NextRequest, NextResponse } from 'next/server';
import { getTargetById } from '@/lib/db/database';
import { getHeartbeat, regenerateHeartbeatToken } from '@/lib/heartbeat/store';
import { actorFor, mayChange } from '@/lib/security/access';
import { recordActivity } from '@/lib/security/store';

/**
 * GET  /api/targets/<id>/heartbeat   the token of a cron job monitor, and when it last reported in
 * POST /api/targets/<id>/heartbeat   a new token; the old one stops working at once
 *
 * The token is the whole of what a job needs to be heard, so it goes only to
 * whoever may change the monitor: not a viewer, not a key that only reads, and
 * not anyone who is not signed in.
 */
const NO_STORE = { 'Cache-Control': 'no-store' };

async function editor(request: NextRequest) {
  const { actor, via } = await actorFor(request);
  return mayChange(actor) ? { actor, via } : null;
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const target = await getTargetById(id);
    if (!target || target.probeType !== 'heartbeat') return NextResponse.json({ error: 'Monitor not found' }, { status: 404 });
    if (!(await editor(request))) return NextResponse.json({ error: 'Only someone who may change the monitor can see its URL' }, { status: 403 });

    const heartbeat = await getHeartbeat(id);
    return NextResponse.json({ token: heartbeat.token, lastPingAt: heartbeat.lastPingAt }, { headers: NO_STORE });
  } catch (error) {
    console.error('Error reading a cron job URL:', error);
    return NextResponse.json({ error: 'Failed to read the cron job URL' }, { status: 500 });
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const target = await getTargetById(id);
    if (!target || target.probeType !== 'heartbeat') return NextResponse.json({ error: 'Monitor not found' }, { status: 404 });
    const who = await editor(request);
    if (!who) return NextResponse.json({ error: 'Only someone who may change the monitor can make a new URL' }, { status: 403 });

    const token = await regenerateHeartbeatToken(id);
    await recordActivity(who.actor, who.via, 'target.change', `${target.name}: new cron job URL`);
    return NextResponse.json({ token }, { headers: NO_STORE });
  } catch (error) {
    console.error('Error renewing a cron job URL:', error);
    return NextResponse.json({ error: 'Failed to make a new URL' }, { status: 500 });
  }
}
