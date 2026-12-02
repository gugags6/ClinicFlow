import { validate } from "@/lib/validation";
import { transaction } from "@/lib/transaction";
import { NotFoundError } from "@/lib/errors";
import { assertCan, isScopedToOwnSchedule } from "@/lib/permissions";
import { blankToNull, paginate } from "@/lib/utils";
import { patientRepository } from "@/repositories/patient.repository";
import { appointmentRepository } from "@/repositories/appointment.repository";
import { listQuerySchema, type ListQuery } from "@/schemas/common";
import { patientSchema, type PatientData } from "@/schemas/patient";
import { recordActivity } from "./activity.service";
import type { Actor } from "@/types";

function toRecord(data: PatientData) {
  return {
    fullName: data.fullName,
    email: blankToNull(data.email),
    phone: data.phone,
    // Date-only value stored at UTC midnight.
    dateOfBirth: new Date(`${data.dateOfBirth}T00:00:00.000Z`),
    notes: blankToNull(data.notes),
  };
}

/** Professionals only see patients they have appointments with. */
function scopeProfessionalId(actor: Actor): string | undefined {
  if (!isScopedToOwnSchedule(actor)) return undefined;
  // A professional-role user without a professional profile sees nothing.
  return actor.professionalId ?? "__none__";
}

export const patientService = {
  async list(actor: Actor, query: ListQuery = {}) {
    assertCan(actor, "patient:read");
    const { q, page, pageSize } = validate(listQuerySchema, query);
    const { items, total } = await patientRepository.search({
      clinicId: actor.clinicId,
      query: q,
      professionalId: scopeProfessionalId(actor),
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return paginate(items, total, page, pageSize);
  },

  /** Lightweight lookup used by the appointment form's patient picker. */
  async quickSearch(actor: Actor, query: string) {
    assertCan(actor, "appointment:write");
    const { items } = await patientRepository.search({
      clinicId: actor.clinicId,
      query: query.trim().slice(0, 100) || undefined,
      skip: 0,
      take: 10,
    });
    return items.map((p) => ({ id: p.id, fullName: p.fullName, phone: p.phone, email: p.email }));
  },

  async get(actor: Actor, id: string) {
    assertCan(actor, "patient:read");
    const patient = await patientRepository.findById(actor.clinicId, id);
    if (!patient) throw new NotFoundError("Patient");
    const professionalId = scopeProfessionalId(actor);
    if (professionalId && !(await patientRepository.hasAppointmentWithProfessional(id, professionalId))) {
      throw new NotFoundError("Patient");
    }
    return patient;
  },

  /** Appointment history of a patient, newest first (scoped for professionals). */
  async appointmentHistory(actor: Actor, patientId: string, page = 1, pageSize = 10) {
    await this.get(actor, patientId);
    const { items, total } = await appointmentRepository.search(
      { clinicId: actor.clinicId, patientId, professionalId: scopeProfessionalId(actor) },
      { skip: (page - 1) * pageSize, take: pageSize, order: "desc" },
    );
    return paginate(items, total, page, pageSize);
  },

  async create(actor: Actor, input: unknown) {
    assertCan(actor, "patient:write");
    const data = validate(patientSchema, input);
    return transaction(async (tx) => {
      const patient = await patientRepository.create({ clinicId: actor.clinicId, ...toRecord(data) }, tx);
      await recordActivity(
        actor,
        { action: "patient.created", entityType: "Patient", entityId: patient.id, summary: `Registered patient ${patient.fullName}` },
        tx,
      );
      return patient;
    });
  },

  async update(actor: Actor, id: string, input: unknown) {
    assertCan(actor, "patient:write");
    const data = validate(patientSchema, input);
    return transaction(async (tx) => {
      const existing = await patientRepository.findById(actor.clinicId, id, tx);
      if (!existing) throw new NotFoundError("Patient");
      const patient = await patientRepository.update(id, toRecord(data), tx);
      await recordActivity(
        actor,
        { action: "patient.updated", entityType: "Patient", entityId: id, summary: `Updated patient ${patient.fullName}` },
        tx,
      );
      return patient;
    });
  },
};
