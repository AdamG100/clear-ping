import { NextRequest, NextResponse } from 'next/server';
import { getBlacklistReadings, getTargetById } from '@/lib/db/database';
import { HISTORY_DAYS, blacklistHistory } from '@/lib/probes/blacklist/history';

/**
 * GET /api/targets/<id>/blacklist   how many of a blacklist check's addresses each list had in each of the
 *                                   last 7 days, oldest first, for the lists that had any. Compact: one row of 7
 *                                   numbers for each list that had an address listed.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const target = await getTargetById(id);
    if (!target || target.probeType !== 'blacklist') return NextResponse.json({ error: 'Monitor not found' }, { status: 404 });
    const end = Date.now();
    const rows = await getBlacklistReadings(id, end - HISTORY_DAYS * 24 * 60 * 60 * 1000);
    return NextResponse.json(blacklistHistory(rows, end));
  } catch (error) {
    console.error('Error reading blacklist history:', error);
    return NextResponse.json({ error: 'Failed to read the history' }, { status: 500 });
  }
}
