import { NextRequest, NextResponse } from 'next/server';
import { initializeServer } from '@/lib/init';
import { getSndsKey, readSndsKey } from '@/lib/blacklists/store';
import { testSndsKey } from '@/lib/blacklists/snds';
import { requireAdmin } from '@/lib/security/http';

/**
 * POST /api/blacklists/snds/test - Fetch the IP status feed with a key and say what it holds
 * Body: { key?: string }: the key typed, or the one saved when none is given.
 *
 * Admins only. Nothing is saved. Answers { ok: true, ranges, addresses } or
 * { ok: false, why }; the key is never in either.
 */
export async function POST(request: NextRequest) {
  const user = await requireAdmin(request);
  if (user instanceof NextResponse) return user;

  try {
    await initializeServer();
    const body = (await request.json().catch(() => null)) as { key?: unknown } | null;
    let key: string | null;
    if (typeof body?.key === 'string' && body.key.trim()) {
      const typed = readSndsKey(body.key);
      if (!typed.ok) return NextResponse.json({ ok: false, why: typed.error });
      key = typed.key;
    } else {
      key = await getSndsKey();
    }
    if (!key) return NextResponse.json({ ok: false, why: 'No key is set: paste one first' });
    return NextResponse.json(await testSndsKey(key));
  } catch (error) {
    console.error('Error testing the SNDS key:', error instanceof Error ? error.name : 'unknown');
    return NextResponse.json({ ok: false, why: 'The test could not be run' });
  }
}
