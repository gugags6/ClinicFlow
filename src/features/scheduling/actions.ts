"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/lib/action";
import { requireActionActor } from "@/lib/auth/session";
import { schedulingService } from "@/services/scheduling.service";
import { waitlistService } from "@/services/waitlist.service";

export async function suggestSlotsAction(input: unknown) {
  return runAction(async () => {
    const actor = await requireActionActor();
    return schedulingService.findSlots(actor, input);
  });
}

export async function createWaitlistEntryAction(input: unknown) {
  return runAction(async () => {
    const actor = await requireActionActor();
    const entry = await waitlistService.create(actor, input);
    revalidatePath("/waitlist");
    return { id: entry.id };
  });
}

export async function cancelWaitlistEntryAction(id: string) {
  return runAction(async () => {
    const actor = await requireActionActor();
    await waitlistService.cancel(actor, id);
    revalidatePath("/waitlist");
    return { id };
  });
}

export async function applyAllocationPlanAction(input: unknown) {
  return runAction(async () => {
    const actor = await requireActionActor();
    const result = await waitlistService.apply(actor, input);
    revalidatePath("/waitlist");
    revalidatePath("/appointments");
    revalidatePath("/dashboard");
    return result;
  });
}
