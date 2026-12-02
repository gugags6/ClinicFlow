import { z } from "zod";
import { emailSchema, idSchema, optionalText, passwordSchema, phoneSchema, timeStringSchema } from "./common";
import { timeToMinutes } from "@/lib/time";

const profileFields = {
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(120),
  email: emailSchema,
  licenseNumber: optionalText(40),
  phone: z.union([z.literal(""), phoneSchema]).optional(),
  bio: optionalText(1000),
  defaultDurationMinutes: z.coerce
    .number<string | number>()
    .int()
    .min(5, "Minimum 5 minutes.")
    .max(480, "Maximum 480 minutes."),
  specialtyIds: z.array(idSchema).max(20).default([]),
};

export const createProfessionalSchema = z.object({
  ...profileFields,
  password: passwordSchema,
});

export const updateProfessionalSchema = z.object({
  ...profileFields,
  isActive: z.boolean(),
});

export type CreateProfessionalInput = z.input<typeof createProfessionalSchema>;
export type UpdateProfessionalInput = z.input<typeof updateProfessionalSchema>;

export const availabilityWindowSchema = z
  .object({
    weekday: z.coerce.number<string | number>().int().min(0).max(6),
    startTime: timeStringSchema,
    endTime: z.union([timeStringSchema, z.literal("24:00")]),
  })
  .refine(
    (w) => !timeStringSchema.safeParse(w.startTime).success || endMinutes(w.endTime) > timeToMinutes(w.startTime),
    { message: "End time must be after start time.", path: ["endTime"] },
  );

function endMinutes(value: string): number {
  return value === "24:00" ? 1440 : timeToMinutes(value);
}

export const availabilitySchema = z.object({
  windows: z.array(availabilityWindowSchema).max(50),
});

export type AvailabilityInput = z.input<typeof availabilitySchema>;

export function availabilityEndMinutes(value: string): number {
  return endMinutes(value);
}

export const specialtySchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(80),
  description: optionalText(300),
});
export type SpecialtyInput = z.input<typeof specialtySchema>;
