import { Pl } from "@milaboratories/pl-middle-layer";
import { tplTest } from "@platforma-sdk/test";
import dedent from "dedent";
import { TEST_TIMEOUT } from "@milaboratories/test-helpers";

const tsv = dedent`
  a	b
  1	2
  3	4
`;

/**
 * exec.builder().writeFile / addFile honour { writable: true } by landing the
 * file as 0o600 in the workdir so the backend copies (instead of hardlinking
 * RO from the archive cache). The check below runs ptabler with a workflow
 * that read_csv's a second file then write_csv's over the landed one:
 *   - default (RO 0o400): pt must fail to open the file for writing
 *   - { writable: true } (RW 0o600): pt must succeed and the file content round-trips
 *
 * Requires a backend that honors per-file workdir fill perms (PR #1830 in
 * milaboratory/pl, post-3.5.0). Older backends are detected via
 * `pl.supportsWritableWorkdirFiles` and the test self-skips.
 */
tplTest.concurrent.for([
  { mode: "write" as const, writable: true },
  { mode: "write" as const, writable: false },
  { mode: "add" as const, writable: true },
  { mode: "add" as const, writable: false },
])(
  "exec.builder.$mode { writable: $writable } — pt overwrites input.tsv",
  async ({ mode, writable }, { helper, pl, expect, skip, signal: testCancel }) => {
    if (!pl.supportsWritableWorkdirFiles) {
      skip(
        `backend ${pl.serverInfo.coreVersion} predates workdir fill perm honoring (pl #1830); needs >3.5.0`,
      );
    }

    const result = await helper.renderTemplate(
      false,
      "exec.writable.pt_overwrite",
      ["result"],
      (tx) => ({
        mode: tx.createValue(Pl.JsonObject, JSON.stringify(mode)),
        writable: tx.createValue(Pl.JsonObject, JSON.stringify(writable)),
        tsv: tx.createValue(Pl.JsonObject, JSON.stringify(tsv)),
      }),
    );

    const out = result.computeOutput("result", (a) => a?.getDataAsString());
    const settled = await out.awaitStableValue(testCancel).catch((e: Error) => e);

    if (writable) {
      // RW: backend lands data.tsv as 0o600, pt opens for write, no error.
      // Report the message rather than the type: toBeInstanceOf prints only that the
      // value was an Error, so the reason pt could not write never reached the failure
      // output and the k8s run could not be told apart from a slow one.
      if (settled instanceof Error) {
        expect.fail(`pt failed with { writable: true }: ${settled.message}`);
      }
      expect(settled).toBeTypeOf("string");
      expect((settled as string).trimEnd()).toBe(tsv);
    } else {
      // RO: backend lands data.tsv as 0o400 (hardlinked from archive cache).
      // pt's write_csv must hit EACCES, exec must surface the non-zero exit.
      // A bus error also exits non-zero, so it is ruled out by name — it meant
      // the workflow truncated a file it was still reading, not a denied write.
      expect(settled).toBeInstanceOf(Error);
      expect((settled as Error).message).toMatch(/Exited with code 1\./);
      expect((settled as Error).message).not.toMatch(/Bus error/);
    }
  },
  // A Kubernetes deploy runs each command as its own Job, and the measured cost of one
  // of these cases there is around 143s — a pod scheduled, an image pulled and ptabler
  // run to completion, twice over in 'add' mode. The budget is set above that so a slow
  // run reports whatever the command actually did; at 15s, and then at 60s, every such
  // case came back as a bare timeout and hid its own error.
  60 * TEST_TIMEOUT,
);
