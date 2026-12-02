"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Field, Input, fieldProps } from "@/components/ui/form";
import { Alert } from "@/components/ui/primitives";
import { applyServerErrors } from "@/features/shared/form-errors";
import { specialtySchema, type SpecialtyInput } from "@/schemas/professional";
import { createSpecialtyAction, deleteSpecialtyAction, updateSpecialtyAction } from "./actions";

/** Create form, or inline edit form when `specialty` is given. */
export function SpecialtyForm({ specialty, onDone }: { specialty?: { id: string } & SpecialtyInput; onDone?: () => void }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const prefix = specialty ? `sp-${specialty.id}` : "sp-new";
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<SpecialtyInput>({
    resolver: zodResolver(specialtySchema),
    defaultValues: { name: specialty?.name ?? "", description: specialty?.description ?? "" },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const result = specialty ? await updateSpecialtyAction(specialty.id, values) : await createSpecialtyAction(values);
    if (!result.ok) {
      setFormError(applyServerErrors(result.error, setError, ["name", "description"]));
      return;
    }
    if (!specialty) reset();
    onDone?.();
    router.refresh();
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-3">
      {formError && <Alert>{formError}</Alert>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
        <Field id={`${prefix}-name`} label="Name" required error={errors.name?.message}>
          <Input {...fieldProps(`${prefix}-name`, errors.name?.message)} {...register("name")} />
        </Field>
        <Field id={`${prefix}-description`} label="Description" error={errors.description?.message}>
          <Input {...fieldProps(`${prefix}-description`, errors.description?.message)} {...register("description")} />
        </Field>
        <div className="flex gap-2">
          {onDone && specialty && (
            <Button variant="secondary" onClick={onDone}>
              Cancel
            </Button>
          )}
          <Button type="submit" disabled={isSubmitting}>
            {specialty ? "Save" : "Add specialty"}
          </Button>
        </div>
      </div>
    </form>
  );
}

export function SpecialtyRowActions({ specialty }: { specialty: { id: string; name: string; description: string | null; professionalCount: number } }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (editing) {
    return (
      <SpecialtyForm
        specialty={{ id: specialty.id, name: specialty.name, description: specialty.description ?? "" }}
        onDone={() => setEditing(false)}
      />
    );
  }

  const remove = async () => {
    const warning = specialty.professionalCount
      ? `Delete "${specialty.name}"? It will be removed from ${specialty.professionalCount} professional(s).`
      : `Delete "${specialty.name}"?`;
    if (!window.confirm(warning)) return;
    const result = await deleteSpecialtyAction(specialty.id);
    if (!result.ok) setError(result.error.message);
    else router.refresh();
  };

  return (
    <div className="flex items-center justify-end gap-2">
      {error && <span className="text-xs text-red-600">{error}</span>}
      <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
        Edit
      </Button>
      <Button variant="ghost" size="sm" className="text-red-600 hover:bg-red-50 hover:text-red-700" onClick={remove}>
        Delete
      </Button>
    </div>
  );
}
