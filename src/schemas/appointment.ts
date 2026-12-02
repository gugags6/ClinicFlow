import { z } from "zod";
import { AppointmentStatus, AppointmentType } from "@prisma/client";
import { dateStringSchema, idSchema, optionalText, timeStringSchema } from "./common";
import { timeToMinutes } from "@/lib/time";

export const APPOINTMENT_TYPE_LABEL: Record<AppointmentType, string> = {
  CONSULTATION: "Consultation",
  FOLLOW_UP: "Follow-up",
  PROCEDURE: "Procedure",
  EXAMINATION: "Examination",
};

const endAfterStart = <T extends { startTime: string; endTime: string }>(v: T) => {
  const okStart = timeStringSchema.safeParse(v.startTime).success;
  const okEnd = timeStringSchema.safeParse(v.endTime).success;
  return !okStart || !okEnd || timeToMinutes(v.endTime) > timeToMinutes(v.startTime);
};
const endAfterStartIssue = { message: "End time must be after start time.", path: ["endTime"] };

/** Optional room selection: empty string means "no room". */
const optionalRoomId = z.union([z.literal(""), idSchema]).optional();

const slotFields = {
  professionalId: idSchema,
  roomId: optionalRoomId,
  date: dateStringSchema,
  startTime: timeStringSchema,
  endTime: timeStringSchema,
};

export const createAppointmentSchema = z
  .object({
    patientId: idSchema,
    ...slotFields,
    type: z.enum(AppointmentType, { message: "Select an appointment type." }),
    notes: optionalText(2000),
  })
  .refine(endAfterStart, endAfterStartIssue);

export const rescheduleAppointmentSchema = z.object(slotFields).refine(endAfterStart, endAfterStartIssue);

export const updateAppointmentDetailsSchema = z.object({
  roomId: optionalRoomId,
  type: z.enum(AppointmentType),
  notes: optionalText(2000),
});

export const cancelAppointmentSchema = z.object({
  reason: z.string().trim().min(3, "Please provide a short reason.").max(500),
});

export const appointmentFilterSchema = z.object({
  from: dateStringSchema.optional(),
  to: dateStringSchema.optional(),
  professionalId: idSchema.optional(),
  patientId: idSchema.optional(),
  roomId: idSchema.optional(),
  status: z.enum(AppointmentStatus).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(15),
});

export type CreateAppointmentInput = z.input<typeof createAppointmentSchema>;
export type CreateAppointmentData = z.output<typeof createAppointmentSchema>;
export type RescheduleAppointmentInput = z.input<typeof rescheduleAppointmentSchema>;
export type UpdateAppointmentDetailsInput = z.input<typeof updateAppointmentDetailsSchema>;
export type AppointmentFilter = z.input<typeof appointmentFilterSchema>;
