"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/primitives";
import type { ApplyPlanInput } from "@/schemas/scheduling";
import { applyAllocationPlanAction } from "./actions";

/** Books the whole plan atomically; if the calendar changed since planning, asks to re-plan. */
export function ApplyPlanButton({ assignments }: { assignments: ApplyPlanInput["assignments"] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <div className="space-y-3">
      {error && (
        <Alert title="The plan could not be applied">
          {error} Nothing was booked — refresh the page to compute a new plan.
        </Alert>
      )}
      <Button
        disabled={pending || assignments.length === 0}
        onClick={() =>
          startTransition(async () => {
            setError(null);
            const result = await applyAllocationPlanAction({ assignments });
            if (result.ok) router.push(`/waitlist?booked=${result.data.booked}`);
            else setError(result.error.message);
          })
        }
      >
        {pending ? "Booking…" : `Book ${assignments.length} appointment(s)`}
      </Button>
    </div>
  );
}
