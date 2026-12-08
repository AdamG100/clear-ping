import { NextRequest, NextResponse } from 'next/server';
import { deleteAlert, getAlert, parseAlertInput, updateAlert } from '@/lib/alerts/store';
import { trimAlertTraces } from '@/lib/traceroute/store';
import { checkNotifyUrls } from '@/lib/alerts/apprise';
import { initializeServer } from '@/lib/init';
import { allUrlsOf, legacyFieldsOf } from '@/lib/alerts/actions';
import { alertAsShown, mapActionUrls, restoreRedacted } from '@/lib/alerts/delivery';
import { actorFor, mayChange } from '@/lib/security/access';
import { recordActivity } from '@/lib/security/store';
import { eitherNames } from '@/lib/targets/monitor-names';

/**
 * PATCH /api/alerts/:alertId - Change an alert
 * Body: any of the fields an alert is created with, and `enabled`. `targetIds`
 * replaces the whole set of ticked targets.
 */
async function handlePATCH(request: NextRequest, { params }: { params: Promise<{ alertId: string }> }) {
  try {
    await initializeServer();

    const { alertId } = await params;
    const parsed = parseAlertInput(await request.json(), true);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

    if (Object.keys(parsed.input).length === 0) {
      return NextResponse.json({ error: 'No supported fields to update' }, { status: 400 });
    }

    // The page may only have been shown them redacted (see GET /api/alerts).
    if (parsed.input.notifyUrls || parsed.input.actions) {
      const existing = await getAlert(alertId);
      if (existing) {
        const known = [...new Set([...existing.notifyUrls, ...allUrlsOf(existing.actions ?? [])])];
        if (parsed.input.actions) {
          parsed.input.actions = mapActionUrls(parsed.input.actions, url => restoreRedacted([url], known)[0]);
          Object.assign(parsed.input, legacyFieldsOf(parsed.input.actions));
        } else if (parsed.input.notifyUrls) {
          parsed.input.notifyUrls = restoreRedacted(parsed.input.notifyUrls, known);
        }
      }
    }

    const usable = await checkNotifyUrls([...new Set([...(parsed.input.notifyUrls ?? []), ...allUrlsOf(parsed.input.actions ?? [])])]);
    if (!usable.ok) return NextResponse.json({ error: usable.detail }, { status: 400 });

    const alert = await updateAlert(alertId, parsed.input);
    if (!alert) return NextResponse.json({ error: 'Alert not found' }, { status: 404 });

    // A tighter keep-count or a shorter life takes effect now, not at the next
    // retention pass. Saving anything else leaves the routes alone.
    if (parsed.input.traceKeepCount !== undefined || parsed.input.traceKeepDays !== undefined) {
      await trimAlertTraces(alert.id, alert.traceKeepCount, alert.traceKeepDays);
    }

    const { actor, via } = await actorFor(request);
    await recordActivity(actor, via, 'alert.change', `${alert.name || `${alert.metric} alert`}: ${Object.keys(parsed.input).join(', ')}`);
    // As GET /api/alerts shows it: a change made by someone who may not see
    // the URLs (anyone, with sign-in off) must not be a way to read them.
    return NextResponse.json(alertAsShown(alert, mayChange(actor)));
  } catch (error) {
    console.error('Error updating alert:', error);
    return NextResponse.json({ error: 'Failed to update alert' }, { status: 500 });
  }
}

async function handleDELETE(request: NextRequest, { params }: { params: Promise<{ alertId: string }> }) {
  try {
    await initializeServer();

    const { alertId } = await params;
    const existing = await getAlert(alertId);
    if (!(await deleteAlert(alertId))) {
      return NextResponse.json({ error: 'Alert not found' }, { status: 404 });
    }

    const { actor, via } = await actorFor(request);
    await recordActivity(actor, via, 'alert.delete', existing?.name || (existing ? `${existing.metric} alert` : alertId));
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error deleting alert:', error);
    return NextResponse.json({ error: 'Failed to delete alert' }, { status: 500 });
  }
}

// Either name for a monitor in, both out (see monitor-names.ts).
export const PATCH = eitherNames(handlePATCH)
export const DELETE = eitherNames(handleDELETE)
