import type { PlClient, SnapshotCreateState } from "@milaboratories/pl-client";
import { nsToMs, readTransitions } from "@milaboratories/pl-middle-layer";
import type { Transition } from "@milaboratories/pl-middle-layer";
import { formatDate, outputJsonLine, outputText } from "./output";
import type { OutputFormat } from "./output";

/** A line of the text format; the key is the same in each state that holds the report. */
type ProgressLine = { key: string; text: string };

export function assertSnapshotCreateSupported(pl: PlClient): void {
  if (pl.hasCapability("snapshotCreate:v1")) return;
  throw new Error(
    "Cannot start or watch a snapshot create: the Backend does not support snapshots " +
      "(no snapshotCreate:v1 capability).",
  );
}

/**
 * Prints the progress of a snapshot create until it ends: one line for each new report in the text
 * format, one JSON object for each state in the JSON format.
 * @throws if the create fails, or if the watch stops before the create ends.
 */
export async function followSnapshotCreate(
  pl: PlClient,
  snapshotId: string,
  format: OutputFormat,
): Promise<void> {
  let last: SnapshotCreateState | undefined;
  try {
    for await (const state of pl.watchSnapshotCreate(snapshotId)) {
      if (format === "json") outputJsonLine(toJsonState(snapshotId, state));
      else newProgressLines(state, last).forEach(({ text }) => outputText(text));
      last = state;
      if (state.finished) break;
    }
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    throw new Error(
      `The watch of snapshot ${snapshotId} failed: ${reason}. ` +
        `This does not stop the create. To follow it again, run: pl-cli admin snapshot watch ${snapshotId}`,
      { cause },
    );
  }

  if (last?.createError !== undefined)
    throw new Error(`The create of snapshot ${snapshotId} failed: ${last.createError}`);
  if (!last?.finished)
    throw new Error(
      `The watch of snapshot ${snapshotId} stopped before the create ended. ` +
        `Run: pl-cli admin snapshot watch ${snapshotId}`,
    );
  if (format !== "json") outputText(`Snapshot ${snapshotId} is ready.`);
}

function toJsonState(snapshotId: string, state: SnapshotCreateState) {
  return {
    snapshotId,
    finished: state.finished,
    createError: state.createError ?? null,
    dumpBytes: readDumpBytes(state) ?? null,
    transitions: transitionsInTimeOrder(state).map((t) => ({
      reporter: t.reporter,
      at: new Date(nsToMs(t.ns)).toISOString(),
      state: t.state,
      detail: t.detail,
      reason: t.reason,
    })),
  };
}

function newProgressLines(
  state: SnapshotCreateState,
  previous: SnapshotCreateState | undefined,
): ProgressLine[] {
  if (previous === undefined) return progressLines(state);
  const previousKeys = new Set(progressLines(previous).map(({ key }) => key));
  return progressLines(state).filter(({ key }) => !previousKeys.has(key));
}

function progressLines(state: SnapshotCreateState): ProgressLine[] {
  const transitions = transitionsInTimeOrder(state);
  const lines = transitions.map((transition, index) => ({
    key: `${transition.reporter}/${transition.ns}`,
    text: formatTransition(transition, transitions.slice(0, index)),
  }));

  const dumpBytes = readDumpBytes(state);
  if (dumpBytes === undefined) return lines;
  return [...lines, { key: "dumpBytes", text: `DB dump size: ${dumpBytes} bytes` }];
}

/** A step completes with no detail of its own, so the last detail before it names the step. */
function formatTransition(transition: Transition, earlier: Transition[]): string {
  const described = [...earlier, transition].findLast(
    (t) => t.reporter === transition.reporter && t.detail !== "",
  );
  const time = formatDate(new Date(nsToMs(transition.ns)));
  return `${time}  ${transition.state.padEnd(16)}  ${described?.detail ?? ""}`.trimEnd();
}

function transitionsInTimeOrder(state: SnapshotCreateState): Transition[] {
  const { all } = readTransitions({
    listKeyValuesAsString: (prefix) => state.reports.filter(({ key }) => key.startsWith(prefix)),
  });
  return all.toSorted((a, b) => Number(BigInt(a.ns) - BigInt(b.ns)));
}

function readDumpBytes(state: SnapshotCreateState): number | undefined {
  const reading = state.reports.find(
    ({ key, value }) => /^reading\/snapshot\/[^/]+\/dumpBytes$/.test(key) && /^\d+$/.test(value),
  );
  return reading === undefined ? undefined : Number(reading.value);
}
