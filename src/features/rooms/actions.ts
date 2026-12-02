"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/lib/action";
import { requireActionActor } from "@/lib/auth/session";
import { roomService } from "@/services/room.service";

export async function createRoomAction(input: unknown) {
  return runAction(async () => {
    const actor = await requireActionActor();
    const room = await roomService.create(actor, input);
    revalidatePath("/rooms");
    return { id: room.id };
  });
}

export async function updateRoomAction(id: string, input: unknown) {
  return runAction(async () => {
    const actor = await requireActionActor();
    await roomService.update(actor, id, input);
    revalidatePath("/rooms");
    revalidatePath(`/rooms/${id}`);
    return { id };
  });
}
