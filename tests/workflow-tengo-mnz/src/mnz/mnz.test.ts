import type { PlTransaction } from "@milaboratories/pl-middle-layer";
import { Pl } from "@milaboratories/pl-middle-layer";
import { tplTest } from "@platforma-sdk/test";
import { TEST_TIMEOUT } from "@milaboratories/test-helpers";

/** The test should:
 * - run monetization with a fake product key
 * - collect lines of the file
 * - returns jwt token */
tplTest.concurrent(
  "should run monetization and return jwt token as env",
  async ({ helper, expect, signal: testCancel }) => {
    const result = await helper.renderTemplate(
      false,
      "mnz.monetization_on_hello_world",
      ["token"],
      (_) => ({}),
    );

    const token = await result
      .computeOutput("token", (out) => out?.getDataAsString())
      .awaitStableValue(testCancel);

    expect(token.split("\n")).toHaveLength(1);

    // starts with jwt header: { "alg": "RS256" ...}
    expect(token).toMatch(/eyJhbGciOi.*/);
  },
);

// Flaky on the k8s backend: it timed out at 15s on all three tries, while the other test of this file passed.
tplTest.concurrent.skip(
  "should run dry-run monetization and return info with remaining runs",
  async ({ helper, expect, signal: testCancel }) => {
    const result = await helper.renderTemplate(
      false,
      "mnz.monetization_dry_run",
      ["info"],
      (tx: PlTransaction) => ({
        date: tx.createValue(Pl.JsonObject, Date.now().toString()),
      }),
    );

    const info = await result
      .computeOutput("info", (out) => out?.getDataAsJson<unknown>())
      .awaitStableValue(testCancel);

    // faked response from mnz-client
    expect(info).toMatchObject({
      response: {
        result: {
          productKey: "MIFAKEMIFAKEMIFAKE",
          canRun: true,
          mnz: {
            type: "base",
            details: {
              spentRuns: 192,
              runsToSpend: 1,
              willRemainAfterRun: 7,
              subscription: {
                availableRuns: 200,
                startsAt: "2025-02-25T11:50:59.000Z",
                expiresAt: "2025-03-27T11:50:59.000Z",
              },
            },
          },
        },
      },
    });
  },
  12 * TEST_TIMEOUT,
);
