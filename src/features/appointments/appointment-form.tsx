"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm, useWatch, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { AppointmentType } from "@prisma/client";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Input, Select, Textarea, fieldProps } from "@/components/ui/form";
import { Alert } from "@/components/ui/primitives";
import { applyServerErrors } from "@/features/shared/form-errors";
import { isValidDateString, isValidTimeString, minutesToTime, timeToMinutes, weekdayOf, WEEKDAY_NAMES } from "@/lib/time";
import { APPOINTMENT_TYPE_LABEL, createAppointmentSchema, rescheduleAppointmentSchema } from "@/schemas/appointment";
import { createAppointmentAction, rescheduleAppointmentAction } from "./actions";
import { PatientPicker, type PickedPatient } from "./patient-picker";
import { SlotSuggestions } from "@/features/scheduling/slot-suggestions";

export interface SchedulingProfessional {
  id: string;
  name: string;
  defaultDurationMinutes: number;
  availability: { weekday: number; startMinute: number; endMinute: number }[];
}

export interface AppointmentFormValues {
  patientId: string;
  professionalId: string;
  roomId: string;
  date: string;
  startTime: string;
  endTime: string;
  type: AppointmentType | "";
  notes: string;
}

const FIELDS = ["patientId", "professionalId", "roomId", "date", "startTime", "endTime", "type", "notes"] as const;

type Mode = { kind: "create"; initialPatient: PickedPatient | null } | { kind: "reschedule"; appointmentId: string };

export function AppointmentForm({
  mode,
  professionals,
  rooms,
  defaultValues,
  timeZone,
}: {
  mode: Mode;
  professionals: SchedulingProfessional[];
  rooms: { id: string; name: string }[];
  defaultValues: AppointmentFormValues;
  timeZone: string;
}) {
  const router = useRouter();
  const isCreate = mode.kind === "create";
  const [formError, setFormError] = useState<string | null>(null);
  const [patient, setPatient] = useState<PickedPatient | null>(isCreate ? mode.initialPatient : null);
  const [needsRoom, setNeedsRoom] = useState(Boolean(defaultValues.roomId));

  const {
    register,
    handleSubmit,
    setError,
    setValue,
    getValues,
    control,
    formState: { errors, isSubmitting },
  } = useForm<AppointmentFormValues>({
    resolver: zodResolver(isCreate ? createAppointmentSchema : rescheduleAppointmentSchema) as unknown as Resolver<AppointmentFormValues>,
    defaultValues,
  });

  const professionalId = useWatch({ control, name: "professionalId" });
  const date = useWatch({ control, name: "date" });
  const professional = professionals.find((p) => p.id === professionalId);
  const weekday = isValidDateString(date) ? weekdayOf(date) : null;
  const windows = professional && weekday !== null ? professional.availability.filter((w) => w.weekday === weekday) : [];

  /** Keeps the end time in sync with the professional's default duration when the start changes. */
  const syncEndTime = (start: string, proId = getValues("professionalId")) => {
    const pro = professionals.find((p) => p.id === proId);
    if (!pro || !isValidTimeString(start)) return;
    const end = timeToMinutes(start) + pro.defaultDurationMinutes;
    if (end < 1440) setValue("endTime", minutesToTime(end), { shouldValidate: false });
  };

  const startField = register("startTime", { onChange: (e) => syncEndTime(e.target.value) });
  const professionalField = register("professionalId", {
    onChange: (e) => syncEndTime(getValues("startTime"), e.target.value),
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const result =
      mode.kind === "create"
        ? await createAppointmentAction({ ...values, patientId: patient?.id ?? "" })
        : await rescheduleAppointmentAction(mode.appointmentId, {
            professionalId: values.professionalId,
            roomId: values.roomId,
            date: values.date,
            startTime: values.startTime,
            endTime: values.endTime,
          });
    if (!result.ok) {
      setFormError(applyServerErrors(result.error, setError, FIELDS));
      return;
    }
    router.push(`/appointments/${result.data.id}`);
    router.refresh();
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      {formError && <Alert title="The appointment could not be saved">{formError}</Alert>}

      {isCreate && (
        <Field id="patientSearch" label="Patient" required error={errors.patientId?.message}>
          <input type="hidden" {...register("patientId")} />
          <PatientPicker
            value={patient}
            onChange={(p) => {
              setPatient(p);
              setValue("patientId", p?.id ?? "", { shouldValidate: Boolean(p) });
            }}
            invalid={Boolean(errors.patientId)}
            describedBy={errors.patientId ? "patientSearch-error" : undefined}
          />
        </Field>
      )}

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <Field id="professionalId" label="Professional" required error={errors.professionalId?.message}>
          <Select {...fieldProps("professionalId", errors.professionalId?.message)} {...professionalField}>
            <option value="">Select a professional</option>
            {professionals.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="roomId" label="Room" error={errors.roomId?.message} hint="Optional. Rooms cannot be double-booked.">
          <Select {...fieldProps("roomId", errors.roomId?.message)} {...register("roomId")}>
            <option value="">No room</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <SlotSuggestions
        getRequest={() => {
          const v = getValues();
          const pro = professionals.find((p) => p.id === v.professionalId);
          const duration =
            isValidTimeString(v.startTime) && isValidTimeString(v.endTime) && timeToMinutes(v.endTime) > timeToMinutes(v.startTime)
              ? timeToMinutes(v.endTime) - timeToMinutes(v.startTime)
              : (pro?.defaultDurationMinutes ?? 30);
          return {
            patientId: isCreate ? (patient?.id ?? "") : v.patientId,
            professionalId: v.professionalId,
            date: isValidDateString(v.date) ? v.date : defaultValues.date,
            durationMinutes: duration,
            requiresRoom: needsRoom,
          };
        }}
        onPick={(slot) => {
          setValue("professionalId", slot.professionalId, { shouldValidate: true });
          setValue("roomId", slot.roomId ?? "", { shouldValidate: true });
          setValue("date", slot.date, { shouldValidate: true });
          setValue("startTime", slot.startTime, { shouldValidate: true });
          setValue("endTime", slot.endTime, { shouldValidate: true });
        }}
      />
      <label className="-mt-3 flex items-center gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          checked={needsRoom}
          onChange={(e) => setNeedsRoom(e.target.checked)}
          className="h-4 w-4 rounded border-slate-300 text-brand-600"
        />
        Suggested slots must include a free room
      </label>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
        <Field id="date" label="Date" required error={errors.date?.message}>
          <Input type="date" {...fieldProps("date", errors.date?.message)} {...register("date")} />
        </Field>
        <Field id="startTime" label="Start time" required error={errors.startTime?.message}>
          <Input type="time" step={300} {...fieldProps("startTime", errors.startTime?.message)} {...startField} />
        </Field>
        <Field id="endTime" label="End time" required error={errors.endTime?.message}>
          <Input type="time" step={300} {...fieldProps("endTime", errors.endTime?.message)} {...register("endTime")} />
        </Field>
      </div>

      {professional && weekday !== null && (
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600" data-testid="availability-hint">
          {professional.name} on {WEEKDAY_NAMES[weekday]}s:{" "}
          {windows.length ? (
            <strong className="font-medium text-slate-900">
              {windows.map((w) => `${minutesToTime(w.startMinute)}–${w.endMinute === 1440 ? "24:00" : minutesToTime(w.endMinute)}`).join(", ")}
            </strong>
          ) : (
            <strong className="font-medium text-amber-700">not working</strong>
          )}{" "}
          <span className="text-slate-400">({timeZone})</span>
        </p>
      )}

      {isCreate && (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          <Field id="type" label="Appointment type" required error={errors.type?.message}>
            <Select {...fieldProps("type", errors.type?.message)} {...register("type")}>
              <option value="">Select a type</option>
              {Object.entries(APPOINTMENT_TYPE_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="notes" label="Administrative notes" error={errors.notes?.message} className="sm:col-span-2">
            <Textarea rows={2} {...fieldProps("notes", errors.notes?.message)} {...register("notes")} />
          </Field>
        </div>
      )}

      {!isCreate && (
        <Alert tone="info">Rescheduling resets the status to Scheduled; the patient will need to confirm again.</Alert>
      )}

      <div className="flex justify-end gap-2">
        <ButtonLink href={isCreate ? "/appointments" : `/appointments/${mode.appointmentId}`} variant="secondary">
          Cancel
        </ButtonLink>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Saving…" : isCreate ? "Schedule appointment" : "Reschedule"}
        </Button>
      </div>
    </form>
  );
}
