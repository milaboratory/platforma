import { tplTest } from "@platforma-sdk/test";
import { TEST_TIMEOUT } from "@milaboratories/test-helpers";

/*
 * The temporary-directory contract, seen from inside the running command.
 *
 * A block asks for scratch space with no size — a real request for a temporary directory without a
 * device — and the command must find TMPDIR and TMP naming the same writable place that
 * {system.scratch.path} names. This holds on a current backend, which arranges it, and on one from
 * before the contract, where the SDK's compatibility wrapper does; the command cannot tell which,
 * and neither can this test. That is what makes it worth running against both.
 *
 * The template fails the command outright if either variable is unset, so a green run here means
 * the values arrived, not merely that the exec completed.
 *
 * Three backend shapes reach the same result here and the test cannot tell them apart, which is
 * the point: one that guarantees the directory itself, one from before scratch space existed, and
 * a 4.4.0-4.4.3 backend that reports scratch storage but gives a sizeless request no TMPDIR. The
 * last two get it from the SDK's wrapper. See exec.tmpdirCompat.isNeeded.
 */
tplTest(
  "tmpdir-and-scratch-path-agree",
  { timeout: 180 * TEST_TIMEOUT },
  async ({ helper, expect, signal: testCancel }) => {
    const result = await helper.renderTemplate(
      false,
      "exec.run.tmpdir_contract",
      ["tmpdir"],
      () => ({}),
    );

    const reported = await result
      .computeOutput("tmpdir", (a) => a?.getDataAsString())
      .awaitStableValue(testCancel);

    expect(reported).toBeDefined();

    const [tmpdir, tmp, scratchPath, scratchGiB, probe] = reported!.split(" ");

    // The probe file the command wrote and read back: proof the directory is writable, not just
    // that a path was set. On an old backend this is what shows the wrapper's mkdir -p ran.
    expect(probe).toBe("probe");

    expect(tmpdir).not.toHaveLength(0);
    expect(tmp).toBe(tmpdir);
    // Reported resolved by the template, so this compares directories rather than spellings: a
    // current backend renders {system.scratch.path} absolute, while the SDK's compatibility
    // wrapper can only rewrite it relative to the working directory.
    expect(scratchPath).toBe(tmpdir);

    // Wherever it is backed, the directory is the one the contract names.
    expect(tmpdir).toContain(".pl/tmp");

    // The size a sizeless request is answered with. A backend that renders the expression says 0
    // because 0 was asked for; one that has no such variable would kill the command outright, so
    // the SDK rewrites it to the same 0. Either way the block reads a number, not an error.
    expect(scratchGiB).toBe("0");
  },
);
