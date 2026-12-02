import { z } from "zod";
import { AppointmentType } from "@prisma/client";
import { dateStringSchema, idSchema, optionalText, timeStringSchema } from "./common";
import { timeToMinutes } from "@/lib/time";

const optionalId = z.union([z.literal(""), idSchema]).optional();
const optionalTime = z.union([z.literal(""), timeStringSchema]).optional();

const preferredWindowOk = (v: { preferredStart?: string; preferredEnd?: string }) => {
  if (!v.preferredStart && !v.preferredEnd) return true;
  if (!v.preferredStart || !v.preferredEnd) return false;
  return timeToMinutes(v.preferredEnd) > timeToMinutes(v.preferredStart);
};
const preferredIssue = { message: "Give both preferred times, with the end after the start.", path: ["preferredEnd"] };

const searchFields = {
  patientId: optionalId,
  professionalId: optionalId,
  specialtyId: optionalId,
  date: dateStringSchema,
  days: z.coerce.number<string | number>().int().min(1).max(31).default(7),
  durationMinutes: z.coerce.number<string | number>().int().min(5).max(480),
  requiresRoom: z.boolean().default(false),
  preferredStart: optionalTime,
  preferredEnd: optionalTime,
};

export const slotSearchSchema = z
  .object({ ...searchFields, limit: z.coerce.number<string | number>().int().min(1).max(50).default(8) })
  .refine(preferredWindowOk, preferredIssue);
export type SlotSearchInput = z.input<typeof slotSearchSchema>;
export type SlotSearch = z.output<typeof slotSearchSchema>;

export const bookFirstAvailableSchema = z
  .object({ ...searchFields, patientId: idSchema, type: z.enum(AppointmentType), notes: optionalText(2000) })
  .refine(preferredWindowOk, preferredIssue);
export type BookFirstAvailableInput = z.input<typeof bookFirstAvailableSchema>;

export const waitlistEntrySchema = z
  .object({
    patientId: idSchema,
    specialtyId: optionalId,
    professionalId: optionalId,
    durationMinutes: z.coerce.number<string | number>().int().min(5, "Minimum 5 minutes.").max(480, "Maximum 480 minutes."),
    earliestDate: dateStringSchema,
    latestDate: dateStringSchema,
    preferredStart: optionalTime,
    preferredEnd: optionalTime,
    requiresRoom: z.boolean().default(false),
    priority: z.coerce.number<string | number>().int().min(1).max(3),
    notes: optionalText(1000),
  })
  .refine((v) => v.latestDate >= v.earliestDate, { message: "Latest date must be on or after the earliest date.", path: ["latestDate"] })
  .refine(preferredWindowOk, preferredIssue);
export type WaitlistEntryInput = z.input<typeof waitlistEntrySchema>;

export const allocationRangeSchema = z
  .object({ from: dateStringSchema, to: dateStringSchema })
  .refine((v) => v.to >= v.from, { message: "End date must be on or after the start date.", path: ["to"] });

export const applyPlanSchema = z.object({
  assignments: z
    .array(
      z.object({
        entryId: idSchema,
        professionalId: idSchema,
        roomId: z.string().nullable(),
        date: dateStringSchema,
        startTime: timeStringSchema,
        endTime: timeStringSchema,
      }),
    )
    .min(1, "The plan is empty.")
    .max(200),
});
export type ApplyPlanInput = z.input<typeof applyPlanSchema>;
