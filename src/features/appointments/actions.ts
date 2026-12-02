"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/lib/action";
import { requireActionActor } from "@/lib/auth/session";
import type { AppointmentAction } from "@/domain/appointment-status";
import { appointmentService } from "@/services/appointment.service";
import { patientService } from "@/services/patient.service";

function revalidateAppointment(id: string) {
  revalidatePath("/appointments");
  revalidatePath(`/appointments/${id}`);
  revalidatePath("/dashboard");
}

export async function createAppointmentAction(input: unknown) {
  return runAction(async () => {
    const actor = await requireActionActor();
    const appointment = await appointmentService.create(actor, input);
    revalidateAppointment(appointment.id);
    return { id: appointment.id };
  });
}

export async function rescheduleAppointmentAction(id: string, input: unknown) {
  return runAction(async () => {
    const actor = await requireActionActor();
    await appointmentService.reschedule(actor, id, input);
    revalidateAppointment(id);
    return { id };
  });
}

export async function updateAppointmentDetailsAction(id: string, input: unknown) {
  return runAction(async () => {
    const actor = await requireActionActor();
    await appointmentService.updateDetails(actor, id, input);
    revalidateAppointment(id);
    return { id };
  });
}

export async function transitionAppointmentAction(id: string, action: AppointmentAction, input?: unknown) {
  return runAction(async () => {
    const actor = await requireActionActor();
    const updated = await appointmentService.transition(actor, id, action, input);
    revalidateAppointment(id);
    return { id, status: updated.status };
  });
}

export async function searchPatientsAction(query: string) {
  return runAction(async () => {
    const actor = await requireActionActor();
    return patientService.quickSearch(actor, typeof query === "string" ? query : "");
  });
}
