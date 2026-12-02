"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea, fieldProps } from "@/components/ui/form";
import { Alert } from "@/components/ui/primitives";
import { applyServerErrors } from "@/features/shared/form-errors";
import { PatientPicker, type PickedPatient } from "@/features/appointments/patient-picker";
import { waitlistEntrySchema } from "@/schemas/scheduling";
import { cancelWaitlistEntryAction, createWaitlistEntryAction } from "./actions";

interface Values {
  patientId: string;
  specialtyId: string;
  professionalId: string;
  durationMinutes: number | string;
  earliestDate: string;
  latestDate: string;
  preferredStart: string;
  preferredEnd: string;
  requiresRoom: boolean;
  priority: number | string;
  notes: string;
}

const FIELDS = ["patientId", "specialtyId", "professionalId", "durationMinutes", "earliestDate", "latestDate", "preferredStart", "preferredEnd", "priority", "notes"];

export function WaitlistForm({
  professionals,
  specialties,
  today,
}: {
  professionals: { id: string; name: string }[];
  specialties: { id: string; name: string }[];
  today: string;
}) {
  const router = useRouter();
  const [patient, setPatient] = useState<PickedPatient | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const {
    register,
    handleSubmit,
    setValue,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(waitlistEntrySchema) as unknown as Resolver<Values>,
    defaultValues: {
      patientId: "",
      specialtyId: "",
      professionalId: "",
      durationMinutes: 30,
      earliestDate: today,
      latestDate: today,
      preferredStart: "",
      preferredEnd: "",
      requiresRoom: false,
      priority: 1,
      notes: "",
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    setSaved(false);
    const result = await createWaitlistEntryAction(values);
    if (!result.ok) {
      setFormError(applyServerErrors(result.error, setError, FIELDS));
      return;
    }
    reset();
    setPatient(null);
    setSaved(true);
    router.refresh();
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {formError && <Alert>{formError}</Alert>}
      {saved && <Alert tone="success">Added to the waiting list.</Alert>}
      <Field id="patientSearch" label="Patient" required error={errors.patientId?.message}>
        <input type="hidden" {...register("patientId")} />
        <PatientPicker
          value={patient}
          onChange={(p) => {
            setPatient(p);
            setValue("patientId", p?.id ?? "", { shouldValidate: Boolean(p) });
          }}
          invalid={Boolean(errors.patientId)}
        />
      </Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field id="wl-professional" label="Professional" error={errors.professionalId?.message} hint="Optional — any if empty">
          <Select {...fieldProps("wl-professional", errors.professionalId?.message)} {...register("professionalId")}>
            <option value="">Any professional</option>
            {professionals.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="wl-specialty" label="Specialty" error={errors.specialtyId?.message} hint="Used when no professional is chosen">
          <Select {...fieldProps("wl-specialty", errors.specialtyId?.message)} {...register("specialtyId")}>
            <option value="">Any specialty</option>
            {specialties.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="wl-duration" label="Duration (min)" required error={errors.durationMinutes?.message}>
          <Input type="number" min={5} max={480} step={5} {...fieldProps("wl-duration", errors.durationMinutes?.message)} {...register("durationMinutes")} />
        </Field>
        <Field id="wl-priority" label="Priority" required error={errors.priority?.message}>
          <Select {...fieldProps("wl-priority", errors.priority?.message)} {...register("priority")}>
            <option value="1">Routine</option>
            <option value="2">Soon</option>
            <option value="3">Urgent</option>
          </Select>
        </Field>
        <Field id="wl-earliest" label="Earliest date" required error={errors.earliestDate?.message}>
          <Input type="date" {...fieldProps("wl-earliest", errors.earliestDate?.message)} {...register("earliestDate")} />
        </Field>
        <Field id="wl-latest" label="Latest date" required error={errors.latestDate?.message}>
          <Input type="date" {...fieldProps("wl-latest", errors.latestDate?.message)} {...register("latestDate")} />
        </Field>
        <Field id="wl-pref-start" label="Preferred from" error={errors.preferredStart?.message} hint="Optional daily window">
          <Input type="time" step={900} {...fieldProps("wl-pref-start", errors.preferredStart?.message)} {...register("preferredStart")} />
        </Field>
        <Field id="wl-pref-end" label="Preferred until" error={errors.preferredEnd?.message}>
          <Input type="time" step={900} {...fieldProps("wl-pref-end", errors.preferredEnd?.message)} {...register("preferredEnd")} />
        </Field>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
        <Field id="wl-notes" label="Notes" error={errors.notes?.message}>
          <Textarea rows={2} {...fieldProps("wl-notes", errors.notes?.message)} {...register("notes")} />
        </Field>
        <label className="flex items-center gap-2 pb-2 text-sm text-slate-700">
          <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-600" {...register("requiresRoom")} />
          Needs a room
        </label>
      </div>
      <div className="flex justify-end">
        <Button type="submit" disabled={isSubmitting}>
          Add to waiting list
        </Button>
      </div>
    </form>
  );
}

export function CancelWaitlistButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        await cancelWaitlistEntryAction(id);
        setPending(false);
        router.refresh();
      }}
    >
      Remove
    </Button>
  );
}
