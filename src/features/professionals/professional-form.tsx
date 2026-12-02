"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Input, Textarea, fieldProps } from "@/components/ui/form";
import { Alert } from "@/components/ui/primitives";
import { applyServerErrors } from "@/features/shared/form-errors";
import { createProfessionalSchema, updateProfessionalSchema } from "@/schemas/professional";
import { createProfessionalAction, updateProfessionalAction } from "./actions";

export interface ProfessionalFormValues {
  name: string;
  email: string;
  password?: string;
  licenseNumber?: string;
  phone?: string;
  bio?: string;
  defaultDurationMinutes: number | string;
  specialtyIds: string[];
  isActive?: boolean;
}

const FIELDS = ["name", "email", "password", "licenseNumber", "phone", "bio", "defaultDurationMinutes", "specialtyIds", "isActive"] as const;

export function ProfessionalForm({
  professionalId,
  defaultValues,
  specialties,
}: {
  professionalId?: string;
  defaultValues?: ProfessionalFormValues;
  specialties: { id: string; name: string }[];
}) {
  const router = useRouter();
  const isEdit = Boolean(professionalId);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ProfessionalFormValues>({
    resolver: zodResolver(isEdit ? updateProfessionalSchema : createProfessionalSchema) as unknown as Resolver<ProfessionalFormValues>,
    defaultValues: defaultValues ?? {
      name: "",
      email: "",
      password: "",
      licenseNumber: "",
      phone: "",
      bio: "",
      defaultDurationMinutes: 30,
      specialtyIds: [],
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const result = professionalId
      ? await updateProfessionalAction(professionalId, values)
      : await createProfessionalAction(values);
    if (!result.ok) {
      setFormError(applyServerErrors(result.error, setError, FIELDS));
      return;
    }
    router.push(`/professionals/${result.data.id}`);
    router.refresh();
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      {formError && <Alert>{formError}</Alert>}

      <fieldset className="space-y-4">
        <legend className="text-sm font-semibold text-slate-900">Account</legend>
        <p className="text-xs text-slate-500">
          Every professional signs in with their own account, which gives them access to their schedule.
        </p>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Field id="name" label="Full name" required error={errors.name?.message}>
            <Input {...fieldProps("name", errors.name?.message)} {...register("name")} />
          </Field>
          <Field id="email" label="Email (sign-in)" required error={errors.email?.message}>
            <Input type="email" autoComplete="off" {...fieldProps("email", errors.email?.message)} {...register("email")} />
          </Field>
          {!isEdit && (
            <Field id="password" label="Initial password" required error={errors.password?.message} hint="At least 10 characters with a letter and a number.">
              <Input type="password" autoComplete="new-password" {...fieldProps("password", errors.password?.message)} {...register("password")} />
            </Field>
          )}
          {isEdit && (
            <div className="flex items-center gap-2 self-end pb-2">
              <input id="isActive" type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-600" {...register("isActive")} />
              <label htmlFor="isActive" className="text-sm text-slate-700">
                Active (can sign in and receive appointments)
              </label>
            </div>
          )}
        </div>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="text-sm font-semibold text-slate-900">Professional profile</legend>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
          <Field id="licenseNumber" label="License number" error={errors.licenseNumber?.message}>
            <Input {...fieldProps("licenseNumber", errors.licenseNumber?.message)} {...register("licenseNumber")} />
          </Field>
          <Field id="phone" label="Phone" error={errors.phone?.message}>
            <Input type="tel" {...fieldProps("phone", errors.phone?.message)} {...register("phone")} />
          </Field>
          <Field id="defaultDurationMinutes" label="Default duration (min)" required error={errors.defaultDurationMinutes?.message}>
            <Input
              type="number"
              min={5}
              max={480}
              step={5}
              {...fieldProps("defaultDurationMinutes", errors.defaultDurationMinutes?.message)}
              {...register("defaultDurationMinutes")}
            />
          </Field>
          <Field id="bio" label="Short bio" error={errors.bio?.message} className="sm:col-span-3">
            <Textarea {...fieldProps("bio", errors.bio?.message)} {...register("bio")} />
          </Field>
        </div>
      </fieldset>

      <fieldset>
        <legend className="text-sm font-semibold text-slate-900">Specialties</legend>
        {specialties.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">No specialties registered yet. An administrator can add them under Specialties.</p>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            {specialties.map((s) => (
              <label key={s.id} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm hover:bg-slate-50">
                <input type="checkbox" value={s.id} className="h-4 w-4 rounded border-slate-300 text-brand-600" {...register("specialtyIds")} />
                {s.name}
              </label>
            ))}
          </div>
        )}
        {errors.specialtyIds?.message && <p className="mt-1 text-xs font-medium text-red-600">{errors.specialtyIds.message}</p>}
      </fieldset>

      <div className="flex justify-end gap-2">
        <ButtonLink href={professionalId ? `/professionals/${professionalId}` : "/professionals"} variant="secondary">
          Cancel
        </ButtonLink>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Saving…" : isEdit ? "Save changes" : "Register professional"}
        </Button>
      </div>
    </form>
  );
}
