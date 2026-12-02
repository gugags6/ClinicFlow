"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Alert } from "@/components/ui/primitives";
import { WEEKDAY_NAMES } from "@/lib/time";
import { setAvailabilityAction } from "./actions";

interface Row {
  key: number;
  weekday: number;
  startTime: string;
  endTime: string;
}

// Monday-first display order.
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

let nextKey = 1;

export function AvailabilityEditor({
  professionalId,
  initial,
}: {
  professionalId: string;
  initial: { weekday: number; startTime: string; endTime: string }[];
}) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>(() => initial.map((w) => ({ ...w, key: nextKey++ })));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);

  const update = (key: number, patch: Partial<Row>) => {
    setSaved(false);
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };
  const add = (weekday: number) => {
    setSaved(false);
    setRows((rs) => [...rs, { key: nextKey++, weekday, startTime: "09:00", endTime: "17:00" }]);
  };
  const remove = (key: number) => {
    setSaved(false);
    setRows((rs) => rs.filter((r) => r.key !== key));
  };
  const copyMondayToWeekdays = () => {
    const monday = rows.filter((r) => r.weekday === 1);
    setSaved(false);
    setRows((rs) => [
      ...rs.filter((r) => r.weekday === 1 || r.weekday === 0 || r.weekday === 6),
      ...[2, 3, 4, 5].flatMap((weekday) => monday.map((m) => ({ ...m, weekday, key: nextKey++ }))),
    ]);
  };

  const save = async () => {
    setPending(true);
    setError(null);
    const result = await setAvailabilityAction(professionalId, {
      windows: rows.map(({ weekday, startTime, endTime }) => ({ weekday, startTime, endTime })),
    });
    setPending(false);
    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    setSaved(true);
    router.refresh();
  };

  return (
    <div className="space-y-4">
      {error && <Alert>{error}</Alert>}
      {saved && <Alert tone="success">Working hours saved.</Alert>}
      <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
        {DAY_ORDER.map((weekday) => {
          const dayRows = rows.filter((r) => r.weekday === weekday);
          return (
            <div key={weekday} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
              <div className="w-32 shrink-0 pt-2 text-sm font-medium text-slate-900">{WEEKDAY_NAMES[weekday]}</div>
              <div className="flex-1 space-y-2">
                {dayRows.length === 0 && <p className="pt-2 text-sm text-slate-400">Not working</p>}
                {dayRows.map((r) => (
                  <div key={r.key} className="flex flex-wrap items-center gap-2">
                    <label className="sr-only" htmlFor={`start-${r.key}`}>
                      {WEEKDAY_NAMES[weekday]} start time
                    </label>
                    <input
                      id={`start-${r.key}`}
                      type="time"
                      value={r.startTime}
                      step={300}
                      onChange={(e) => update(r.key, { startTime: e.target.value })}
                      className="h-9 rounded-lg border border-slate-300 px-2 text-sm"
                    />
                    <span className="text-sm text-slate-500">to</span>
                    <label className="sr-only" htmlFor={`end-${r.key}`}>
                      {WEEKDAY_NAMES[weekday]} end time
                    </label>
                    <input
                      id={`end-${r.key}`}
                      type="time"
                      value={r.endTime}
                      step={300}
                      onChange={(e) => update(r.key, { endTime: e.target.value })}
                      className="h-9 rounded-lg border border-slate-300 px-2 text-sm"
                    />
                    <Button variant="ghost" size="sm" onClick={() => remove(r.key)} aria-label={`Remove ${WEEKDAY_NAMES[weekday]} period`}>
                      Remove
                    </Button>
                  </div>
                ))}
              </div>
              <Button variant="secondary" size="sm" onClick={() => add(weekday)}>
                Add period
              </Button>
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap justify-between gap-2">
        <Button variant="ghost" onClick={copyMondayToWeekdays} disabled={!rows.some((r) => r.weekday === 1)}>
          Copy Monday to Tue–Fri
        </Button>
        <div className="flex gap-2">
          <ButtonLink href={`/professionals/${professionalId}`} variant="secondary">
            Back
          </ButtonLink>
          <Button onClick={save} disabled={pending}>
            {pending ? "Saving…" : "Save working hours"}
          </Button>
        </div>
      </div>
    </div>
  );
}
