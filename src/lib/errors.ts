import { Prisma } from "@prisma/client";
import { ZodError, z } from "zod";

export type ErrorCode =
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "CONFLICT"
  | "FORBIDDEN"
  | "UNAUTHORIZED"
  | "BUSINESS_RULE"
  | "INTERNAL_ERROR";

/** Base class for expected, user-presentable errors raised by the service layer. */
export class AppError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends AppError {
  constructor(message = "Some fields are invalid.", fieldErrors?: Record<string, string[]>) {
    super("VALIDATION_ERROR", message, fieldErrors);
  }
}

export class NotFoundError extends AppError {
  constructor(entity: string) {
    super("NOT_FOUND", `${entity} not found.`);
  }
}

export class ConflictError extends AppError {
  constructor(message: string, fieldErrors?: Record<string, string[]>) {
    super("CONFLICT", message, fieldErrors);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "You do not have permission to perform this action.") {
    super("FORBIDDEN", message);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "You must be signed in.") {
    super("UNAUTHORIZED", message);
  }
}

/** A request that is well-formed but violates a domain rule (e.g. an invalid status transition). */
export class BusinessRuleError extends AppError {
  constructor(message: string, fieldErrors?: Record<string, string[]>) {
    super("BUSINESS_RULE", message, fieldErrors);
  }
}

const EXCLUSION_MESSAGES: Record<string, string> = {
  Appointment_professional_no_overlap: "The professional already has an appointment during this time.",
  Appointment_room_no_overlap: "The room is already reserved during this time.",
};

const UNIQUE_FIELD_MESSAGES: Record<string, string> = {
  email: "This email is already in use.",
  name: "This name is already in use.",
  licenseNumber: "This license number is already registered.",
};

/** Converts any thrown value into an AppError so callers can handle errors uniformly. */
export function normalizeError(error: unknown): AppError {
  if (error instanceof AppError) return error;

  if (error instanceof ZodError) {
    const flat = z.flattenError(error);
    return new ValidationError(flat.formErrors[0] ?? "Some fields are invalid.", flat.fieldErrors as Record<string, string[]>);
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      const target = ([] as string[]).concat((error.meta?.target as string[] | string | undefined) ?? []);
      const field = target.find((t) => t in UNIQUE_FIELD_MESSAGES) ?? target[target.length - 1];
      const message = (field && UNIQUE_FIELD_MESSAGES[field]) ?? "A record with these values already exists.";
      return new ConflictError(message, field ? { [field]: [message] } : undefined);
    }
    if (error.code === "P2025") return new NotFoundError("Record");
    if (error.code === "P2003") return new ValidationError("A referenced record does not exist.");
  }

  // Exclusion-constraint violations (SQLSTATE 23P01) surface with the constraint name in the message.
  if (error instanceof Error) {
    // Booking lock not obtained within lock_timeout (SQLSTATE 55P03): the schedule is overloaded.
    if (/lock timeout|55P03/.test(error.message)) {
      return new ConflictError("The schedule is very busy right now. Please try again.");
    }
    for (const [constraint, message] of Object.entries(EXCLUSION_MESSAGES)) {
      if (error.message.includes(constraint)) return new ConflictError(message);
    }
  }

  console.error("[ClinicFlow] Unexpected error:", error);
  return new AppError("INTERNAL_ERROR", "An unexpected error occurred. Please try again.");
}
