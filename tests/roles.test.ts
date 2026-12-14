import { describe, expect, test } from "bun:test";
import { DEFAULT_ROLE, hasRole, isRole, roleFromClaims, type Role } from "../src/lib/roles";

describe("role model", () => {
  test("recognizes every supported role", () => {
    const roles: Role[] = [
      "CUSTOMER",
      "ADMIN",
      "RESTAURANT_OWNER",
      "RESTAURANT_STAFF",
      "DELIVERY_PARTNER",
    ];
    for (const role of roles) expect(isRole(role)).toBe(true);
  });

  test("rejects unknown or malformed role values", () => {
    for (const bad of ["SUPERADMIN", "admin", "", null, undefined, 1, {}]) {
      expect(isRole(bad)).toBe(false);
    }
  });

  test("reads the role from app_metadata", () => {
    expect(roleFromClaims({ app_metadata: { role: "ADMIN" } })).toBe("ADMIN");
  });

  test("ignores user_metadata so users cannot self-escalate", () => {
    expect(roleFromClaims({ user_metadata: { role: "ADMIN" } })).toBe(DEFAULT_ROLE);
  });

  test("unknown app_metadata role falls back to CUSTOMER, never a privileged role", () => {
    expect(roleFromClaims({ app_metadata: { role: "GOD" } })).toBe("CUSTOMER");
    expect(roleFromClaims({ app_metadata: {} })).toBe("CUSTOMER");
    expect(roleFromClaims(null)).toBe("CUSTOMER");
    expect(roleFromClaims(undefined)).toBe("CUSTOMER");
  });

  test("hasRole checks membership only", () => {
    expect(hasRole("ADMIN", ["ADMIN"])).toBe(true);
    expect(hasRole("CUSTOMER", ["ADMIN"])).toBe(false);
    expect(hasRole("ADMIN", [])).toBe(false);
  });
});
