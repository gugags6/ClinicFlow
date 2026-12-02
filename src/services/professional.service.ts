import { validate } from "@/lib/validation";
import { transaction } from "@/lib/transaction";
import { prisma, type DbClient } from "@/lib/db";
import { BusinessRuleError, NotFoundError, ValidationError } from "@/lib/errors";
import { assertCan } from "@/lib/permissions";
import { timeToMinutes } from "@/lib/time";
import { blankToNull, paginate } from "@/lib/utils";
import { findInvalidWindow } from "@/domain/scheduling";
import { TERMINAL_STATUSES } from "@/domain/appointment-status";
import { professionalRepository, specialtyRepository } from "@/repositories/professional.repository";
import { userRepository } from "@/repositories/user.repository";
import { listQuerySchema, type ListQuery } from "@/schemas/common";
import {
  availabilityEndMinutes,
  availabilitySchema,
  createProfessionalSchema,
  specialtySchema,
  updateProfessionalSchema,
} from "@/schemas/professional";
import { recordActivity } from "./activity.service";
import { hashPassword } from "./user.service";
import type { Actor } from "@/types";

async function assertSpecialtiesBelongToClinic(clinicId: string, ids: string[], db: DbClient) {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return unique;
  const count = await specialtyRepository.countInClinic(clinicId, unique, db);
  if (count !== unique.length) {
    throw new ValidationError("One or more specialties do not exist.", { specialtyIds: ["Invalid specialty."] });
  }
  return unique;
}

export const professionalService = {
  async list(actor: Actor, query: ListQuery & { specialtyId?: string } = {}) {
    assertCan(actor, "professional:read");
    const { q, page, pageSize } = validate(listQuerySchema, query);
    const { items, total } = await professionalRepository.search({
      clinicId: actor.clinicId,
      query: q,
      specialtyId: query.specialtyId,
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return paginate(items, total, page, pageSize);
  },

  /** Active professionals with their availability (used by scheduling forms and filters). */
  listActive(actor: Actor) {
    assertCan(actor, "professional:read");
    return professionalRepository.listActive(actor.clinicId);
  },

  async get(actor: Actor, id: string) {
    assertCan(actor, "professional:read");
    const professional = await professionalRepository.findById(actor.clinicId, id);
    if (!professional) throw new NotFoundError("Professional");
    return professional;
  },

  /** Creates the login account (role PROFESSIONAL) and the professional profile atomically. */
  async create(actor: Actor, input: unknown) {
    assertCan(actor, "professional:write");
    const data = validate(createProfessionalSchema, input);
    const passwordHash = await hashPassword(data.password);

    return transaction(async (tx) => {
      const specialtyIds = await assertSpecialtiesBelongToClinic(actor.clinicId, data.specialtyIds, tx);
      const user = await userRepository.create(
        { clinicId: actor.clinicId, name: data.name, email: data.email, role: "PROFESSIONAL", passwordHash },
        tx,
      );
      const professional = await tx.professional.create({
        data: {
          clinicId: actor.clinicId,
          userId: user.id,
          licenseNumber: blankToNull(data.licenseNumber),
          phone: blankToNull(data.phone),
          bio: blankToNull(data.bio),
          defaultDurationMinutes: data.defaultDurationMinutes,
          specialties: { connect: specialtyIds.map((id) => ({ id })) },
        },
      });
      await recordActivity(
        actor,
        {
          action: "professional.created",
          entityType: "Professional",
          entityId: professional.id,
          summary: `Registered professional ${data.name}`,
        },
        tx,
      );
      return professional;
    });
  },

  async update(actor: Actor, id: string, input: unknown) {
    assertCan(actor, "professional:write");
    const data = validate(updateProfessionalSchema, input);

    return transaction(async (tx) => {
      const existing = await professionalRepository.findById(actor.clinicId, id, tx);
      if (!existing) throw new NotFoundError("Professional");
      const specialtyIds = await assertSpecialtiesBelongToClinic(actor.clinicId, data.specialtyIds, tx);

      if (existing.user.isActive && !data.isActive) {
        const upcoming = await tx.appointment.count({
          where: {
            professionalId: id,
            startsAt: { gte: new Date() },
            status: { notIn: [...TERMINAL_STATUSES] },
          },
        });
        if (upcoming > 0) {
          throw new BusinessRuleError(
            `This professional has ${upcoming} upcoming appointment(s). Reschedule or cancel them before deactivating.`,
          );
        }
      }

      await userRepository.update(existing.userId, { name: data.name, email: data.email, isActive: data.isActive }, tx);
      const professional = await tx.professional.update({
        where: { id },
        data: {
          licenseNumber: blankToNull(data.licenseNumber),
          phone: blankToNull(data.phone),
          bio: blankToNull(data.bio),
          defaultDurationMinutes: data.defaultDurationMinutes,
          specialties: { set: specialtyIds.map((sid) => ({ id: sid })) },
        },
      });
      await recordActivity(
        actor,
        { action: "professional.updated", entityType: "Professional", entityId: id, summary: `Updated professional ${data.name}` },
        tx,
      );
      return professional;
    });
  },

  /**
   * Replaces the professional's weekly working hours. Existing appointments are not modified; the new
   * hours apply to appointments created or rescheduled afterwards.
   */
  async setAvailability(actor: Actor, professionalId: string, input: unknown) {
    assertCan(actor, "availability:write");
    const { windows } = validate(availabilitySchema, input);
    const normalized = windows
      .map((w) => ({
        weekday: w.weekday,
        startMinute: timeToMinutes(w.startTime),
        endMinute: availabilityEndMinutes(w.endTime),
      }))
      .sort((a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute);

    const invalid = findInvalidWindow(normalized);
    if (invalid) throw new ValidationError(invalid.reason, { windows: [invalid.reason] });

    return transaction(async (tx) => {
      const professional = await professionalRepository.findById(actor.clinicId, professionalId, tx);
      if (!professional) throw new NotFoundError("Professional");
      await professionalRepository.replaceAvailability(professionalId, normalized, tx);
      await recordActivity(
        actor,
        {
          action: "professional.availability_updated",
          entityType: "Professional",
          entityId: professionalId,
          summary: `Updated working hours of ${professional.user.name}`,
        },
        tx,
      );
      return normalized;
    });
  },

  /** Count of future, still-active appointments (shown before deactivation). */
  countUpcoming(actor: Actor, professionalId: string) {
    assertCan(actor, "professional:read");
    return prisma.appointment.count({
      where: {
        clinicId: actor.clinicId,
        professionalId,
        startsAt: { gte: new Date() },
        status: { notIn: [...TERMINAL_STATUSES] },
      },
    });
  },
};

export const specialtyService = {
  list(actor: Actor) {
    assertCan(actor, "professional:read");
    return specialtyRepository.list(actor.clinicId);
  },

  async create(actor: Actor, input: unknown) {
    assertCan(actor, "specialty:write");
    const data = validate(specialtySchema, input);
    return transaction(async (tx) => {
      const specialty = await tx.specialty.create({
        data: { clinicId: actor.clinicId, name: data.name, description: blankToNull(data.description) },
      });
      await recordActivity(
        actor,
        { action: "specialty.created", entityType: "Specialty", entityId: specialty.id, summary: `Created specialty ${data.name}` },
        tx,
      );
      return specialty;
    });
  },

  async update(actor: Actor, id: string, input: unknown) {
    assertCan(actor, "specialty:write");
    const data = validate(specialtySchema, input);
    return transaction(async (tx) => {
      const existing = await specialtyRepository.findById(actor.clinicId, id, tx);
      if (!existing) throw new NotFoundError("Specialty");
      const specialty = await tx.specialty.update({
        where: { id },
        data: { name: data.name, description: blankToNull(data.description) },
      });
      await recordActivity(
        actor,
        { action: "specialty.updated", entityType: "Specialty", entityId: id, summary: `Updated specialty ${data.name}` },
        tx,
      );
      return specialty;
    });
  },

  /** Deleting a specialty detaches it from professionals; it does not affect appointments. */
  async delete(actor: Actor, id: string) {
    assertCan(actor, "specialty:write");
    return transaction(async (tx) => {
      const existing = await specialtyRepository.findById(actor.clinicId, id, tx);
      if (!existing) throw new NotFoundError("Specialty");
      await tx.specialty.delete({ where: { id } });
      await recordActivity(
        actor,
        { action: "specialty.deleted", entityType: "Specialty", entityId: id, summary: `Deleted specialty ${existing.name}` },
        tx,
      );
    });
  },
};
