import { NextRequest, NextResponse } from 'next/server';
import { checkNotifyUrls } from '@/lib/alerts/apprise';
import { parseNotifyUrls, restoreRedacted } from '@/lib/alerts/delivery';
import { allUrlsOf } from '@/lib/alerts/actions';
import { getAlert, sendTestAlert } from '@/lib/alerts/store';
import { initializeServer } from '@/lib/init';
import { eitherNames } from '@/lib/targets/monitor-names';
import { ALERT_METRIC_LABELS, type Alert, type AlertMetric } from '@/types/probe';

/**
 * POST /api/alerts/test - Send notification URLs a sample message before the alert is saved
 * Body: { notifyUrls: string[], alertId?, metric?, threshold? }
 *
 * The same sample as POST /api/alerts/:alertId/test, to the URLs as they were
 * typed. When an alert is being edited the page may only have been shown its
 * URLs redacted, so `alertId` names the alert they are restored from.
 * Authorised as creating an alert is.
 */
async function handlePOST(request: NextRequest) {
  try {
    await initializeServer();

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const urls = parseNotifyUrls(body?.notifyUrls);
    if (!urls) return NextResponse.json({ error: 'Each notification URL must be an Apprise URL, such as discord://… or mailto://…' }, { status: 400 });

    const existing = typeof body?.alertId === 'string' ? await getAlert(body.alertId) : null;
    const known = existing ? [...new Set([...existing.notifyUrls, ...allUrlsOf(existing.actions ?? [])])] : [];
    const sendTo = restoreRedacted(urls, known);
    if (sendTo.length === 0) return NextResponse.json({ error: 'Add a notification URL to test' }, { status: 400 });

    const usable = await checkNotifyUrls(sendTo);
    if (!usable.ok) return NextResponse.json({ error: usable.detail }, { status: 400 });

    const metric: AlertMetric = typeof body?.metric === 'string' && body.metric in ALERT_METRIC_LABELS ? (body.metric as AlertMetric) : 'unreachable';
    const threshold = typeof body?.threshold === 'number' && Number.isFinite(body.threshold) && body.threshold >= 0 ? body.threshold : 0;
    const sample = {
      id: 'test',
      enabled: true,
      createdAt: new Date(),
      targets: [],
      name: '',
      metric,
      threshold,
      consecutiveProbes: 1,
      notifyUrls: sendTo,
      actions: [{ type: 'notify', urls: sendTo }],
      traceOnFire: false,
      traceCooldownMinutes: 15,
      traceKeepCount: 10,
      traceKeepDays: 30,
    } as Alert;

    const result = await sendTestAlert(sample);
    // The request to this API worked either way; `ok` says whether the delivery did.
    return NextResponse.json(result);
  } catch (error) {
    console.error('Error sending test alert:', error);
    return NextResponse.json({ error: 'Failed to send test alert' }, { status: 500 });
  }
}

// Either name for a monitor in, both out (see monitor-names.ts).
export const POST = eitherNames(handlePOST)
