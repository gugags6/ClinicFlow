"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/lib/action";
import { requireActionActor } from "@/lib/auth/session";
import { userService } from "@/services/user.service";

export async function createUserAction(input: unknown) {
  return runAction(async () => {
    const actor = await requireActionActor();
    const user = await userService.create(actor, input);
    revalidatePath("/users");
    return { id: user.id };
  });
}

export async function setUserActiveAction(id: string, isActive: boolean) {
  return runAction(async () => {
    const actor = await requireActionActor();
    await userService.setActive(actor, id, Boolean(isActive));
    revalidatePath("/users");
    return { id };
  });
}
