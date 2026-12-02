import { describe, expect, it } from "vitest";
import { covers, gridStarts, intersect, normalize, subtract, totalLength } from "@/domain/engine/intervals";
import { seededRandom } from "../stress/random";

const I = (start: number, end: number) => ({ start, end });

describe("interval arithmetic", () => {
  it("normalises: sorts, merges overlapping and touching intervals, drops empty ones", () => {
    expect(normalize([I(50, 60), I(0, 10), I(10, 20), I(15, 30), I(40, 40)])).toEqual([I(0, 30), I(50, 60)]);
  });

  it("subtracts busy time from working time", () => {
    expect(subtract([I(0, 100)], [I(10, 20), I(50, 60)])).toEqual([I(0, 10), I(20, 50), I(60, 100)]);
    expect(subtract([I(0, 100)], [I(-10, 120)])).toEqual([]);
    expect(subtract([I(0, 10), I(20, 30)], [I(5, 25)])).toEqual([I(0, 5), I(25, 30)]);
    expect(subtract([I(0, 10)], [])).toEqual([I(0, 10)]);
  });

  it("intersects interval lists", () => {
    expect(intersect([I(0, 10), I(20, 30)], [I(5, 25)])).toEqual([I(5, 10), I(20, 25)]);
    expect(intersect([I(0, 10)], [I(10, 20)])).toEqual([]);
  });

  it("checks coverage with binary search", () => {
    const free = normalize([I(0, 10), I(20, 30), I(40, 60)]);
    expect(covers(free, 40, 60)).toBe(true);
    expect(covers(free, 20, 25)).toBe(true);
    expect(covers(free, 5, 15)).toBe(false);
    expect(covers(free, 60, 61)).toBe(false);
    expect(covers([], 0, 1)).toBe(false);
  });

  it("enumerates grid-aligned starts that fit", () => {
    expect([...gridStarts([I(7, 70)], 30, 15)]).toEqual([15, 30]);
    expect([...gridStarts([I(0, 20)], 30, 15)]).toEqual([]);
  });

  it("is consistent with a brute-force minute-set model", () => {
    const rnd = seededRandom(7).int;
    const toSet = (xs: { start: number; end: number }[]) => {
      const s = new Set<number>();
      for (const x of xs) for (let m = x.start; m < x.end; m++) s.add(m);
      return s;
    };
    for (let t = 0; t < 200; t++) {
      const gen = () => Array.from({ length: rnd(5) }, () => { const a = rnd(100); return I(a, a + rnd(30)); });
      const a = gen();
      const b = gen();
      const sa = toSet(a);
      const sb = toSet(b);
      expect(toSet(subtract(a, b))).toEqual(new Set([...sa].filter((m) => !sb.has(m))));
      expect(toSet(intersect(a, b))).toEqual(new Set([...sa].filter((m) => sb.has(m))));
      expect(totalLength(a)).toBe(sa.size);
    }
  });
});
