import { describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { AppError, ConflictError, NotFoundError, ValidationError, normalizeError } from "@/lib/errors";

describe("normalizeError", () => {
  it("passes AppErrors through unchanged", () => {
    const error = new NotFoundError("Patient");
    expect(normalizeError(error)).toBe(error);
  });

  it("converts Zod errors into field-level validation errors", () => {
    const result = z.object({ name: z.string().min(2, "Too short") }).safeParse({ name: "a" });
    const error = normalizeError(result.error);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.fieldErrors).toEqual({ name: ["Too short"] });
  });

  it("converts unique-constraint violations into conflicts", () => {
    const prismaError = new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
      code: "P2002",
      clientVersion: "test",
      meta: { target: ["clinicId", "email"] },
    });
    const error = normalizeError(prismaError);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.fieldErrors?.email?.[0]).toMatch(/already in use/);
  });

  it("recognises appointment exclusion-constraint violations", () => {
    const error = normalizeError(
      new Error('conflicting key value violates exclusion constraint "Appointment_room_no_overlap"'),
    );
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toMatch(/room is already reserved/);
  });

  it("hides unexpected errors behind a generic message", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = normalizeError(new Error("connection string leaked: postgres://secret"));
    expect(error).toBeInstanceOf(AppError);
    expect(error.code).toBe("INTERNAL_ERROR");
    expect(error.message).not.toContain("secret");
    spy.mockRestore();
  });
});
