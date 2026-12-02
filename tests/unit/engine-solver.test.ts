import { describe, expect, it } from "vitest";
import {
  generateCandidates,
  isConsistent,
  solveAllocation,
  type AllocationProblem,
  type AllocationRequest,
  type Assignment,
} from "@/domain/engine/solver";
import { overlaps } from "@/domain/engine/intervals";
import { seededRandom } from "../stress/random";

const I = (start: number, end: number) => ({ start, end });

const req = (over: Partial<AllocationRequest> & { id: string }): AllocationRequest => ({
  patientId: `patient-${over.id}`,
  durationMinutes: 30,
  window: I(0, 1440),
  candidateProfessionalIds: ["p1"],
  requiresRoom: false,
  priority: 1,
  patientBusy: [],
  ...over,
});

/** Checks every hard constraint of a solution. */
function assertFeasible(problem: AllocationProblem, assignments: Assignment[]) {
  const byId = new Map(problem.requests.map((r) => [r.id, r]));
  const ids = assignments.map((a) => a.requestId);
  expect(new Set(ids).size).toBe(ids.length);
  for (const a of assignments) {
    const r = byId.get(a.requestId)!;
    const pro = problem.professionals.find((p) => p.id === a.professionalId)!;
    expect(r.candidateProfessionalIds).toContain(a.professionalId);
    expect(a.end - a.start).toBe(r.durationMinutes);
    expect(a.start >= r.window.start && a.end <= r.window.end).toBe(true);
    expect(pro.free.some((f) => f.start <= a.start && a.end <= f.end)).toBe(true);
    expect(r.patientBusy.some((b) => overlaps(b, a))).toBe(false);
    if (r.requiresRoom) {
      const room = problem.rooms.find((x) => x.id === a.roomId)!;
      expect(room.free.some((f) => f.start <= a.start && a.end <= f.end)).toBe(true);
    }
    for (const b of assignments) {
      if (a === b || !overlaps(a, b)) continue;
      expect(a.professionalId).not.toBe(b.professionalId);
      if (a.roomId) expect(a.roomId).not.toBe(b.roomId);
      expect(byId.get(a.requestId)!.patientId).not.toBe(byId.get(b.requestId)!.patientId);
    }
  }
}

/** Exhaustive reference: tries every combination of (candidate | unplaced) per request. */
function bruteForceOptimum(problem: AllocationProblem): number {
  const cap = problem.maxCandidatesPerRequest ?? 60;
  const domains = problem.requests.map((r) => generateCandidates(r, problem, cap));
  let best = 0;
  const placed: (Assignment & { patientId: string })[] = [];
  const go = (i: number, value: number) => {
    if (i === problem.requests.length) {
      best = Math.max(best, value);
      return;
    }
    const r = problem.requests[i]!;
    for (const c of domains[i]!) {
      if (!isConsistent(c, r.patientId, placed)) continue;
      placed.push({ ...c, requestId: r.id, patientId: r.patientId });
      go(i + 1, value + r.priority);
      placed.pop();
    }
    go(i + 1, value);
  };
  go(0, 0);
  return best;
}

describe("allocation solver — reference instances", () => {
  it("packs three requests into a 90-minute window of one professional", () => {
    const problem: AllocationProblem = {
      requests: [req({ id: "a" }), req({ id: "b" }), req({ id: "c" })],
      professionals: [{ id: "p1", free: [I(540, 630)] }],
      rooms: [],
      granularity: 30,
    };
    const result = solveAllocation(problem);
    expect(result.objective).toBe(3);
    expect(result.optimal).toBe(true);
    expect(result.assignments.map((a) => a.start)).toEqual([540, 570, 600]);
    assertFeasible(problem, result.assignments);
  });

  it("prefers placing the urgent request when not everything fits", () => {
    const problem: AllocationProblem = {
      requests: [req({ id: "routine", priority: 1 }), req({ id: "urgent", priority: 3, durationMinutes: 60 })],
      professionals: [{ id: "p1", free: [I(540, 600)] }],
      rooms: [],
      granularity: 30,
    };
    const result = solveAllocation(problem);
    expect(result.assignments.map((a) => a.requestId)).toEqual(["urgent"]);
    expect(result.unassigned).toEqual([{ requestId: "routine", reason: "CONFLICTS" }]);
    expect(result.objective).toBe(3);
  });

  it("avoids the greedy trap: a flexible request must yield to a constrained one", () => {
    // Greedy earliest-first would give "flex" the only slot "fixed" can use (p1 at 9:00).
    const problem: AllocationProblem = {
      requests: [
        req({ id: "flex", candidateProfessionalIds: ["p1", "p2"] }),
        req({ id: "fixed", candidateProfessionalIds: ["p1"], window: I(540, 570) }),
      ],
      professionals: [
        { id: "p1", free: [I(540, 570)] },
        { id: "p2", free: [I(600, 630)] },
      ],
      rooms: [],
      granularity: 30,
    };
    const result = solveAllocation(problem);
    expect(result.objective).toBe(2);
    expect(Object.fromEntries(result.assignments.map((a) => [a.requestId, a.professionalId]))).toEqual({ fixed: "p1", flex: "p2" });
  });

  it("respects room capacity and the same patient's availability", () => {
    const problem: AllocationProblem = {
      requests: [
        req({ id: "a", requiresRoom: true, candidateProfessionalIds: ["p1"] }),
        req({ id: "b", requiresRoom: true, candidateProfessionalIds: ["p2"] }),
        req({ id: "c", patientId: "same", candidateProfessionalIds: ["p1", "p2"] }),
        req({ id: "d", patientId: "same", candidateProfessionalIds: ["p1", "p2"] }),
      ],
      professionals: [
        { id: "p1", free: [I(540, 600)] },
        { id: "p2", free: [I(540, 600)] },
      ],
      rooms: [{ id: "r1", free: [I(540, 600)] }],
      granularity: 30,
    };
    const result = solveAllocation(problem);
    // 4 slots exist (2 pros × 2), but a and b share one room for 2 room-slots: all four fit only
    // if c and d (same patient) take different times.
    expect(result.objective).toBe(4);
    assertFeasible(problem, result.assignments);
  });

  it("reports requests without any candidate", () => {
    const problem: AllocationProblem = {
      requests: [req({ id: "x", candidateProfessionalIds: ["nobody"] })],
      professionals: [{ id: "p1", free: [I(0, 100)] }],
      rooms: [],
      granularity: 15,
    };
    expect(solveAllocation(problem).unassigned).toEqual([{ requestId: "x", reason: "NO_CANDIDATES" }]);
  });

  it("returns the best solution found when the node budget is exhausted", () => {
    const requests = Array.from({ length: 12 }, (_, i) => req({ id: `r${i}`, candidateProfessionalIds: ["p1", "p2", "p3"] }));
    const problem: AllocationProblem = {
      requests,
      professionals: ["p1", "p2", "p3"].map((id) => ({ id, free: [I(0, 150)] })), // 15 slots, 12 requests
      rooms: [],
      granularity: 30,
      nodeLimit: 5,
    };
    const result = solveAllocation(problem);
    assertFeasible(problem, result.assignments);
    expect(result.optimal).toBe(false);
  });
});

describe("allocation solver — matches exhaustive search on random instances", () => {
  it("finds the optimum and only feasible solutions (300 random instances)", () => {
    const rnd = seededRandom(2026).int;
    for (let t = 0; t < 300; t++) {
      const pros = ["p1", "p2", "p3"].slice(0, 1 + rnd(3));
      const rooms = ["r1", "r2"].slice(0, rnd(3));
      const requests = Array.from({ length: 1 + rnd(5) }, (_, i) => {
        const start = rnd(4) * 30;
        return req({
          id: `q${i}`,
          patientId: `pt${rnd(3)}`,
          durationMinutes: [30, 60][rnd(2)]!,
          window: I(start, start + 60 + rnd(4) * 30),
          candidateProfessionalIds: pros.filter(() => rnd(3) > 0).concat(pros[0]!),
          requiresRoom: rooms.length > 0 && rnd(2) === 0,
          priority: 1 + rnd(3),
          patientBusy: rnd(4) === 0 ? [I(60, 90)] : [],
        });
      });
      const problem: AllocationProblem = {
        requests,
        professionals: pros.map((id) => ({ id, free: [I(0, 120 + rnd(4) * 30)] })),
        rooms: rooms.map((id) => ({ id, free: rnd(2) ? [I(0, 240)] : [I(0, 60), I(120, 240)] })),
        granularity: 30,
      };
      const result = solveAllocation(problem);
      expect(result.optimal).toBe(true);
      assertFeasible(problem, result.assignments);
      expect(result.objective).toBe(bruteForceOptimum(problem));
    }
  });
});
