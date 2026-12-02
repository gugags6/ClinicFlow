import { z } from "zod";
import { dateStringSchema, optionalEmail, optionalText, phoneSchema } from "./common";

export const patientSchema = z.object({
  fullName: z.string().trim().min(2, "Name must be at least 2 characters.").max(120),
  email: optionalEmail,
  phone: phoneSchema,
  dateOfBirth: dateStringSchema.refine(
    (v) => v >= "1900-01-01" && v <= new Date().toISOString().slice(0, 10),
    { message: "Date of birth must be between 1900 and today." },
  ),
  notes: optionalText(2000),
});

export type PatientInput = z.input<typeof patientSchema>;
export type PatientData = z.output<typeof patientSchema>;
