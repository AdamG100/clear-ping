import { NextRequest, NextResponse } from 'next/server';
import { getTargetById } from '@/lib/db/database';
import { hasRdapService } from '@/lib/probes/domain/lookup';

/**
 * GET /api/targets/<id>/domain   whether the registry of a domain expiry monitor's top-level domain
 *                                answers RDAP, which is what decides if it can be looked up at all.
 * Says nothing that is not public: it is the same for anyone who asks about a given ending.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const target = await getTargetById(id);
    if (!target || target.probeType !== 'domainExpiry') return NextResponse.json({ error: 'Monitor not found' }, { status: 404 });
    return NextResponse.json(await hasRdapService(target.host));
  } catch (error) {
    console.error('Error checking a domain:', error);
    return NextResponse.json({ error: 'Failed to check the domain' }, { status: 500 });
  }
}
