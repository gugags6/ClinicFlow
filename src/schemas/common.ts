import { z } from "zod";
import { isValidDateString, isValidTimeString } from "@/lib/time";

export const idSchema = z.string().trim().min(1, "Required.").max(64);

export const dateStringSchema = z
  .string()
  .trim()
  .refine(isValidDateString, { message: "Enter a valid date." });

export const timeStringSchema = z
  .string()
  .trim()
  .refine(isValidTimeString, { message: "Enter a valid time (HH:mm)." });

/** Optional free text: blank strings are allowed and stored as null by the services. */
export const optionalText = (max: number) =>
  z.string().trim().max(max, `Must be at most ${max} characters.`).optional();

/** Trims and lower-cases before validating, so " Ana@Example.com " is accepted and stored normalised. */
export const emailSchema = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address."));

export const optionalEmail = z.union([z.literal(""), emailSchema]).optional();

export const phoneSchema = z
  .string()
  .trim()
  .min(7, "Enter a valid phone number.")
  .max(25, "Enter a valid phone number.")
  .regex(/^\+?[0-9()\-.\s]+$/, "Phone numbers may contain digits, spaces, +, -, ( and ).");

export const passwordSchema = z
  .string()
  .min(10, "Password must be at least 10 characters.")
  .max(128, "Password must be at most 128 characters.")
  .regex(/[A-Za-z]/, "Password must contain a letter.")
  .regex(/[0-9]/, "Password must contain a number.");

export const listQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
});
export type ListQuery = z.input<typeof listQuerySchema>;
