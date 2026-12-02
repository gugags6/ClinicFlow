"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/primitives";
import { formatDateLong } from "@/lib/time";
import type { SlotSuggestion } from "@/services/scheduling.service";
import { suggestSlotsAction } from "./actions";

/**
 * "Find available slots" panel for the appointment form: asks the scheduling engine for the best
 * feasible (professional, room, time) combinations and lets the user pick one.
 */
export function SlotSuggestions({
  getRequest,
  onPick,
}: {
  getRequest: () => {
    patientId: string;
    professionalId: string;
    date: string;
    durationMinutes: number;
    requiresRoom: boolean;
  };
  onPick: (slot: SlotSuggestion) => void;
}) {
  const [slots, setSlots] = useState<SlotSuggestion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const search = () =>
    startTransition(async () => {
      setError(null);
      const result = await suggestSlotsAction({ ...getRequest(), days: 14, limit: 8 });
      if (result.ok) setSlots(result.data);
      else {
        setSlots(null);
        setError(result.error.message);
      }
    });

  return (
    <div className="space-y-3 rounded-lg border border-brand-200 bg-brand-50/50 p-4" data-testid="slot-suggestions">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-900">Find available slots</p>
          <p className="text-xs text-slate-600">
            The scheduling engine checks working hours, bookings, the patient&apos;s calendar and room availability over
            the next 14 days. Leave the professional empty to search everyone.
          </p>
        </div>
        <Button variant="secondary" onClick={search} disabled={pending}>
          {pending ? "Searching…" : "Suggest slots"}
        </Button>
      </div>
      {error && <Alert>{error}</Alert>}
      {slots && slots.length === 0 && <p className="text-sm text-slate-600">No free slot found for this request.</p>}
      {slots && slots.length > 0 && (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {slots.map((s) => (
            <li key={`${s.professionalId}-${s.startsAt}-${s.roomId}`}>
              <button
                type="button"
                onClick={() => onPick(s)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-sm hover:border-brand-500 hover:bg-brand-50"
              >
                <span className="font-medium text-slate-900">
                  {formatDateLong(s.date)} · {s.startTime}–{s.endTime}
                </span>
                <span className="block text-xs text-slate-500">
                  {s.professionalName}
                  {s.roomName ? ` · ${s.roomName}` : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
