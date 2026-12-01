import { parse } from "@babel/parser";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  extractParamsContract,
  makeParamsDeclaration,
  PARAMS_CONTRACT_CAP_BYTES,
} from "./params-contract";

/**
 * Trimmed copies of published `kind.d.ts` files: the kind envelope, a slice of the inlined zod
 * and SDK declarations, and the block's own types. `named` is from rarefaction 1.2.0, `inline`
 * from samples-and-data 1.2.0, `typeof-enum` from 3d-structure-based-liabilities 1.1.0.
 */
function fixture(name: string): string {
  return readFileSync(
    path.resolve(
      import.meta.dirname,
      "..",
      "..",
      "..",
      "fixtures",
      "kind-contract",
      `${name}.d.ts`,
    ),
    "utf8",
  );
}

/** Fails when `text` is not TypeScript declarations. */
function expectDeclarations(text: string): void {
  expect(() =>
    parse(text, { sourceType: "module", plugins: [["typescript", { dts: true }]] }),
  ).not.toThrow();
}

const ENVELOPE = `
interface CompiledBlockKindV1<BlockParams> {
  readonly name: string;
  readonly parseInitializationParams: (value: unknown) => BlockParams;
}
type CompiledBlockKind<BlockParams> = CompiledBlockKindV1<BlockParams>;
`;

describe("published kinds", () => {
  test("a named params type is cut with what it references and nothing else", () => {
    const contract = extractParamsContract(fixture("named"));

    expect(contract).toMatchObject({
      typeName: "BlockParams",
      complete: true,
      sdkTypes: ["PlRef"],
      omittedTypes: [],
    });
    expect(contract.fullBytes).toBe(Buffer.byteLength(contract.declaration));
    expect(contract.declaration).toContain("type BlockParams = {\n  datasetRef?: PlRef;");
    // The doc comments of the type and of its fields come along.
    expect(contract.declaration).toContain("This block's init-params contract");
    expect(contract.declaration).toContain("/** A subset column (`pl7.app/isSubset`)");
    // PlRef is declared in short form, not as the zod inference the file has.
    expect(contract.declaration).toContain(
      "type PlRef = { __isRef: true; blockId: string; name: string; requireEnrichments?: true };",
    );
    expect(contract.declaration).not.toContain("TypeOf<typeof PlRef>");
    expect(contract.declaration).not.toMatch(/Zod/);
    expect(contract.declaration).not.toContain("CompiledBlockKind");
    expect(contract.declaration).not.toMatch(/^export /m);
    expectDeclarations(contract.declaration);
  });

  test("an inline type argument keeps the docs of the same-text BlockParams", () => {
    const contract = extractParamsContract(fixture("inline"));

    expect(contract).toMatchObject({
      typeName: "BlockParams",
      complete: true,
      sdkTypes: ["ImportFileHandle", "PlId"],
      omittedTypes: [],
    });
    expect(contract.declaration).toContain("This block's init-params contract — the study setup");
    expect(contract.declaration).toContain("type BlockParams = Partial<{");
    expect(contract.declaration).toContain("h5adFilesToPreprocess: ImportFileHandle[];");
    // The dataset types the params name are cut along.
    expect(contract.declaration).toMatch(/type DSAny = /);
    expect(contract.declaration).not.toContain("TypeOf<typeof PlId>");
    expect(contract.declaration).not.toMatch(/Zod|external_d_exports/);
    expectDeclarations(contract.declaration);
  });

  test("values a type reads through typeof and computed keys are cut along", () => {
    const contract = extractParamsContract(fixture("typeof-enum"));

    expect(contract).toMatchObject({
      typeName: "BlockParams",
      complete: true,
      sdkTypes: ["PObjectId", "PlRef"],
    });
    // `type ValueType = (typeof ValueType)[keyof typeof ValueType]` needs the constant.
    expect(contract.declaration).toContain("declare const ValueType: {");
    expect(contract.declaration).toContain("type ValueType = (typeof ValueType)");
    // `[Domain.Alphabet]: …` keys need the constant too.
    expect(contract.declaration).toContain("declare const Domain: {");
    expect(contract.declaration).toContain("[Domain.Alphabet]:");
    expect(contract.declaration).toContain("type DatasetSelection = {");
    // A value never reached by typeof is not followed: PlRef's zod schema stays out.
    expect(contract.declaration).not.toContain("declare const PlRef");
    expect(contract.declaration).not.toMatch(/Zod/);
    expectDeclarations(contract.declaration);
  });
});

describe("declaration shapes", () => {
  test("a constant exported in a list at the end, as local builds write it", () => {
    const contract = extractParamsContract(`${ENVELOPE}
/** Numbers to sum. */
type BlockParams = { numbers?: number[]; mode?: Mode };
type Mode = "sum" | "product";
type Unused = { never: true };
declare const kind: CompiledBlockKind<BlockParams>;
export { type BlockParams, kind };
`);
    expect(contract.typeName).toBe("BlockParams");
    // Declarations keep the order of the file.
    expect(contract.declaration).toBe(
      "/** Numbers to sum. */\n" +
        "type BlockParams = { numbers?: number[]; mode?: Mode };\n" +
        'type Mode = "sum" | "product";',
    );
  });

  test("a params declaration with no kind constant starts at BlockParams", () => {
    const contract = extractParamsContract(`
export interface BlockParams { anchor?: PlRef; level: Level }
export type Level = 1 | 2;
`);
    expect(contract).toMatchObject({ typeName: "BlockParams", sdkTypes: ["PlRef"] });
    expect(contract.declaration).toContain(
      "interface BlockParams { anchor?: PlRef; level: Level }",
    );
    expect(contract.declaration).toContain("type Level = 1 | 2;");
  });

  test("an inline argument unlike any local type gets a declaration of its own", () => {
    const contract = extractParamsContract(`${ENVELOPE}
type Args = { a: number; label: string };
declare const kind: CompiledBlockKind<Omit<Args, "label">>;
`);
    expect(contract.typeName).toBe("BlockParams");
    expect(contract.declaration).toBe(
      'type Args = { a: number; label: string };\ntype BlockParams = Omit<Args, "label">;',
    );
  });

  test("the made-up name steps aside for a cut type already called BlockParams", () => {
    const contract = extractParamsContract(`${ENVELOPE}
type BlockParams = { a: number };
declare const kind: CompiledBlockKind<Partial<BlockParams>>;
`);
    expect(contract.typeName).toBe("KindParams");
    expect(contract.declaration).toContain("type KindParams = Partial<BlockParams>;");
  });

  test("zod types and namespaces are listed as omitted, not declared", () => {
    const contract = extractParamsContract(`${ENVELOPE}
declare class ZodString { _output: string }
declare namespace util { type Omit<T, K> = T }
type BlockParams = { a: ZodString; b: util.Omit<{ x: 1 }, "x"> };
declare const kind: CompiledBlockKind<BlockParams>;
`);
    expect(contract.omittedTypes).toEqual(["ZodString", "util"]);
    expect(contract.declaration).toBe(
      'type BlockParams = { a: ZodString; b: util.Omit<{ x: 1 }, "x"> };',
    );
  });

  test("type parameters, mapped keys and infer names are not taken for declarations", () => {
    const contract = extractParamsContract(`${ENVELOPE}
type T = { wrong: true };
type K = { wrong: true };
type U = { wrong: true };
type Wrap<T> = { value: T; keys: { [K in keyof T]: K }; inner: T extends Array<infer U> ? U : T };
type BlockParams = Wrap<number>;
declare const kind: CompiledBlockKind<BlockParams>;
`);
    expect(contract.declaration).not.toContain("wrong");
    expect(contract.declaration).toContain("type Wrap<T> =");
  });

  test("a file with no params type is an error", () => {
    expect(() => extractParamsContract("type Something = { a: 1 };")).toThrow(/No params type/);
  });
});

/**
 * A params type over 16 KB: 5 section types of 30 documented fields each. Section0 refers to
 * Section3 and Section4, which the params do not name themselves.
 */
function oversized(): string {
  const doc = "Words that make the declaration large. ".repeat(3);
  const sections = Array.from({ length: 5 }, (_, i) => {
    const fields = Array.from({ length: 30 }, (_, j) => `  /** ${doc} */\n  field${j}?: string;`);
    if (i === 0) fields.push("  more: Section3;", "  evenMore: Section4;");
    return `/** Section ${i}. */\ntype Section${i} = {\n${fields.join("\n")}\n};`;
  });
  const longUnion = Array.from({ length: 40 }, (_, i) => `"choice-${i}"`).join(" | ");
  return `${ENVELOPE}
${sections.join("\n")}
/** Settings of the whole graph. */
type BlockParams = {
/**
 * The first section.
 * More text that the outline leaves out.
 */
first: Section0;
all?: Array<Section1 | Section2>;
anchor?: PlRef;
choice: ${longUnion};
nested: { ${Array.from({ length: 39 }, (_, i) => `s${i}: string;`).join(" ")} };
};
declare const kind: CompiledBlockKind<BlockParams>;
`;
}

describe("over the cap", () => {
  test("an outline of the top-level fields comes back instead of the declaration", () => {
    const contract = extractParamsContract(oversized());

    expect(contract.complete).toBe(false);
    expect(contract.fullBytes).toBeGreaterThan(PARAMS_CONTRACT_CAP_BYTES);
    expect(Buffer.byteLength(contract.declaration)).toBeLessThanOrEqual(PARAMS_CONTRACT_CAP_BYTES);
    expect(contract.declaration).toContain(
      `// Outline: the full declaration is ${contract.fullBytes} bytes, over the limit of 16384.`,
    );
    expect(contract.declaration).toContain("/** Settings of the whole graph. */");
    expect(contract.declaration).toContain("  /** The first section. */\n  first: Section0;");
    expect(contract.declaration).toContain("  all?: Array<Section1 | Section2>;");
    expect(contract.declaration).toContain("  anchor?: PlRef;");
    expect(contract.declaration).toContain(
      '  choice: "choice-0" | "choice-1" | "choice-2" | "choice-3" | "choice-4" | "choice-5" | "choice-6" /* | 33 more */;',
    );
    expect(contract.declaration).toContain("  nested: { /* … */ };");
    expect(contract.declaration).not.toContain("field0");
    // The types the outline names are listed; those it does not name are not.
    expect(contract.omittedTypes).toEqual(["Section0", "Section1", "Section2"]);
    expect(contract.sdkTypes).toEqual(["PlRef"]);
    expectDeclarations(contract.declaration);
  });

  test("the cap is a parameter", () => {
    const contract = extractParamsContract(fixture("named"), 1000);
    expect(contract.complete).toBe(false);
    expect(contract.declaration).toContain("  datasetRef?: PlRef;");
    expect(contract.declaration).toContain("  numPoints?: string;");
  });

  test("Partial, Required and Readonly set the outlined fields' modifiers", () => {
    const padding = "x".repeat(200);
    const source = `${ENVELOPE}
type Inner = { datasets: string; label?: string; /** ${padding} */ pad: string };
type BlockParams = Partial<{ datasets: string; inner: Required<Inner> }> &
  Required<Pick<Inner, "label">> &
  Readonly<Omit<Inner, "label" | "pad">>;
declare const kind: CompiledBlockKind<BlockParams>;
`;
    const contract = extractParamsContract(source, 400);
    expect(contract.complete).toBe(false);
    expect(contract.declaration).toContain("  datasets?: string;\n  inner?: Required<Inner>;");
    expect(contract.declaration).toContain("  label: string;");
    expect(contract.declaration).toContain("  readonly datasets: string;");
    expectDeclarations(contract.declaration);
  });

  test("an interface's outline has the fields of the local interfaces it extends", () => {
    const padding = "x".repeat(2000);
    const source = `${ENVELOPE}
import type { Imported } from "./elsewhere";
interface Root {
  /**
   * The root field.
   * ${padding}
   */
  rootField: string;
  shared: number;
}
interface Base<T> extends Root {
  anchor: T;
  shared: string;
  overridden?: T;
}
interface Twin {
  shared: string;
}
/** The params. */
interface BlockParams extends Partial<Base<PlRef>>, Twin, Imported, ns.Other {
  own: string;
  overridden: number;
}
declare const kind: CompiledBlockKind<BlockParams>;
`;
    const contract = extractParamsContract(source, 1500);
    const { declaration } = contract;
    expect(contract.complete).toBe(false);
    expect(declaration).toContain(
      [
        "type BlockParams = {",
        "  /** The root field. */",
        "  rootField?: string;",
        "  anchor?: PlRef;",
        // Base's `shared` overrides Root's; Twin's, the same field, is not repeated.
        "  shared?: string;",
        "  // extends Imported — not expanded: its fields are not shown",
        "  // extends ns.Other — not expanded: its fields are not shown",
        "  own: string;",
        // The interface's own member wins over the inherited one.
        "  overridden: number;",
        "};",
      ].join("\n"),
    );
    expect(declaration).not.toContain("shared: number");
    expect(contract.sdkTypes).toEqual(["PlRef"]);
    expectDeclarations(declaration);
  });

  test("a generic's outline has the type arguments in place of its type parameters", () => {
    const padding = "x".repeat(2000);
    const longUnion = Array.from({ length: 40 }, (_, i) => `"choice-${i}"`).join(" | ");
    const source = `${ENVELOPE}
type Settings<T, U = T[]> = {
  /**
   * The value.
   * ${padding}
   */
  value: T;
  list: U;
  arr: T[];
  mapped: { [T in "k"]: T };
};
type Wrap<V> = Settings<V | null>;
interface Holder<W> {
  held: W;
}
type Loose<Z> = { z: Z };
type Long<L> = { long: L };
type Keys<K extends string> = Omit<{ a: string; b: string; c: string }, K>;
type BlockParams = Wrap<string> & Holder<PlRef> & Loose & Long<${longUnion}> & Keys<"a" | "b">;
declare const kind: CompiledBlockKind<BlockParams>;
`;
    const contract = extractParamsContract(source, 1500);
    const { declaration } = contract;
    expect(contract.complete).toBe(false);
    expect(declaration).toContain("  /** The value. */\n  value: string | null;");
    // A default is read with the arguments before it; a union is parenthesised in an array.
    expect(declaration).toContain("  list: (string | null)[];");
    expect(declaration).toContain("  arr: (string | null)[];");
    // A mapped type's own `T` is not the parameter.
    expect(declaration).toContain('  mapped: { [T in "k"]: T };');
    expect(declaration).toContain("  held: PlRef;");
    // No argument and no default: the parameter stays, marked.
    expect(declaration).toContain("  z: Z /* type parameter, not substituted */;");
    // A long argument is summarised like a long field type.
    expect(declaration).toContain(
      '  long: "choice-0" | "choice-1" | "choice-2" | "choice-3" | "choice-4" | "choice-5" | "choice-6" /* | 33 more */;',
    );
    // `Omit` with keys given as a type argument.
    expect(declaration).toContain("  c: string;");
    expect(declaration).not.toMatch(/^ {2}[ab]: string;$/m);
    expect(contract.sdkTypes).toEqual(["PlRef"]);
    expectDeclarations(declaration);
  });

  test("the outline keeps to the cap: docs cut first, then the last fields named as left out", () => {
    const longDoc = "A sentence of documentation. ".repeat(20);
    const fields = Array.from(
      { length: 1000 },
      (_, i) => `  /**\n   * Field ${i}.\n   * ${longDoc}\n   */\n  field${i}: string;`,
    );
    const source = `${ENVELOPE}
/**
 * The params.
 * ${longDoc.repeat(20)}
 */
type BlockParams = {
${fields.join("\n")}
};
declare const kind: CompiledBlockKind<BlockParams>;
`;
    const contract = extractParamsContract(source);
    const { declaration } = contract;
    expect(contract.complete).toBe(false);
    expect(Buffer.byteLength(declaration)).toBeLessThanOrEqual(PARAMS_CONTRACT_CAP_BYTES);
    // The params' doc is down to its first line, the fields have no docs.
    expect(declaration).toContain("/** The params. */\n// Outline:");
    expect(declaration).not.toContain("A sentence of documentation");
    expect(declaration).not.toContain("/** Field 0. */");
    expect(declaration).toContain("  field0: string;");
    const left = /\/\/ Fields left out to stay under the limit \((\d+)\): field(\d+), /.exec(
      declaration,
    );
    expect(left).not.toBeNull();
    const [, count, first] = left!.map(Number);
    expect(first + count).toBe(1000);
    expect(declaration).toContain(`  field${first - 1}: string;`);
    expect(declaration).not.toContain(`  field${first}: string;`);
    expect(declaration).toMatch(/, … \d+ more\n\};$/);
    expectDeclarations(declaration);
  });

  test("an outline that fits keeps the fields' first doc lines", () => {
    const more = "More text. ".repeat(10);
    const fields = Array.from(
      { length: 40 },
      (_, i) => `  /**\n   * Field ${i}.\n   * ${more}\n   */\n  field${i}: string;`,
    );
    const source = `${ENVELOPE}
type BlockParams = {
${fields.join("\n")}
};
declare const kind: CompiledBlockKind<BlockParams>;
`;
    const contract = extractParamsContract(source, 2000);
    expect(contract.complete).toBe(false);
    expect(contract.fullBytes).toBeGreaterThan(2000);
    expect(contract.declaration).toContain("  /** Field 39. */\n  field39: string;");
    expect(contract.declaration).not.toContain("left out");
  });
});

describe("the params declaration published beside kind.d.ts", () => {
  test.each(["named", "inline", "typeof-enum"])(
    "%s: the file reads back as the cut of kind.d.ts",
    (name) => {
      const kindDts = fixture(name);
      const made = makeParamsDeclaration(kindDts, { kind: "@platforma-open/org.blk.kind@1.2.0" });

      expect(made.text).toBeDefined();
      const text = made.text!;
      expect(text).toMatch(
        /^\/\/ The init params of block kind @platforma-open\/org\.blk\.kind@1\.2\.0: `BlockParams`/,
      );
      expect(text.endsWith("\nexport type { BlockParams };\n")).toBe(true);
      expect(text).not.toContain("CompiledBlockKind");
      expect(text).not.toMatch(/Zod/);
      expectDeclarations(text);
      // A reader of the file gets what a reader of kind.d.ts gets.
      expect(extractParamsContract(text)).toEqual(extractParamsContract(kindDts));
    },
  );

  test("a params type of another name is exported as BlockParams", () => {
    const made = makeParamsDeclaration(`${ENVELOPE}
/** Settings. */
type Settings = { a: number; mode?: Mode };
type Mode = "x" | "y";
declare const kind: CompiledBlockKind<Settings>;
`);
    expect(made.text).toContain("/** Settings. */\ntype Settings = { a: number; mode?: Mode };");
    expect(made.text?.endsWith("\nexport type BlockParams = Settings;\n")).toBe(true);
    expectDeclarations(made.text!);
    expect(extractParamsContract(made.text!)).toMatchObject({
      typeName: "BlockParams",
      complete: true,
    });
  });

  test("a params type over the cap makes no file", () => {
    const made = makeParamsDeclaration(oversized());
    expect(made.text).toBeUndefined();
    expect(made).toMatchObject({
      reason: expect.stringMatching(
        /^the params declaration is too large: \d+ bytes, over the limit of 16384$/,
      ),
    });
  });

  test("params that use types the cut leaves out make no file", () => {
    const made = makeParamsDeclaration(`${ENVELOPE}
declare class ZodString { _output: string }
type BlockParams = { a: ZodString };
declare const kind: CompiledBlockKind<BlockParams>;
`);
    expect(made).toEqual({ reason: "the params use types the cut leaves out: ZodString" });
  });

  test("a params type beside another one named BlockParams makes no file", () => {
    const made = makeParamsDeclaration(`${ENVELOPE}
type BlockParams = { a: number };
declare const kind: CompiledBlockKind<Partial<BlockParams>>;
`);
    expect(made.text).toBeUndefined();
    expect(made).toMatchObject({ reason: expect.stringContaining("KindParams") });
  });

  test("declarations with no params type make no file", () => {
    const made = makeParamsDeclaration("type Something = { a: 1 };");
    expect(made).toMatchObject({ reason: expect.stringMatching(/^the params type was not cut/) });
  });
});
