"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/lib/action";
import { requireActionActor } from "@/lib/auth/session";
import { patientService } from "@/services/patient.service";

export async function createPatientAction(input: unknown) {
  return runAction(async () => {
    const actor = await requireActionActor();
    const patient = await patientService.create(actor, input);
    revalidatePath("/patients");
    return { id: patient.id };
  });
}

export async function updatePatientAction(id: string, input: unknown) {
  return runAction(async () => {
    const actor = await requireActionActor();
    const patient = await patientService.update(actor, id, input);
    revalidatePath("/patients");
    revalidatePath(`/patients/${id}`);
    return { id: patient.id };
  });
}
