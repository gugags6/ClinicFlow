"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/lib/action";
import { requireActionActor } from "@/lib/auth/session";
import { professionalService, specialtyService } from "@/services/professional.service";

export async function createProfessionalAction(input: unknown) {
  return runAction(async () => {
    const actor = await requireActionActor();
    const professional = await professionalService.create(actor, input);
    revalidatePath("/professionals");
    return { id: professional.id };
  });
}

export async function updateProfessionalAction(id: string, input: unknown) {
  return runAction(async () => {
    const actor = await requireActionActor();
    await professionalService.update(actor, id, input);
    revalidatePath("/professionals");
    revalidatePath(`/professionals/${id}`);
    return { id };
  });
}

export async function setAvailabilityAction(id: string, input: unknown) {
  return runAction(async () => {
    const actor = await requireActionActor();
    await professionalService.setAvailability(actor, id, input);
    revalidatePath(`/professionals/${id}`);
    return { id };
  });
}

export async function createSpecialtyAction(input: unknown) {
  return runAction(async () => {
    const actor = await requireActionActor();
    const specialty = await specialtyService.create(actor, input);
    revalidatePath("/specialties");
    return { id: specialty.id };
  });
}

export async function updateSpecialtyAction(id: string, input: unknown) {
  return runAction(async () => {
    const actor = await requireActionActor();
    await specialtyService.update(actor, id, input);
    revalidatePath("/specialties");
    return { id };
  });
}

export async function deleteSpecialtyAction(id: string) {
  return runAction(async () => {
    const actor = await requireActionActor();
    await specialtyService.delete(actor, id);
    revalidatePath("/specialties");
    return { id };
  });
}
