import { describe, expect, test } from "vitest";
import { connectionStatusResult } from "./connection";

describe("get_connection_status", () => {
  test("gives the status the application reports", async () => {
    const result = await connectionStatusResult(
      async () => ({ connected: true, addr: "http://localhost:6345", login: "user" }),
      () => false,
    );
    expect(JSON.parse(result.content[0].text)).toEqual({
      connected: true,
      addr: "http://localhost:6345",
      login: "user",
    });
  });

  test("without the application's callback, says only whether there is a backend", async () => {
    const result = await connectionStatusResult(undefined, () => true);
    const status = JSON.parse(result.content[0].text);
    expect(status).toMatchObject({ connected: true });
    expect(status.note).toContain("does not report its connection");
    expect(Object.keys(status).sort()).toEqual(["connected", "note"]);
  });
});
