"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Input, Textarea, fieldProps } from "@/components/ui/form";
import { Alert } from "@/components/ui/primitives";
import { applyServerErrors } from "@/features/shared/form-errors";
import { roomSchema, type RoomInput } from "@/schemas/room";
import { createRoomAction, updateRoomAction } from "./actions";

export function RoomForm({ roomId, defaultValues }: { roomId?: string; defaultValues?: RoomInput }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<RoomInput>({
    resolver: zodResolver(roomSchema),
    defaultValues: defaultValues ?? { name: "", floor: "", description: "", isActive: true },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    const result = roomId ? await updateRoomAction(roomId, values) : await createRoomAction(values);
    if (!result.ok) {
      setFormError(applyServerErrors(result.error, setError, ["name", "floor", "description", "isActive"]));
      return;
    }
    router.push(`/rooms/${result.data.id}`);
    router.refresh();
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      {formError && <Alert>{formError}</Alert>}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <Field id="name" label="Room name" required error={errors.name?.message}>
          <Input {...fieldProps("name", errors.name?.message)} {...register("name")} />
        </Field>
        <Field id="floor" label="Floor / location" error={errors.floor?.message}>
          <Input {...fieldProps("floor", errors.floor?.message)} {...register("floor")} />
        </Field>
        <Field id="description" label="Description" error={errors.description?.message} className="sm:col-span-2">
          <Textarea {...fieldProps("description", errors.description?.message)} {...register("description")} />
        </Field>
        <div className="flex items-center gap-2">
          <input id="isActive" type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-600" {...register("isActive")} />
          <label htmlFor="isActive" className="text-sm text-slate-700">
            Available for bookings
          </label>
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <ButtonLink href={roomId ? `/rooms/${roomId}` : "/rooms"} variant="secondary">
          Cancel
        </ButtonLink>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Saving…" : roomId ? "Save changes" : "Register room"}
        </Button>
      </div>
    </form>
  );
}
