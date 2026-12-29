import { NextRequest, NextResponse } from 'next/server';
import { retention } from '@/lib/db/retention';
import { initializeServer } from '@/lib/init';
import { describePrivacyChange, getPrivacySettings, parsePrivacySettings, savePrivacySettings, type PrivacySettings } from '@/lib/privacy/settings';
import { actorFor, identify } from '@/lib/security/access';
import { requireAdmin } from '@/lib/security/http';
import { canChange } from '@/lib/security/roles';
import { recordActivity } from '@/lib/security/store';

/**
 * Settings → Privacy. Anyone who can open the dashboard reads whether
 * addresses are hidden from them, since every page needs to know; only an
 * admin changes the settings.
 */

/** Whether whoever asked sees addresses hidden: everyone, or anyone who may only look. */
async function hiddenFor(request: NextRequest, settings: PrivacySettings): Promise<boolean> {
  if (settings.hideAddresses === 'everyone') return true;
  if (settings.hideAddresses === 'off') return false;
  const { actor } = await identify(request);
  return !(actor?.kind === 'user' && canChange(actor.role));
}

async function answer(request: NextRequest, settings: PrivacySettings) {
  const kept = retention();
  return NextResponse.json({
    settings,
    hideAddresses: await hiddenFor(request, settings),
    // Set where ClearPing runs, not here: shown so the page can say how long readings are kept.
    readingsKeptDays: kept.readings,
    // How far back hourly summaries go after that: null for good, and left out when there are none.
    summariesKeptDays: kept.summaries,
  });
}

/** GET /api/privacy - The settings, and whether addresses are hidden from whoever asked */
export async function GET(request: NextRequest) {
  try {
    await initializeServer();
    return answer(request, await getPrivacySettings());
  } catch (error) {
    console.error('Error reading the privacy settings:', error);
    return NextResponse.json({ error: 'Failed to read the privacy settings' }, { status: 500 });
  }
}

/**
 * PUT /api/privacy - Change them
 * Body: { hideAddresses, hideFromAssistants, recordSignInAddresses, keepActivityDays, checkForUpdates, lookUpNetworks }
 */
export async function PUT(request: NextRequest) {
  const user = await requireAdmin(request);
  if (user instanceof NextResponse) return user;

  try {
    await initializeServer();
    const parsed = parsePrivacySettings(await request.json().catch(() => null));
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

    const before = await getPrivacySettings();
    const saved = await savePrivacySettings(parsed.settings);
    const changes = describePrivacyChange(before, saved);
    // Saving what is already saved changes nothing, so it is not recorded.
    if (changes) {
      const { actor, via } = await actorFor(request);
      await recordActivity(actor, via, 'privacy.settings', changes);
    }
    return answer(request, saved);
  } catch (error) {
    console.error('Error saving the privacy settings:', error);
    return NextResponse.json({ error: 'Failed to save the privacy settings' }, { status: 500 });
  }
}
