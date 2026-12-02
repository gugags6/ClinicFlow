import type { z } from "zod";
import { normalizeError } from "./errors";

/** Parses service input, raising a typed ValidationError (with field errors) instead of a raw ZodError. */
export function validate<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) throw normalizeError(result.error);
  return result.data;
}
