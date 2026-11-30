import type { MiLogger } from "@milaboratories/helpers";

/** One message a logger was given. */
export type LoggedLine = {
  level: "info" | "warn" | "error";
  /** The message; the server always passes one string. */
  text: string;
};

/** A logger for tests that keeps what it was given, in order. */
export type RecordingLogger = {
  logger: MiLogger;
  lines: LoggedLine[];
  /** The messages of one level. */
  at: (level: LoggedLine["level"]) => string[];
  /** Every message joined, to search for what must not be there. */
  everything: () => string;
};

export function recordingLogger(): RecordingLogger {
  const lines: LoggedLine[] = [];
  const record = (level: LoggedLine["level"]) => (msg: unknown) => {
    if (typeof msg !== "string")
      throw new Error(`The logger was given a ${typeof msg}, not one string`);
    lines.push({ level, text: msg });
  };
  return {
    logger: { info: record("info"), warn: record("warn"), error: record("error") },
    lines,
    at: (level) => lines.filter((line) => line.level === level).map((line) => line.text),
    everything: () => lines.map((line) => line.text).join("\n"),
  };
}
