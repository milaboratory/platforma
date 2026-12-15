import type { LoginMethod } from "@milaboratories/pl-client";
import { describe, expect, it } from "vitest";
import { pickLoginMethod } from "./verify_context";

const basic = (id: string): LoginMethod => ({ kind: "basic", id, title: id, description: "" });
const sso = (id: string) => ({ kind: "sso", id }) as unknown as LoginMethod;

describe("pickLoginMethod", () => {
  const methods = [basic("admin"), basic("users"), sso("okta")];

  it("takes-the-default-of-the-backend-when-not-set", () => {
    expect(pickLoginMethod(methods, undefined)).toBeUndefined();
  });

  it("takes-the-method-with-the-id", () => {
    expect(pickLoginMethod(methods, "users")?.id).toBe("users");
    expect(pickLoginMethod(methods, "okta")?.id).toBe("okta");
  });

  it("takes-the-first-method-of-the-kind", () => {
    expect(pickLoginMethod(methods, "sso")?.id).toBe("okta");
    expect(pickLoginMethod(methods, "ldap")?.id).toBe("admin");
    expect(pickLoginMethod(methods, "htpasswd")?.id).toBe("admin");
  });

  it("prefers-the-id-to-the-kind", () => {
    expect(pickLoginMethod([basic("admin"), sso("sso")], "sso")?.kind).toBe("sso");
    expect(pickLoginMethod([sso("okta"), basic("ldap")], "ldap")?.id).toBe("ldap");
  });

  it("names-the-methods-when-none-fits", () => {
    expect(() => pickLoginMethod([basic("admin")], "sso")).toThrow("it has: admin (basic)");
  });
});
