import { validate } from "@/lib/validation";
import { transaction } from "@/lib/transaction";
import { BusinessRuleError, NotFoundError } from "@/lib/errors";
import { assertCan, isScopedToOwnSchedule } from "@/lib/permissions";
import { zonedDayRange } from "@/lib/time";
import { blankToNull, paginate } from "@/lib/utils";
import { TERMINAL_STATUSES } from "@/domain/appointment-status";
import { roomRepository } from "@/repositories/room.repository";
import { appointmentRepository } from "@/repositories/appointment.repository";
import { listQuerySchema, type ListQuery } from "@/schemas/common";
import { roomSchema } from "@/schemas/room";
import { recordActivity } from "./activity.service";
import { clinicService } from "./clinic.service";
import type { Actor } from "@/types";

export const roomService = {
  async list(actor: Actor, query: ListQuery = {}) {
    assertCan(actor, "room:read");
    const { q, page, pageSize } = validate(listQuerySchema, query);
    const { items, total } = await roomRepository.search({
      clinicId: actor.clinicId,
      query: q,
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return paginate(items, total, page, pageSize);
  },

  listActive(actor: Actor) {
    assertCan(actor, "room:read");
    return roomRepository.listActive(actor.clinicId);
  },

  async get(actor: Actor, id: string) {
    assertCan(actor, "room:read");
    const room = await roomRepository.findById(actor.clinicId, id);
    if (!room) throw new NotFoundError("Room");
    return room;
  },

  /**
   * Room occupancy for a local calendar day — the "room availability" view. Professionals see the
   * time blocks but only the details of their own appointments.
   */
  async daySchedule(actor: Actor, roomId: string, date: string) {
    const room = await this.get(actor, roomId);
    const timeZone = await clinicService.getTimezone(actor.clinicId);
    const { start, end } = zonedDayRange(date, timeZone);
    const appointments = await appointmentRepository.listInRange({
      clinicId: actor.clinicId,
      roomId,
      from: start,
      to: end,
      statuses: ["SCHEDULED", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED"],
    });
    const scoped = isScopedToOwnSchedule(actor);
    return {
      room,
      timeZone,
      bookings: appointments.map((a) => ({
        id: a.id,
        startsAt: a.startsAt,
        endsAt: a.endsAt,
        status: a.status,
        visible: !scoped || a.professionalId === actor.professionalId,
        professionalName: a.professional.user.name,
        patientName: !scoped || a.professionalId === actor.professionalId ? a.patient.fullName : null,
      })),
    };
  },

  async create(actor: Actor, input: unknown) {
    assertCan(actor, "room:write");
    const data = validate(roomSchema, input);
    return transaction(async (tx) => {
      const room = await roomRepository.create(
        {
          clinicId: actor.clinicId,
          name: data.name,
          floor: blankToNull(data.floor),
          description: blankToNull(data.description),
          isActive: data.isActive,
        },
        tx,
      );
      await recordActivity(
        actor,
        { action: "room.created", entityType: "Room", entityId: room.id, summary: `Registered room ${room.name}` },
        tx,
      );
      return room;
    });
  },

  async update(actor: Actor, id: string, input: unknown) {
    assertCan(actor, "room:write");
    const data = validate(roomSchema, input);
    return transaction(async (tx) => {
      const existing = await roomRepository.findById(actor.clinicId, id, tx);
      if (!existing) throw new NotFoundError("Room");
      if (existing.isActive && !data.isActive) {
        const upcoming = await tx.appointment.count({
          where: { roomId: id, startsAt: { gte: new Date() }, status: { notIn: [...TERMINAL_STATUSES] } },
        });
        if (upcoming > 0) {
          throw new BusinessRuleError(
            `This room is reserved for ${upcoming} upcoming appointment(s). Reassign them before deactivating it.`,
          );
        }
      }
      const room = await roomRepository.update(
        id,
        {
          name: data.name,
          floor: blankToNull(data.floor),
          description: blankToNull(data.description),
          isActive: data.isActive,
        },
        tx,
      );
      await recordActivity(
        actor,
        { action: "room.updated", entityType: "Room", entityId: id, summary: `Updated room ${room.name}` },
        tx,
      );
      return room;
    });
  },
};
