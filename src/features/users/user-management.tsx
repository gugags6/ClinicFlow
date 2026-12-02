"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, fieldProps } from "@/components/ui/form";
import { Alert } from "@/components/ui/primitives";
import { applyServerErrors } from "@/features/shared/form-errors";
import { createUserSchema, type CreateUserInput } from "@/schemas/user";
import { createUserAction, setUserActiveAction } from "./actions";

export function CreateUserForm() {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreateUserInput>({
    resolver: zodResolver(createUserSchema),
    defaultValues: { name: "", email: "", role: "RECEPTIONIST", password: "" },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    setCreated(null);
    const result = await createUserAction(values);
    if (!result.ok) {
      setFormError(applyServerErrors(result.error, setError, ["name", "email", "role", "password"]));
      return;
    }
    setCreated(values.email);
    reset();
    router.refresh();
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {formError && <Alert>{formError}</Alert>}
      {created && <Alert tone="success">Account created for {created}.</Alert>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field id="u-name" label="Name" required error={errors.name?.message}>
          <Input {...fieldProps("u-name", errors.name?.message)} {...register("name")} />
        </Field>
        <Field id="u-email" label="Email" required error={errors.email?.message}>
          <Input type="email" autoComplete="off" {...fieldProps("u-email", errors.email?.message)} {...register("email")} />
        </Field>
        <Field id="u-role" label="Role" required error={errors.role?.message}>
          <Select {...fieldProps("u-role", errors.role?.message)} {...register("role")}>
            <option value="RECEPTIONIST">Receptionist</option>
            <option value="ADMIN">Administrator</option>
          </Select>
        </Field>
        <Field id="u-password" label="Initial password" required error={errors.password?.message}>
          <Input type="password" autoComplete="new-password" {...fieldProps("u-password", errors.password?.message)} {...register("password")} />
        </Field>
      </div>
      <p className="text-xs text-slate-500">Professional accounts are created from the professional registration form.</p>
      <div className="flex justify-end">
        <Button type="submit" disabled={isSubmitting}>
          Create account
        </Button>
      </div>
    </form>
  );
}

export function ToggleUserActive({ userId, isActive, disabled }: { userId: string; isActive: boolean; disabled?: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = async () => {
    setPending(true);
    setError(null);
    const result = await setUserActiveAction(userId, !isActive);
    setPending(false);
    if (!result.ok) setError(result.error.message);
    else router.refresh();
  };

  return (
    <div className="flex items-center justify-end gap-2">
      {error && <span className="text-xs text-red-600">{error}</span>}
      <Button variant="secondary" size="sm" onClick={toggle} disabled={pending || disabled}>
        {isActive ? "Deactivate" : "Activate"}
      </Button>
    </div>
  );
}
