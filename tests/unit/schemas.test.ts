import { describe, expect, it } from "vitest";
import { patientSchema } from "@/schemas/patient";
import { createAppointmentSchema, cancelAppointmentSchema } from "@/schemas/appointment";
import { availabilitySchema, createProfessionalSchema } from "@/schemas/professional";
import { generateTestPassword } from "../test-credentials";

const validPatient = {
  fullName: "Avery Sample",
  email: "avery@example.com",
  phone: "+1 (555) 010-0000",
  dateOfBirth: "1990-04-12",
  notes: "",
};

describe("patient validation", () => {
  it("accepts a valid patient and normalises email", () => {
    const parsed = patientSchema.parse({ ...validPatient, email: "  Avery@Example.COM " });
    expect(parsed.email).toBe("avery@example.com");
  });

  it("allows an empty email", () => {
    expect(patientSchema.safeParse({ ...validPatient, email: "" }).success).toBe(true);
  });

  it.each([
    ["fullName", ""],
    ["fullName", "A"],
    ["email", "not-an-email"],
    ["phone", "123"],
    ["phone", "call me maybe"],
    ["dateOfBirth", "2999-01-01"],
    ["dateOfBirth", "1850-01-01"],
    ["dateOfBirth", "1990-02-31"],
  ])("rejects invalid %s (%s)", (field, value) => {
    const result = patientSchema.safeParse({ ...validPatient, [field]: value });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path[0]).toBe(field);
  });

  it("limits administrative notes length", () => {
    expect(patientSchema.safeParse({ ...validPatient, notes: "x".repeat(2001) }).success).toBe(false);
  });
});

describe("appointment validation", () => {
  const valid = {
    patientId: "p1",
    professionalId: "pr1",
    roomId: "",
    date: "2030-01-07",
    startTime: "10:00",
    endTime: "10:30",
    type: "CONSULTATION",
    notes: "",
  };

  it("accepts a valid appointment", () => {
    expect(createAppointmentSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects an end time before or equal to the start time", () => {
    const result = createAppointmentSchema.safeParse({ ...valid, endTime: "10:00" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["endTime"]);
  });

  it("rejects malformed times, dates and unknown types", () => {
    expect(createAppointmentSchema.safeParse({ ...valid, startTime: "25:00" }).success).toBe(false);
    expect(createAppointmentSchema.safeParse({ ...valid, date: "2030-02-30" }).success).toBe(false);
    expect(createAppointmentSchema.safeParse({ ...valid, type: "SURGERY" }).success).toBe(false);
    expect(createAppointmentSchema.safeParse({ ...valid, patientId: "" }).success).toBe(false);
  });

  it("requires a cancellation reason", () => {
    expect(cancelAppointmentSchema.safeParse({ reason: "" }).success).toBe(false);
    expect(cancelAppointmentSchema.safeParse({ reason: "Patient is travelling" }).success).toBe(true);
  });
});

describe("professional validation", () => {
  const valid = {
    name: "Dr. Example",
    email: "dr@example.com",
    password: generateTestPassword(),
    defaultDurationMinutes: "30",
    specialtyIds: [],
  };

  it("coerces the default duration and enforces the password policy", () => {
    expect(createProfessionalSchema.parse(valid).defaultDurationMinutes).toBe(30);
    expect(createProfessionalSchema.safeParse({ ...valid, password: "a".repeat(5) + "1" }).success).toBe(false);
    expect(createProfessionalSchema.safeParse({ ...valid, password: "a".repeat(15) }).success).toBe(false);
  });

  it("validates availability windows", () => {
    expect(availabilitySchema.safeParse({ windows: [{ weekday: 1, startTime: "09:00", endTime: "12:00" }] }).success).toBe(true);
    expect(availabilitySchema.safeParse({ windows: [{ weekday: 1, startTime: "12:00", endTime: "09:00" }] }).success).toBe(false);
    expect(availabilitySchema.safeParse({ windows: [{ weekday: 8, startTime: "09:00", endTime: "12:00" }] }).success).toBe(false);
  });
});
