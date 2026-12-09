import { NextRequest, NextResponse } from 'next/server';
import { initializeServer } from '@/lib/init';
import { readSndsKey, hasSndsKey, setSndsKey } from '@/lib/blacklists/store';
import { sndsCache } from '@/lib/blacklists/snds';
import { actorFor } from '@/lib/security/access';
import { requireAdmin } from '@/lib/security/http';
import { recordActivity } from '@/lib/security/store';

/**
 * Settings → Blacklists: the one Microsoft SNDS key for the dashboard. Anyone
 * who can open the dashboard reads whether there is one (the add-monitor form
 * says what it will leave out without); only an admin sets or removes it. The
 * key is only ever written: it is never sent back.
 */

/** GET /api/blacklists/snds - Whether a key is set */
export async function GET() {
  try {
    await initializeServer();
    return NextResponse.json({ configured: await hasSndsKey() });
  } catch (error) {
    console.error('Error reading the SNDS settings:', error);
    return NextResponse.json({ error: 'Failed to read the Microsoft SNDS settings' }, { status: 500 });
  }
}

/**
 * PUT /api/blacklists/snds - Set the key, or take it away
 * Body: { key: string } or { remove: true }
 */
export async function PUT(request: NextRequest) {
  const user = await requireAdmin(request);
  if (user instanceof NextResponse) return user;

  try {
    await initializeServer();
    const body = (await request.json().catch(() => null)) as { key?: unknown; remove?: unknown } | null;
    const { actor, via } = await actorFor(request);
    if (body?.remove === true) {
      await setSndsKey(null);
      sndsCache().clear();
      await recordActivity(actor, via, 'blacklists.snds', 'removed the key');
      return NextResponse.json({ configured: false });
    }
    const key = readSndsKey(body?.key);
    if (!key.ok) return NextResponse.json({ error: key.error }, { status: 400 });
    await setSndsKey(key.key);
    sndsCache().clear();
    await recordActivity(actor, via, 'blacklists.snds', 'set the key');
    return NextResponse.json({ configured: true });
  } catch (error) {
    console.error('Error saving the SNDS settings:', error);
    return NextResponse.json({ error: 'Failed to save the Microsoft SNDS settings' }, { status: 500 });
  }
}
