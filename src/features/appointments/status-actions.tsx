"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/form";
import { Alert } from "@/components/ui/primitives";
import { ACTION_LABEL, type AppointmentAction } from "@/domain/appointment-status";
import { transitionAppointmentAction } from "./actions";

const VARIANT: Record<AppointmentAction, "primary" | "secondary" | "danger"> = {
  confirm: "primary",
  check_in: "primary",
  start: "primary",
  complete: "primary",
  no_show: "secondary",
  cancel: "danger",
};

/**
 * Lifecycle buttons. The server decides which actions are offered (valid transition AND permitted for
 * the role); the service re-validates everything when an action is submitted.
 */
export function StatusActions({ appointmentId, actions }: { appointmentId: string; actions: AppointmentAction[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, startTransition] = useTransition();

  const run = (action: AppointmentAction, input?: unknown) =>
    startTransition(async () => {
      setError(null);
      const result = await transitionAppointmentAction(appointmentId, action, input);
      if (!result.ok) {
        setError(result.error.fieldErrors?.reason?.[0] ?? result.error.message);
        return;
      }
      setCancelling(false);
      setReason("");
      router.refresh();
    });

  if (actions.length === 0) return null;

  return (
    <div className="space-y-3">
      {error && <Alert>{error}</Alert>}
      <div className="flex flex-wrap gap-2">
        {actions
          .filter((a) => a !== "cancel")
          .map((action) => (
            <Button key={action} variant={VARIANT[action]} disabled={pending} onClick={() => run(action)}>
              {ACTION_LABEL[action]}
            </Button>
          ))}
        {actions.includes("cancel") && !cancelling && (
          <Button variant="danger" disabled={pending} onClick={() => setCancelling(true)}>
            Cancel appointment
          </Button>
        )}
      </div>
      {cancelling && (
        <form
          className="space-y-3 rounded-lg border border-red-200 bg-red-50/50 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            run("cancel", { reason });
          }}
        >
          <Field id="cancel-reason" label="Cancellation reason" required>
            <Textarea id="cancel-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" variant="danger" disabled={pending}>
              Confirm cancellation
            </Button>
            <Button variant="secondary" onClick={() => setCancelling(false)} disabled={pending}>
              Keep appointment
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
