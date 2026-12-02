"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Input, Textarea, fieldProps } from "@/components/ui/form";
import { Alert } from "@/components/ui/primitives";
import { applyServerErrors } from "@/features/shared/form-errors";
import { patientSchema, type PatientInput } from "@/schemas/patient";
import { createPatientAction, updatePatientAction } from "./actions";

const FIELDS = ["fullName", "email", "phone", "dateOfBirth", "notes"] as const;

export function PatientForm({ patientId, defaultValues }: { patientId?: string; defaultValues?: PatientInput }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<PatientInput>({
    resolver: zodResolver(patientSchema),
    defaultValues: defaultValues ?? { fullName: "", email: "", phone: "", dateOfBirth: "", notes: "" },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const result = patientId ? await updatePatientAction(patientId, values) : await createPatientAction(values);
    if (!result.ok) {
      setFormError(applyServerErrors(result.error, setError, FIELDS));
      return;
    }
    router.push(`/patients/${result.data.id}`);
    router.refresh();
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      {formError && <Alert>{formError}</Alert>}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <Field id="fullName" label="Full name" required error={errors.fullName?.message} className="sm:col-span-2">
          <Input autoComplete="off" {...fieldProps("fullName", errors.fullName?.message)} {...register("fullName")} />
        </Field>
        <Field id="email" label="Email" error={errors.email?.message}>
          <Input type="email" autoComplete="off" {...fieldProps("email", errors.email?.message)} {...register("email")} />
        </Field>
        <Field id="phone" label="Phone" required error={errors.phone?.message}>
          <Input type="tel" autoComplete="off" {...fieldProps("phone", errors.phone?.message)} {...register("phone")} />
        </Field>
        <Field id="dateOfBirth" label="Date of birth" required error={errors.dateOfBirth?.message}>
          <Input type="date" {...fieldProps("dateOfBirth", errors.dateOfBirth?.message)} {...register("dateOfBirth")} />
        </Field>
        <Field
          id="notes"
          label="Administrative notes"
          error={errors.notes?.message}
          hint="Administrative information only (e.g. preferred contact time). Do not record clinical data here."
          className="sm:col-span-2"
        >
          <Textarea rows={4} {...fieldProps("notes", errors.notes?.message)} {...register("notes")} />
        </Field>
      </div>
      <div className="flex justify-end gap-2">
        <ButtonLink href={patientId ? `/patients/${patientId}` : "/patients"} variant="secondary">
          Cancel
        </ButtonLink>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Saving…" : patientId ? "Save changes" : "Register patient"}
        </Button>
      </div>
    </form>
  );
}
