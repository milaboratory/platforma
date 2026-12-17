/**
 * A spec function whose args say what it gives, for tests of `:v2.spec-function`: `refs` gives `args.refs`, and `specs`
 * gives `args.tree` with its placeholders filled from what it gets: `"$args"` and `"$resolved"` become the JSON text
 * of its args and of its resolved specs, `"$blockId"` the block's id, and `{$spec: n, ...fields}` the spec of the
 * reference n with those fields over it. With `args.throws`, `specs` throws an error with that message. With
 * `args.big`, both functions throw unless it equals the number written in `args.expectBig`, a string.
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
