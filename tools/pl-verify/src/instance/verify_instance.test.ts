import { describe, expect, it } from "vitest";
import { instanceCheckCatalog } from "./check_catalog";
import type { CheckResult } from "./check_result";
import { buildVerifyResultJson, passed, failed, skipped, warned } from "./check_result";
import {
  implementedInstanceChecks,
  pendingInstanceChecks,
  verifyInstance,
} from "./verify_instance";
import { verifyVerdict } from "./verify_report";
import { licenceTokenFromBody } from "./checks/sign_in_checks";

describe("instanceCheckCatalog", () => {
  it("has-the-35-checks-of-the-spec-with-unique-ids", () => {
    const ids = instanceCheckCatalog().map((c) => c.id);
    expect(ids).toHaveLength(35);
    expect(new Set(ids).size).toBe(35);
  });

  it("every-check-is-implemented-or-pending-never-both", () => {
    const implemented = implementedInstanceChecks();
    const pending = pendingInstanceChecks();
    for (const check of instanceCheckCatalog()) {
      const isImplemented = implemented.has(check.id);
      const isPending = pending.has(check.id);
      expect(isImplemented !== isPending, check.id).toBe(true);
    }
  });

  it("the-health-check-runs-first", () => {
    expect(instanceCheckCatalog()[0].id).toBe("INS-BE-01");
  });
});

describe("verifyInstance", () => {
  it("an-address-with-a-path-fails-the-address-check-and-runs-nothing", async () => {
    const results = await verifyInstance({ url: "https://example.com/pl", logger: console });
    const address = results.find((r) => r.check.id === "INS-USR-02");
    expect(address?.status).toBe("fail");
    expect(address?.message).toContain("Unexpected URL path");
    expect(results.filter((r) => r.status !== "skip")).toHaveLength(1);
  });

  it("a-cancelled-run-runs-no-check", async () => {
    const results = await verifyInstance({
      url: "http://127.0.0.1:1",
      logger: console,
      signal: AbortSignal.abort(),
    });
    expect(results).toHaveLength(instanceCheckCatalog().length);
    for (const result of results) expect(result.status, result.check.id).toBe("skip");
    expect(results[0].message).toBe("the run was cancelled");
  });
});

describe("result", () => {
  const catalog = instanceCheckCatalog();
  const result = (index: number, outcome: ReturnType<typeof passed>): CheckResult => ({
    ...outcome,
    check: catalog[index],
    elapsedMs: 1,
  });

  it("json-lists-failures-warnings-and-skips-with-reasons", () => {
    const results = [
      result(0, passed("ok")),
      result(1, failed("broken")),
      result(2, warned("soon")),
      result(3, skipped("no snapshot")),
    ];
    expect(buildVerifyResultJson(results)).toEqual({
      ok: false,
      failed: [{ id: catalog[1].id, name: catalog[1].name }],
      warnings: [{ id: catalog[2].id, name: catalog[2].name }],
      skipped: [{ id: catalog[3].id, name: catalog[3].name, reason: "no snapshot" }],
    });
    expect(verifyVerdict(results)).toBe("FAIL");
  });

  it("warnings-alone-pass-with-warnings", () => {
    const results = [result(0, passed("ok")), result(2, warned("soon"))];
    expect(buildVerifyResultJson(results).ok).toBe(true);
    expect(verifyVerdict(results)).toBe("PASS with warnings");
  });
});

describe("licenceTokenFromBody", () => {
  const encode = (s: string) => new TextEncoder().encode(s);

  it("unwraps-a-json-string", () => {
    expect(licenceTokenFromBody(encode('"I.abc.CPECUVF.sig"'))).toBe("I.abc.CPECUVF.sig");
  });

  it("keeps-a-bare-token", () => {
    expect(licenceTokenFromBody(encode("I.abc.CPECUVF.sig\n"))).toBe("I.abc.CPECUVF.sig");
  });
});
