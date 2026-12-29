import { NextRequest, NextResponse } from 'next/server';
import { arrangeTree } from '@/lib/db/database';
import { initializeServer } from '@/lib/init';
import { getScheduler } from '@/lib/scheduler';
import { actorFor } from '@/lib/security/access';
import { recordActivity } from '@/lib/security/store';
import { MAX_GROUP_PATH_LENGTH, groupName, isWithinGroup, normalizeGroupPath } from '@/lib/targets/group-path';
import { eitherNames } from '@/lib/targets/monitor-names';

const MAX_ENTRIES = 5000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const validPath = (path: string) => path.length <= MAX_GROUP_PATH_LENGTH;
const validOrder = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 2 ** 31;

/**
 * PUT /api/groups/arrange - Save one drop on the Monitors page, all or nothing
 * Body: {
 *   groupMove?: { from: string, to: string },      a group moved, with everything under it
 *   movedMonitor?: { id: string, group: string },  a monitor moved to a group ('' for none)
 *   groupOrders?: { groupName: string, sortOrder: number }[],
 *   monitorOrders?: { id: string, sortOrder: number, group?: string }[]
 * }
 *
 * Paths are as they are after the move. A group moved where one of the same
 * name already is gives 409 and changes nothing.
 */
async function handlePUT(request: NextRequest) {
  try {
    await initializeServer();

    const body: unknown = await request.json();
    if (!isRecord(body)) return NextResponse.json({ error: 'Expected an object' }, { status: 400 });

    let groupMove: { from: string; to: string } | undefined;
    if (body.groupMove !== undefined) {
      const move = body.groupMove;
      if (!isRecord(move) || typeof move.from !== 'string' || typeof move.to !== 'string') {
        return NextResponse.json({ error: 'groupMove needs from and to' }, { status: 400 });
      }
      const from = normalizeGroupPath(move.from);
      const to = normalizeGroupPath(move.to);
      if (!from || !to || !validPath(to)) {
        return NextResponse.json({ error: 'Both the group and where it goes are required' }, { status: 400 });
      }
      if (from !== to && isWithinGroup(to, from)) {
        return NextResponse.json({ error: 'A group cannot be moved inside itself' }, { status: 400 });
      }
      if (groupName(from) !== groupName(to)) {
        return NextResponse.json({ error: 'A move keeps the group\'s name; rename it from its menu' }, { status: 400 });
      }
      groupMove = { from, to };
    }

    let movedMonitor: { id: string; group: string } | undefined;
    if (body.movedMonitor !== undefined) {
      const moved = body.movedMonitor;
      if (!isRecord(moved) || typeof moved.id !== 'string' || typeof moved.group !== 'string') {
        return NextResponse.json({ error: 'movedMonitor needs id and group' }, { status: 400 });
      }
      const group = normalizeGroupPath(moved.group);
      if (!validPath(group)) return NextResponse.json({ error: 'That group path is too long' }, { status: 400 });
      movedMonitor = { id: moved.id, group };
    }

    const groupOrders: { groupName: string; sortOrder: number }[] = [];
    if (body.groupOrders !== undefined) {
      if (!Array.isArray(body.groupOrders) || body.groupOrders.length > MAX_ENTRIES) {
        return NextResponse.json({ error: 'groupOrders is a list' }, { status: 400 });
      }
      for (const order of body.groupOrders) {
        if (!isRecord(order) || typeof order.groupName !== 'string' || !validOrder(order.sortOrder) || !validPath(order.groupName)) {
          return NextResponse.json({ error: 'Each group order needs a groupName and a sortOrder' }, { status: 400 });
        }
        groupOrders.push({ groupName: order.groupName, sortOrder: order.sortOrder });
      }
    }

    const monitorOrders: { id: string; sortOrder: number; group?: string }[] = [];
    if (body.monitorOrders !== undefined) {
      if (!Array.isArray(body.monitorOrders) || body.monitorOrders.length > MAX_ENTRIES) {
        return NextResponse.json({ error: 'monitorOrders is a list' }, { status: 400 });
      }
      for (const order of body.monitorOrders) {
        if (!isRecord(order) || typeof order.id !== 'string' || !validOrder(order.sortOrder) ||
            (order.group !== undefined && (typeof order.group !== 'string' || !validPath(order.group)))) {
          return NextResponse.json({ error: 'Each monitor order needs an id and a sortOrder' }, { status: 400 });
        }
        monitorOrders.push({ id: order.id, sortOrder: order.sortOrder, ...(order.group !== undefined ? { group: order.group } : {}) });
      }
    }

    const outcome = await arrangeTree({ groupMove, movedMonitor, groupOrders, monitorOrders });
    if (outcome === 'name-clash') {
      const name = groupMove ? groupName(groupMove.to) : '';
      return NextResponse.json({ error: `A group named ${name} is already there` }, { status: 409 });
    }

    // An alert names the group its target is in, and the prober holds its own
    // copy of each target.
    if (groupMove || movedMonitor) await getScheduler().reloadTargets();
    if (groupMove) {
      const { actor, via } = await actorFor(request);
      await recordActivity(actor, via, 'group.move', `${groupMove.from} → ${groupMove.to}`);
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error arranging groups:', error);
    return NextResponse.json({ error: 'Failed to save the arrangement' }, { status: 500 });
  }
}

export const PUT = eitherNames(handlePUT);
