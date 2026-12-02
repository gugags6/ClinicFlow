"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { searchPatientsAction } from "./actions";

export interface PickedPatient {
  id: string;
  fullName: string;
  phone: string;
}

/** Debounced server-side patient search; scales to large patient lists unlike a plain <select>. */
export function PatientPicker({
  value,
  onChange,
  invalid,
  describedBy,
}: {
  value: PickedPatient | null;
  onChange: (patient: PickedPatient | null) => void;
  invalid?: boolean;
  describedBy?: string;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PickedPatient[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listId = useId();
  const requestId = useRef(0);

  useEffect(() => {
    if (value) return;
    const current = ++requestId.current;
    const handle = setTimeout(async () => {
      setLoading(true);
      const result = await searchPatientsAction(query);
      if (current !== requestId.current) return; // a newer search superseded this one
      setLoading(false);
      if (result.ok) {
        setResults(result.data);
        setError(null);
      } else {
        setError(result.error.message);
      }
    }, 250);
    return () => clearTimeout(handle);
  }, [query, value]);

  if (value) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2" data-testid="selected-patient">
        <div>
          <p className="text-sm font-medium text-slate-900">{value.fullName}</p>
          <p className="text-xs text-slate-500">{value.phone}</p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => onChange(null)}>
          Change
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <Input
        id="patientSearch"
        type="search"
        placeholder="Search patient by name, email or phone"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        aria-controls={listId}
        autoComplete="off"
      />
      <ul id={listId} className="max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-white" aria-label="Matching patients">
        {loading && results.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">Searching…</li>}
        {error && <li className="px-3 py-2 text-sm text-red-600">{error}</li>}
        {!loading && !error && results.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">No patients found.</li>}
        {results.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              onClick={() => onChange({ id: p.id, fullName: p.fullName, phone: p.phone })}
              className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-brand-50"
            >
              <span className="font-medium text-slate-900">{p.fullName}</span>
              <span className="text-xs text-slate-500">{p.phone}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
