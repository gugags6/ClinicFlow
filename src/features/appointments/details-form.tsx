"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Select, Textarea, fieldProps } from "@/components/ui/form";
import { Alert } from "@/components/ui/primitives";
import { applyServerErrors } from "@/features/shared/form-errors";
import {
  APPOINTMENT_TYPE_LABEL,
  updateAppointmentDetailsSchema,
  type UpdateAppointmentDetailsInput,
} from "@/schemas/appointment";
import { updateAppointmentDetailsAction } from "./actions";

export function AppointmentDetailsForm({
  appointmentId,
  rooms,
  defaultValues,
}: {
  appointmentId: string;
  rooms: { id: string; name: string }[];
  defaultValues: UpdateAppointmentDetailsInput;
}) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<UpdateAppointmentDetailsInput>({ resolver: zodResolver(updateAppointmentDetailsSchema), defaultValues });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const result = await updateAppointmentDetailsAction(appointmentId, values);
    if (!result.ok) {
      setFormError(applyServerErrors(result.error, setError, ["roomId", "type", "notes"]));
      return;
    }
    router.push(`/appointments/${appointmentId}`);
    router.refresh();
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      {formError && <Alert>{formError}</Alert>}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <Field id="type" label="Appointment type" required error={errors.type?.message}>
          <Select {...fieldProps("type", errors.type?.message)} {...register("type")}>
            {Object.entries(APPOINTMENT_TYPE_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="roomId" label="Room" error={errors.roomId?.message}>
          <Select {...fieldProps("roomId", errors.roomId?.message)} {...register("roomId")}>
            <option value="">No room</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="notes" label="Administrative notes" error={errors.notes?.message} className="sm:col-span-2">
          <Textarea rows={3} {...fieldProps("notes", errors.notes?.message)} {...register("notes")} />
        </Field>
      </div>
      <div className="flex justify-end gap-2">
        <ButtonLink href={`/appointments/${appointmentId}`} variant="secondary">
          Cancel
        </ButtonLink>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
