/**
 * A spec function whose args say what it gives, for tests of `:v2.spec-function`: `refs` gives `args.refs`, and `specs`
 * gives `args.tree` with its placeholders filled from what it gets: `"$args"` and `"$resolved"` become the JSON text
 * of its args and of its resolved specs, `"$blockId"` the block's id, and `{$spec: n, ...fields}` the spec of the
 * reference n with those fields over it. With `args.throws`, `specs` throws an error with that message. With
 * `args.big`, both functions throw unless it equals the number written in `args.expectBig`, a string. `data` gives
 * `args.announcedData`, `{}` when the args have no such key; with `args.longLabels` or `args.shortLabels`, a column
 * `samples.labels` of that many rows, each label 100 characters long or `Sample <n>`; with `args.escapedKey`, that
 * column with one row whose key is that many backslashes; with `args.dataThrows`, it throws an error with that
 * message.
 */
import { register } from "@milaboratories/sandbox-js-1-guest";

/** A JSON value. */
type Json = null | boolean | number | string | readonly Json[] | { readonly [name: string]: Json };

/** The args of the spec function. */
type Args = {
  /** The references whose specs it needs. */
  readonly refs?: readonly Json[];
  /** What it gives, with placeholders. */
  readonly tree: Json;
  /** The message of the error `specs` throws, if any. */
  readonly throws?: string;
  /** The message of the error `refs` throws, if any. */
  readonly refsThrow?: string;
  /** A number the args carry. */
  readonly big?: number;
  /** The number `big` must be, written as a string. */
  readonly expectBig?: string;
  /** What `data` gives. */
  readonly announcedData?: Json;
  /** The number of rows of 100-character labels `data` gives for `samples.labels`. */
  readonly longLabels?: number;
  /** The number of rows of short labels, `Sample <n>`, `data` gives for `samples.labels`. */
  readonly shortLabels?: number;
  /** The number of backslashes in the key of the one row `data` gives for `samples.labels`. */
  readonly escapedKey?: number;
  /** The message of the error `data` throws, if any. */
  readonly dataThrows?: string;
};

/** Throws when the args do not carry the number they say they carry. */
function checkBig(args: Args, part: string): void {
  if (args.big !== undefined && args.big !== Number(args.expectBig))
    throw new Error(`${part} got the number ${args.big}, not ${args.expectBig}`);
}

/** One resolved spec, as `specs` gets it. */
type Resolved = {
  /** The reference. */
  readonly ref: Json;
  /** Its spec. */
  readonly spec: Json;
};

register("refs", (args: Args) => {
  checkBig(args, "refs");
  if (args.refsThrow !== undefined) throw new Error(args.refsThrow);
  return args.refs ?? [];
});

register("specs", (args: Args, resolved: readonly Resolved[], blockId: string) => {
  if (args.throws !== undefined) throw new Error(args.throws);
  checkBig(args, "specs");
  const texts = new Map([
    ["$args", JSON.stringify(args)],
    ["$resolved", JSON.stringify(resolved)],
    ["$blockId", blockId],
  ]);
  const filled = (value: Json): Json => {
    if (typeof value === "string") return texts.get(value) ?? value;
    if (Array.isArray(value)) return value.map(filled);
    if (typeof value !== "object" || value === null) return value;
    const { $spec, ...fields } = Object.fromEntries(
      Object.entries(value).map(([name, child]) => [name, filled(child)]),
    );
    if (typeof $spec !== "number") return fields;
    return { ...Object(resolved[$spec]?.spec), ...fields };
  };
  return filled(args.tree);
});

register("data", (args: Args) => {
  if (args.dataThrows !== undefined) throw new Error(args.dataThrows);
  if (args.escapedKey !== undefined)
    return { samples: { labels: [{ key: ["\\".repeat(args.escapedKey)], value: "x" }] } };
  const rows = args.longLabels ?? args.shortLabels;
  if (rows === undefined) return Object.hasOwn(args, "announcedData") ? args.announcedData : {};
  const labels = Array.from({ length: rows }, (_, index) => ({
    key: [`s${index}`],
    value: args.longLabels === undefined ? `Sample ${index}` : "x".repeat(100),
  }));
  return { samples: { labels } };
});
