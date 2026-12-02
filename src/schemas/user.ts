import { z } from "zod";
import { emailSchema, passwordSchema } from "./common";

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required.").max(128),
});
export type LoginInput = z.input<typeof loginSchema>;

/** Staff accounts. Professional accounts are created through the professional registration flow. */
export const createUserSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(120),
  email: emailSchema,
  role: z.enum(["ADMIN", "RECEPTIONIST"], { message: "Select a role." }),
  password: passwordSchema,
});
export type CreateUserInput = z.input<typeof createUserSchema>;
