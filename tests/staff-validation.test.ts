import { describe, expect, it } from "vitest";
import { staffAccountSchema } from "@/lib/validation";

const validStaff = {
  full_name: "Test Staff",
  phone: "+91 (98765) 43210",
  email: "  STAFF@EXAMPLE.TEST ",
  role: "staff",
  password: "InitialStaff!2026",
  confirm_password: "InitialStaff!2026",
};

describe("staff account validation", () => {
  it("normalizes the staff contact fields", () => {
    expect(staffAccountSchema.parse(validStaff)).toMatchObject({
      phone: "+919876543210",
      email: "staff@example.test",
      role: "staff",
    });
  });

  it("rejects weak passwords, mismatches and owner promotion", () => {
    expect(staffAccountSchema.safeParse({ ...validStaff, password: "password", confirm_password: "password" }).success).toBe(false);
    expect(staffAccountSchema.safeParse({ ...validStaff, confirm_password: "DifferentStaff!2026" }).success).toBe(false);
    expect(staffAccountSchema.safeParse({ ...validStaff, role: "owner" }).success).toBe(false);
  });
});
