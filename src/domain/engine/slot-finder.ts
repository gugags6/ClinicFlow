import { covers, gridStarts, intersect, subtract, totalLength, type Interval } from "./intervals";

/**
 * Slot finder: enumerates every feasible (professional, room, start) for one appointment request
 * and ranks them. A slot is feasible when, for its whole duration,
 *   - the professional is working and not booked,
 *   - the patient is not booked,
 *   - the room (if one is required) is free,
 *   - it lies inside the search window and not before `notBefore`.
 */

export interface ProfessionalCalendar {
  id: string;
  /** Working time over the horizon (absolute minutes). */
  working: Interval[];
  /** Active bookings over the horizon. */
  busy: Interval[];
}

export interface RoomCalendar {
  id: string;
  busy: Interval[];
}

export interface SlotQuery {
  durationMinutes: number;
  window: Interval;
  /** Earliest allowed start (usually "now"). */
  notBefore: number;
  patientBusy: Interval[];
  requiresRoom: boolean;
  granularity: number;
  /** Optional preferred local time-of-day window, scored rather than enforced. */
  preferred?: { startMinuteOfDay: number; endMinuteOfDay: number };
  limit: number;
}

export interface SlotContext {
  professionals: ProfessionalCalendar[];
  rooms: RoomCalendar[];
  /** Maps an absolute minute to minutes since local midnight (clinic timezone). */
  localMinuteOfDay: (absoluteMinute: number) => number;
}

export interface SlotCandidate {
  professionalId: string;
  roomId: string | null;
  start: number;
  end: number;
  /** Lower is better. */
  score: number;
}

/** Free time of a professional for a given patient: working − own bookings − patient bookings. */
export function professionalFreeTime(pro: ProfessionalCalendar, patientBusy: Interval[], window: Interval): Interval[] {
  return intersect(subtract(pro.working, [...pro.busy, ...patientBusy]), [window]);
}

export function findSlots(query: SlotQuery, ctx: SlotContext): SlotCandidate[] {
  const window = { start: Math.max(query.window.start, query.notBefore), end: query.window.end };
  if (window.end - window.start < query.durationMinutes) return [];

  const roomFree = ctx.rooms.map((r) => ({ id: r.id, free: subtract([window], r.busy) }));
  const candidates: SlotCandidate[] = [];

  for (const pro of ctx.professionals) {
    const free = professionalFreeTime(pro, query.patientBusy, window);
    // Load balancing: prefer professionals with fewer booked minutes over the loaded horizon.
    const load = totalLength(pro.busy);
    for (const start of gridStarts(free, query.durationMinutes, query.granularity)) {
      const end = start + query.durationMinutes;
      let roomId: string | null = null;
      if (query.requiresRoom) {
        const room = roomFree.find((r) => covers(r.free, start, end));
        if (!room) continue;
        roomId = room.id;
      }
      candidates.push({ professionalId: pro.id, roomId, start, end, score: score(query, ctx, start, load) });
    }
  }

  return candidates
    .sort((a, b) => a.score - b.score || a.start - b.start || a.professionalId.localeCompare(b.professionalId))
    .slice(0, query.limit);
}

/**
 * Ranking: earliest first (1 point per hour from the window start), a 48-point penalty outside the
 * preferred time of day (≈ "two days later but at the preferred time is as good"), and a small
 * tie-breaker towards less-loaded professionals.
 */
function score(query: SlotQuery, ctx: SlotContext, start: number, load: number): number {
  let value = (start - query.window.start) / 60;
  if (query.preferred) {
    const minute = ctx.localMinuteOfDay(start);
    const end = minute + query.durationMinutes;
    if (minute < query.preferred.startMinuteOfDay || end > query.preferred.endMinuteOfDay) value += 48;
  }
  return value + load / 6000;
}
