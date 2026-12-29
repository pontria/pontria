import { describe, expect, it } from "vitest";
import { profilePasswordUpdate, profileUpdate, profileView } from "./profile";

describe("profile contracts", () => {
  it("normalizes the profile update and rejects invalid input", () => {
    const parsed = profileUpdate.parse({
      name: "  Camille Martin  ",
      email: "CAMILLE@Example.FR",
    });
    expect(parsed).toEqual({
      name: "Camille Martin",
      email: "camille@example.fr",
    });
    expect(
      profileUpdate.safeParse({ name: " ", email: "camille@example.fr" })
        .success,
    ).toBe(false);
    expect(
      profileUpdate.safeParse({ name: "Camille", email: "not-an-email" })
        .success,
    ).toBe(false);
    expect(
      profileUpdate.safeParse({
        name: "Camille",
        email: "camille@example.fr",
        role: "admin",
      }).success,
    ).toBe(false);
  });

  it("enforces password length rules", () => {
    expect(
      profilePasswordUpdate.safeParse({
        currentPassword: "old-password",
        newPassword: "a".repeat(12),
      }).success,
    ).toBe(true);
    expect(
      profilePasswordUpdate.safeParse({
        currentPassword: "old-password",
        newPassword: "too-short",
      }).success,
    ).toBe(false);
    expect(
      profilePasswordUpdate.safeParse({
        currentPassword: "",
        newPassword: "a".repeat(12),
      }).success,
    ).toBe(false);
  });

  it("validates the profile view", () => {
    expect(
      profileView.safeParse({
        name: "Camille Martin",
        email: "camille@example.fr",
        createdAt: new Date().toISOString(),
        role: "operator",
        workspaceName: "Pontria Dev",
        hasPassword: true,
      }).success,
    ).toBe(true);
  });
});
