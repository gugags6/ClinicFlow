import type { Actor } from "@/types";
import { professionalService } from "@/services/professional.service";
import { roomService } from "@/services/room.service";
import { clinicService } from "@/services/clinic.service";
import type { SchedulingProfessional } from "./appointment-form";

/** Reference data needed by the scheduling forms (server-side only). */
export async function loadSchedulingData(actor: Actor) {
  const [professionals, rooms, timeZone] = await Promise.all([
    professionalService.listActive(actor),
    roomService.listActive(actor),
    clinicService.getTimezone(actor.clinicId),
  ]);
  return {
    timeZone,
    rooms: rooms.map((r) => ({ id: r.id, name: r.name })),
    professionals: professionals.map<SchedulingProfessional>((p) => ({
      id: p.id,
      name: p.user.name,
      defaultDurationMinutes: p.defaultDurationMinutes,
      availability: p.availability.map((a) => ({ weekday: a.weekday, startMinute: a.startMinute, endMinute: a.endMinute })),
    })),
  };
}
