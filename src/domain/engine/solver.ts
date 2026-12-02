import { covers, gridStarts, intersect, overlaps, subtract, type Interval } from "./intervals";

/**
 * Batch allocation solver (constraint satisfaction + optimisation).
 *
 * Problem: place a set of appointment requests (e.g. the waiting list) into the clinic's free time.
 * Each request needs one professional from its candidate set, a start time inside its window, and
 * optionally a room. Hard constraints:
 *   C1  a professional is never double-booked (with existing bookings or other placements),
 *   C2  a room is never double-booked,
 *   C3  a patient is never double-booked,
 *   C4  every placement lies inside the professional's working time and the request's window.
 * Objective: maximise the total priority of placed requests (requests that cannot be placed stay on
 * the waiting list).
 *
 * Method: depth-first branch and bound.
 *   - Variables are requests; the domain of a request is its list of candidates (professional,
 *     room, start), generated from the static calendars (C4 and existing bookings already applied).
 *   - Each level chooses the unassigned request with the fewest still-consistent candidates
 *     (dynamic "minimum remaining values"), tie-broken by priority; it tries its candidates
 *     earliest-first and finally the "leave unplaced" branch.
 *   - Forward checking: a candidate is consistent if it does not overlap any placement on the same
 *     professional, room or patient (C1–C3).
 *   - Bound: current objective + priorities of the remaining requests that still have at least one
 *     consistent candidate. A branch is pruned when the bound cannot beat the best solution found.
 * The search is exact over the generated candidate domains when it finishes within `nodeLimit`
 * (`optimal: true`); otherwise it returns the best solution found so far.
 */

export interface AllocationRequest {
  id: string;
  patientId: string;
  durationMinutes: number;
  window: Interval;
  /** Optional extra restriction, e.g. the patient's preferred hours on each day. */
  allowed?: Interval[];
  candidateProfessionalIds: string[];
  requiresRoom: boolean;
  /** Positive weight; higher is more important. */
  priority: number;
  /** Existing bookings of the patient. */
  patientBusy: Interval[];
}

export interface AllocationProblem {
  requests: AllocationRequest[];
  /** Free time per professional (working time minus existing bookings). */
  professionals: { id: string; free: Interval[] }[];
  /** Free time per room (horizon minus existing bookings). */
  rooms: { id: string; free: Interval[] }[];
  granularity: number;
  /** Cap on candidates generated per request (earliest first). */
  maxCandidatesPerRequest?: number;
  /** Cap on explored search nodes. */
  nodeLimit?: number;
}

export interface Candidate {
  professionalId: string;
  roomId: string | null;
  start: number;
  end: number;
}

export interface Assignment extends Candidate {
  requestId: string;
}

export interface AllocationResult {
  assignments: Assignment[];
  unassigned: { requestId: string; reason: "NO_CANDIDATES" | "CONFLICTS" }[];
  objective: number;
  /** True when the search space was exhausted, i.e. the objective is provably optimal. */
  optimal: boolean;
  nodesExplored: number;
}

/** Candidate domain of one request (C4 + existing bookings), earliest first. */
export function generateCandidates(
  request: AllocationRequest,
  problem: Pick<AllocationProblem, "professionals" | "rooms" | "granularity">,
  cap: number,
): Candidate[] {
  const out: Candidate[] = [];
  for (const pro of problem.professionals) {
    if (!request.candidateProfessionalIds.includes(pro.id)) continue;
    let free = intersect(subtract(pro.free, request.patientBusy), [request.window]);
    if (request.allowed) free = intersect(free, request.allowed);
    for (const start of gridStarts(free, request.durationMinutes, problem.granularity)) {
      const end = start + request.durationMinutes;
      if (!request.requiresRoom) {
        out.push({ professionalId: pro.id, roomId: null, start, end });
        continue;
      }
      for (const room of problem.rooms) {
        if (covers(room.free, start, end)) out.push({ professionalId: pro.id, roomId: room.id, start, end });
      }
    }
  }
  out.sort((a, b) => a.start - b.start || a.professionalId.localeCompare(b.professionalId) || (a.roomId ?? "").localeCompare(b.roomId ?? ""));
  return spread(out, cap);
}

/**
 * Keeps at most `cap` candidates while preserving variety: take candidates earliest-first, but no
 * more than ⌈cap / professionals⌉ per professional in the first pass, so one early professional does
 * not crowd out all others.
 */
function spread(candidates: Candidate[], cap: number): Candidate[] {
  if (candidates.length <= cap) return candidates;
  const pros = new Set(candidates.map((c) => c.professionalId)).size;
  const perPro = Math.max(1, Math.ceil(cap / pros));
  const counts = new Map<string, number>();
  const picked: Candidate[] = [];
  const rest: Candidate[] = [];
  for (const c of candidates) {
    const n = counts.get(c.professionalId) ?? 0;
    if (n < perPro && picked.length < cap) {
      picked.push(c);
      counts.set(c.professionalId, n + 1);
    } else rest.push(c);
  }
  for (const c of rest) {
    if (picked.length >= cap) break;
    picked.push(c);
  }
  return picked.sort((a, b) => a.start - b.start);
}

export function isConsistent(candidate: Candidate, patientId: string, placed: readonly (Assignment & { patientId: string })[]): boolean {
  for (const p of placed) {
    if (!overlaps(p, candidate)) continue;
    if (p.professionalId === candidate.professionalId) return false; // C1
    if (candidate.roomId !== null && p.roomId === candidate.roomId) return false; // C2
    if (p.patientId === patientId) return false; // C3
  }
  return true;
}

export function solveAllocation(problem: AllocationProblem): AllocationResult {
  const cap = problem.maxCandidatesPerRequest ?? 60;
  const nodeLimit = problem.nodeLimit ?? 200_000;
  const requests = problem.requests.filter((r) => r.priority > 0);
  const domains = new Map(requests.map((r) => [r.id, generateCandidates(r, problem, cap)]));

  const placed: (Assignment & { patientId: string })[] = [];
  let best: Assignment[] = [];
  let bestObjective = -1;
  let nodes = 0;
  let exhausted = true;

  const consistentCount = (r: AllocationRequest) => {
    let n = 0;
    for (const c of domains.get(r.id)!) if (isConsistent(c, r.patientId, placed)) n++;
    return n;
  };

  const search = (remaining: AllocationRequest[], objective: number) => {
    if (++nodes > nodeLimit) {
      exhausted = false;
      return;
    }
    // Bound: only requests that can still be placed can add to the objective.
    let bound = objective;
    let next: AllocationRequest | null = null;
    let nextCount = Infinity;
    for (const r of remaining) {
      const n = consistentCount(r);
      if (n > 0) bound += r.priority;
      // MRV among placeable requests; higher priority first on ties.
      if (n > 0 && (n < nextCount || (n === nextCount && r.priority > next!.priority))) {
        next = r;
        nextCount = n;
      }
    }
    if (objective > bestObjective) {
      bestObjective = objective;
      best = placed.map(({ patientId: _p, ...a }) => a);
    }
    if (!next || bound <= bestObjective) return; // nothing placeable left, or cannot improve

    const rest = remaining.filter((r) => r !== next);
    for (const c of domains.get(next.id)!) {
      if (!isConsistent(c, next.patientId, placed)) continue;
      placed.push({ ...c, requestId: next.id, patientId: next.patientId });
      search(rest, objective + next.priority);
      placed.pop();
      if (!exhausted) return;
    }
    // Branch: leave `next` unplaced.
    search(rest, objective);
  };

  search(requests, 0);

  const assignedIds = new Set(best.map((a) => a.requestId));
  return {
    assignments: best.sort((a, b) => a.start - b.start),
    unassigned: problem.requests
      .filter((r) => !assignedIds.has(r.id))
      .map((r) => ({ requestId: r.id, reason: (domains.get(r.id)?.length ?? 0) === 0 ? "NO_CANDIDATES" : "CONFLICTS" })),
    objective: Math.max(0, bestObjective),
    optimal: exhausted,
    nodesExplored: nodes,
  };
}
