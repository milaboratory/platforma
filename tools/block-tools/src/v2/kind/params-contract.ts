import { parse } from "@babel/parser";

/**
 * Cuts the params declaration of a block kind out of its published TypeScript declarations.
 *
 * A kind's `kind.d.ts` is built with every dependency inlined: zod, the model SDK and the kind
 * envelope, 75 KB and more around a params type of 1–15 KB. The cut starts at the params type,
 * the type argument of `declare const kind: CompiledBlockKind<X>` (or the type `BlockParams` in a
 * file without that constant, the shape of a small params declaration), and takes the
 * declarations it references, transitively:
 *
 * - SDK id types ({@link SDK_TYPES}) are not followed. Their declarations in `kind.d.ts` are zod
 *   inferences; a short declaration of each one used is put in front instead.
 * - Value declarations are followed only where a type reads a value: `typeof X` and computed keys
 *   such as `[Domain.Alphabet]` (the const enums of the SDK).
 * - Namespaces and declarations named `Zod*` are never followed; they are listed as omitted.
 *
 * Over `capBytes` the result is an outline: the top-level fields of the params type with their
 * types summarised (optional and readonly as `Partial`, `Required` and `Readonly` make them,
 * inherited ones from the local interfaces it extends, type arguments in place of the type
 * parameters of a generic), and the names of the declarations left out. A base interface that is
 * not local is named as not expanded. The outline keeps to `capBytes` too: docs are cut
 * to their first line, then dropped, then the last fields are left out and named.
 *
 * The registry publisher writes the cut beside `kind.d.ts` as `params.d.ts`
 * ({@link makeParamsDeclaration}); readers of kind versions published without it cut `kind.d.ts`
 * with the same code, so both ways give the same declaration.
 */

/** The size over which only an outline of the params type is returned. */
export const PARAMS_CONTRACT_CAP_BYTES = 16 * 1024;

export interface ParamsContract {
  /** Name of the params type in {@link declaration}. */
  typeName: string;
  /** TypeScript declarations: the params type and everything it references. */
  declaration: string;
  /** `false` when the full declaration was over the cap and {@link declaration} is an outline. */
  complete: boolean;
  /** Size of the full declaration in bytes, also when only the outline is returned. */
  fullBytes: number;
  /** SDK types used by the params, declared in short form at the top of {@link declaration}. */
  sdkTypes: string[];
  /** Types declared in the source but not in {@link declaration}. */
  omittedTypes: string[];
}

/**
 * Types of the SDK the params of many kinds use, with the declaration that stands for each in
 * the cut. The cut stops at these names.
 */
const SDK_TYPES: Record<string, string> = {
  PlRef:
    "/** Reference to an output of another block of this project. Copy it from a tool result. */\n" +
    "type PlRef = { __isRef: true; blockId: string; name: string; requireEnrichments?: true };",
  PlId: "/** Id made by Platforma: 24 base32 characters. */\ntype PlId = string;",
  ImportFileHandle:
    "/** Handle of a file to import into a block. Copy it from a tool result. */\n" +
    "type ImportFileHandle = `upload://upload/${string}` | `index://index/${string}`;",
  PObjectId: "/** Id of a column. Copy it from a tool result. */\ntype PObjectId = string;",
  SUniversalPColumnId:
    "/** Id of a column. Copy it from a tool result. */\ntype SUniversalPColumnId = string;",
  ColumnUniversalId:
    "/** Id of a column. Copy it from a tool result. */\ntype ColumnUniversalId = string;",
  AxisId:
    "/** Identity of an axis of a column. */\n" +
    'type AxisId = { readonly type: "Int" | "Long" | "String"; readonly name: string; ' +
    "readonly domain?: Record<string, string>; readonly contextDomain?: Record<string, string> };",
  PColumnSpec:
    "/** Spec of a column, as tool results show it. */\ntype PColumnSpec = Record<string, unknown>;",
  CanonicalizedJson:
    "/** JSON text of a value of type T, in canonical form. */\n" +
    "type CanonicalizedJson<T = unknown> = string;",
};

/** Field types longer than this are summarised in an outline. */
const OUTLINE_TYPE_CHARS = 100;

/** A node of the Babel AST, read structurally. */
type Node = { type: string; start: number; end: number; [key: string]: unknown };

type DeclKind = "type" | "value" | "both" | "namespace";

interface Decl {
  name: string;
  kind: DeclKind;
  /** The declaration itself, without `export`. */
  node: Node;
  /** The top-level statement, which carries the leading comments. */
  statement: Node;
}

function isNode(value: unknown): value is Node {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    typeof value.type === "string" &&
    "start" in value &&
    typeof value.start === "number" &&
    "end" in value &&
    typeof value.end === "number"
  );
}

/** A string property of a node, such as the `name` of an identifier. */
function text(node: Node | undefined, key: string): string | undefined {
  const value = node?.[key];
  return typeof value === "string" ? value : undefined;
}

function child(node: Node, key: string): Node | undefined {
  const value = node[key];
  return isNode(value) ? value : undefined;
}

function children(node: Node, key: string): Node[] {
  const value = node[key];
  return Array.isArray(value) ? value.filter(isNode) : [];
}

function identifierName(node: Node | undefined): string | undefined {
  return node?.type === "Identifier" ? text(node, "name") : undefined;
}

/** The leftmost name of `A`, `A.B.C`, `A<T>.B`: what the reference resolves through. */
function rootName(node: Node | undefined): string | undefined {
  if (node === undefined) return undefined;
  switch (node.type) {
    case "Identifier":
      return text(node, "name");
    case "TSQualifiedName":
      return rootName(child(node, "left"));
    case "MemberExpression":
      return rootName(child(node, "object"));
    default:
      return undefined;
  }
}

const SKIPPED_KEYS = new Set([
  "loc",
  "leadingComments",
  "trailingComments",
  "innerComments",
  "extra",
]);

function forEachChild(node: Node, fn: (child: Node) => void): void {
  for (const [key, value] of Object.entries(node)) {
    if (SKIPPED_KEYS.has(key)) continue;
    if (Array.isArray(value)) value.filter(isNode).forEach(fn);
    else if (isNode(value)) fn(value);
  }
}

function declsOf(statement: Node): Decl[] {
  const node =
    statement.type === "ExportNamedDeclaration" ? child(statement, "declaration") : statement;
  if (node === undefined) return [];
  const one = (name: string | undefined, kind: DeclKind): Decl[] =>
    name === undefined ? [] : [{ name, kind, node, statement }];
  switch (node.type) {
    case "TSTypeAliasDeclaration":
    case "TSInterfaceDeclaration":
      return one(identifierName(child(node, "id")), "type");
    case "TSEnumDeclaration":
    case "ClassDeclaration":
      return one(identifierName(child(node, "id")), "both");
    case "TSModuleDeclaration":
      return one(identifierName(child(node, "id")), "namespace");
    case "TSDeclareFunction":
    case "FunctionDeclaration":
      return one(identifierName(child(node, "id")), "value");
    case "VariableDeclaration":
      return children(node, "declarations").flatMap((d) =>
        one(identifierName(child(d, "id")), "value"),
      );
    default:
      return [];
  }
}

/** The type argument of `kind: CompiledBlockKind<X>`, when the file declares such a constant. */
function kindTypeArgument(decls: Map<string, Decl[]>): Node | undefined {
  for (const decl of decls.get("kind") ?? []) {
    if (decl.node.type !== "VariableDeclaration") continue;
    for (const declarator of children(decl.node, "declarations")) {
      const id = child(declarator, "id");
      if (identifierName(id) !== "kind") continue;
      const type = child(child(id!, "typeAnnotation") ?? id!, "typeAnnotation");
      if (type?.type !== "TSTypeReference") continue;
      const typeName = child(type, "typeName");
      const last = typeName?.type === "TSQualifiedName" ? child(typeName, "right") : typeName;
      if (identifierName(last) !== "CompiledBlockKind") continue;
      const [arg] = children(child(type, "typeParameters") ?? type, "params");
      if (arg !== undefined) return arg;
    }
  }
  return undefined;
}

/** Names bound by `infer X` inside `node`, visible in the true branch of a conditional type. */
function inferNames(node: Node, into: Set<string>): void {
  if (node.type === "TSInferType") {
    const name = text(child(node, "typeParameter"), "name");
    if (name !== undefined) into.add(name);
  }
  forEachChild(node, (c) => inferNames(c, into));
}

function typeParameterNames(node: Node): string[] {
  const names: string[] = [];
  const declaration = child(node, "typeParameters");
  if (declaration?.type === "TSTypeParameterDeclaration")
    for (const p of children(declaration, "params"))
      if (typeof p.name === "string") names.push(p.name);
  if (node.type === "TSMappedType") {
    const name = text(child(node, "typeParameter"), "name");
    if (name !== undefined) names.push(name);
  }
  return names;
}

type RefMode = "type" | "value" | "qualified";

class Cutter {
  readonly included = new Set<Decl>();
  readonly sdkTypes = new Set<string>();
  readonly omitted = new Set<string>();
  /** With `follow` off: the declared types referenced, which are not walked into. */
  readonly named = new Set<string>();

  private readonly decls: Map<string, Decl[]>;
  private readonly follow: boolean;

  constructor(decls: Map<string, Decl[]>, follow = true) {
    this.decls = decls;
    this.follow = follow;
  }

  walk(node: Node, scope: ReadonlySet<string>): void {
    const bound = typeParameterNames(node);
    const inner = bound.length === 0 ? scope : new Set([...scope, ...bound]);

    switch (node.type) {
      case "TSTypeReference": {
        const typeName = child(node, "typeName");
        this.reference(
          rootName(typeName),
          typeName?.type === "Identifier" ? "type" : "qualified",
          inner,
        );
        break;
      }
      case "TSExpressionWithTypeArguments":
      case "TSInterfaceHeritage":
      case "TSClassImplements":
        this.reference(rootName(child(node, "expression")), "type", inner);
        break;
      case "TSTypeQuery":
        this.reference(rootName(child(node, "exprName")), "value", inner);
        break;
      case "TSConditionalType": {
        const extendsType = child(node, "extendsType");
        const infers = new Set(inner);
        if (extendsType !== undefined) inferNames(extendsType, infers);
        for (const key of ["checkType", "extendsType", "falseType"]) {
          const c = child(node, key);
          if (c !== undefined) this.walk(c, inner);
        }
        const trueType = child(node, "trueType");
        if (trueType !== undefined) this.walk(trueType, infers);
        return;
      }
    }
    if (node.computed === true) this.reference(rootName(child(node, "key")), "value", inner);

    forEachChild(node, (c) => this.walk(c, inner));
  }

  reference(name: string | undefined, mode: RefMode, scope: ReadonlySet<string>): void {
    if (name === undefined || scope.has(name)) return;
    if (name in SDK_TYPES) {
      this.sdkTypes.add(name);
      return;
    }
    const all = this.decls.get(name);
    if (all === undefined) return; // A global of the TypeScript library, such as Record.
    if (name.startsWith("Zod")) {
      this.omitted.add(name);
      return;
    }
    const wanted: DeclKind[] =
      mode === "type"
        ? ["type", "both", "namespace"]
        : mode === "value"
          ? ["value", "both"]
          : ["both", "namespace"];
    for (const decl of all.filter((d) => wanted.includes(d.kind))) {
      if (decl.kind === "namespace") this.omitted.add(name);
      else if (!this.follow) this.named.add(name);
      else if (!this.included.has(decl)) {
        this.included.add(decl);
        this.walk(decl.node, new Set());
      }
    }
  }
}

/** The JSDoc comment right before a statement, if any. */
function docComment(statement: Node): string | undefined {
  const comments = statement.leadingComments;
  const last: unknown = Array.isArray(comments) ? comments.at(-1) : undefined;
  if (typeof last !== "object" || last === null || !("type" in last) || !("value" in last))
    return undefined;
  return last.type === "CommentBlock" &&
    typeof last.value === "string" &&
    last.value.startsWith("*")
    ? `/*${last.value}*/`
    : undefined;
}

function declarationText(source: string, decl: Decl): string {
  const doc = docComment(decl.statement);
  let text = source.slice(decl.node.start, decl.node.end);
  if (decl.kind === "value" && !text.startsWith("declare ")) text = `declare ${text}`;
  return doc === undefined ? text : `${doc}\n${text}`;
}

function squash(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** A type argument, or default, given to a type parameter: no `node` when none was given. */
interface Binding {
  node?: Node;
  /** The type parameters in scope where `node` is written. */
  env: Env;
}

/** What the type parameters of the generic declarations being expanded stand for. */
type Env = ReadonlyMap<string, Binding>;

const NO_ENV: Env = new Map();

/** The type arguments of a reference `A<X, Y>` or a heritage clause `extends A<X, Y>`. */
function typeArguments(node: Node): Node[] {
  return children(child(node, "typeParameters") ?? child(node, "typeArguments") ?? node, "params");
}

/**
 * Binds the type parameters of a generic declaration to `args`, read in `env`; a parameter given
 * no argument takes its default, read with the parameters before it.
 */
function bindTypeParameters(decl: Node, args: Node[], env: Env): Env {
  const bound = new Map<string, Binding>();
  children(child(decl, "typeParameters") ?? decl, "params").forEach((param, i) => {
    const name = text(param, "name");
    if (name === undefined) return;
    const fallback = child(param, "default");
    bound.set(
      name,
      i < args.length
        ? { node: args[i], env }
        : fallback !== undefined
          ? { node: fallback, env: new Map(bound) }
          : { env: NO_ENV },
    );
  });
  return bound;
}

/** The type parameter of `env` that `node` is a bare reference to, if it is one. */
function parameterReference(node: Node, env: Env): { name: string; binding: Binding } | undefined {
  if (node.type !== "TSTypeReference" || typeArguments(node).length > 0) return undefined;
  const name = identifierName(child(node, "typeName"));
  const binding = name === undefined ? undefined : env.get(name);
  return binding === undefined ? undefined : { name: name!, binding };
}

/** Marks a type parameter left as it is: it was given no argument and has no default. */
const NOT_SUBSTITUTED = "/* type parameter, not substituted */";

/** Where a type put in place of a type parameter needs no parentheses. */
const BARE_CONTEXTS = new Set([
  "TSTypeAnnotation",
  "TSTypeParameterInstantiation",
  "TSTupleType",
  "TSParenthesizedType",
]);

/** Types that need no parentheses anywhere a type parameter can stand. */
function isPrimaryType(node: Node): boolean {
  return (
    node.type.endsWith("Keyword") ||
    [
      "TSTypeReference",
      "TSTypeLiteral",
      "TSLiteralType",
      "TSArrayType",
      "TSTupleType",
      "TSParenthesizedType",
      "TSIndexedAccessType",
      "TSTypeQuery",
      "TSMappedType",
      "TSTemplateLiteralType",
    ].includes(node.type)
  );
}

/**
 * The text of `node` with the type parameters of `env` replaced by what they stand for (in
 * parentheses where precedence needs them). A parameter given nothing stays, marked.
 */
function render(source: string, node: Node, env: Env, context = "TSTypeAnnotation"): string {
  if (env.size === 0) return source.slice(node.start, node.end);
  const edits: { start: number; end: number; text: string }[] = [];
  const visit = (n: Node, parent: string, shadowed: ReadonlySet<string>): void => {
    const param = parameterReference(n, env);
    if (param !== undefined && !shadowed.has(param.name)) {
      const { binding } = param;
      let text = `${param.name} ${NOT_SUBSTITUTED}`;
      if (binding.node !== undefined) {
        text = render(source, binding.node, binding.env);
        if (!BARE_CONTEXTS.has(parent) && !isPrimaryType(binding.node)) text = `(${text})`;
      }
      edits.push({ start: n.start, end: n.end, text });
      return;
    }
    const bound = typeParameterNames(n);
    const inner = bound.length === 0 ? shadowed : new Set([...shadowed, ...bound]);
    if (n.type === "TSConditionalType") {
      const infers = new Set(inner);
      const extendsType = child(n, "extendsType");
      if (extendsType !== undefined) inferNames(extendsType, infers);
      for (const key of ["checkType", "extendsType", "trueType", "falseType"]) {
        const c = child(n, key);
        if (c !== undefined) visit(c, n.type, key === "trueType" ? infers : inner);
      }
      return;
    }
    forEachChild(n, (c) => visit(c, n.type, inner));
  };
  visit(node, context, new Set());
  edits.sort((x, y) => x.start - y.start);
  let at = node.start;
  const parts: string[] = [];
  for (const edit of edits) {
    parts.push(source.slice(at, edit.start), edit.text);
    at = edit.end;
  }
  parts.push(source.slice(at, node.end));
  return parts.join("");
}

/** A field type in an outline: its text when short, else a summary that is still valid TypeScript. */
function summarizeType(source: string, node: Node, env: Env = NO_ENV): string {
  const text = squash(render(source, node, env));
  if (text.length <= OUTLINE_TYPE_CHARS) return text;
  const param = parameterReference(node, env);
  if (param?.binding.node !== undefined)
    return summarizeType(source, param.binding.node, param.binding.env);
  switch (node.type) {
    case "TSTypeReference":
      return `${squash(source.slice(node.start, child(node, "typeName")!.end))} /* <…> */`;
    case "TSTypeLiteral":
      return "{ /* … */ }";
    case "TSArrayType":
      return `Array<${summarizeType(source, child(node, "elementType")!, env)}>`;
    case "TSUnionType": {
      const parts = children(node, "types").map((t) => summarizeType(source, t, env));
      const shown: string[] = [];
      for (const part of parts) {
        if (shown.length > 0 && [...shown, part].join(" | ").length > OUTLINE_TYPE_CHARS) break;
        shown.push(part);
      }
      const rest = parts.length - shown.length;
      return rest === 0 ? shown.join(" | ") : `${shown.join(" | ")} /* | ${rest} more */`;
    }
    default:
      return `unknown /* ${node.type} */`;
  }
}

/** String literal keys of `"a" | "b"`, as written in `Omit`/`Pick`. */
function literalKeys(node: Node | undefined, env: Env): string[] {
  if (node === undefined) return [];
  const param = parameterReference(node, env);
  if (param !== undefined) return literalKeys(param.binding.node, param.binding.env);
  if (node.type === "TSUnionType")
    return children(node, "types").flatMap((t) => literalKeys(t, env));
  const literal = child(node, "literal");
  const value = literal?.type === "StringLiteral" ? text(literal, "value") : undefined;
  return node.type === "TSLiteralType" && value !== undefined ? [value] : [];
}

function memberKey(source: string, member: Node): string {
  const key = child(member, "key");
  if (key === undefined) return "";
  return key.type === "Identifier"
    ? (text(key, "name") ?? "")
    : key.type === "StringLiteral"
      ? (text(key, "value") ?? "")
      : source.slice(key.start, key.end);
}

/**
 * A member of the object type a params type comes down to, with what `Partial`, `Required` and
 * `Readonly` around it make of it.
 */
interface Member {
  /** The member; for an `unexpanded` base, its heritage clause (`Base<X>`). */
  node: Node;
  /** What the type parameters of the declaration the member is written in stand for. */
  env: Env;
  /** `true` under `Partial`, `false` under `Required`; unset: the member's own `?`. */
  optional?: boolean;
  /** `true` under `Readonly`; unset: the member's own `readonly`. */
  readonly?: boolean;
  /** A base interface the outline cannot expand (not local, or not an object type). */
  unexpanded?: true;
}

/**
 * The members of the object type a params type comes down to, through local aliases, interfaces
 * (with the members of the local bases they extend), intersections, generics (type arguments in
 * place of type parameters) and `Partial`/`Required`/`Readonly`/`Omit`/`Pick`. `undefined` for
 * any other shape, such as a union.
 */
function objectMembers(
  source: string,
  decls: Map<string, Decl[]>,
  node: Node,
  env: Env = NO_ENV,
  depth = 0,
): Member[] | undefined {
  if (depth > 20) return undefined;
  const next = (n: Node | undefined, e: Env = env) =>
    n === undefined ? undefined : objectMembers(source, decls, n, e, depth + 1);
  const own = (nodes: Node[], e: Env): Member[] => nodes.map((m) => ({ node: m, env: e }));
  switch (node.type) {
    case "TSTypeLiteral":
      return own(children(node, "members"), env);
    case "TSParenthesizedType":
      return next(child(node, "typeAnnotation"));
    case "TSIntersectionType": {
      const parts = children(node, "types").map((t) => next(t));
      return parts.every((p) => p !== undefined) ? parts.flat() : undefined;
    }
    case "TSTypeReference":
    case "TSExpressionWithTypeArguments":
    case "TSInterfaceHeritage": {
      const param = parameterReference(node, env);
      if (param !== undefined) return next(param.binding.node, param.binding.env);
      const name = identifierName(
        child(node, node.type === "TSTypeReference" ? "typeName" : "expression"),
      );
      const args = typeArguments(node);
      if (name === undefined) return undefined;
      // The outermost modifier wins: it is applied last.
      if (name === "Partial" && args.length === 1)
        return next(args[0])?.map((m) => ({ ...m, optional: true }));
      if (name === "Required" && args.length === 1)
        return next(args[0])?.map((m) => ({ ...m, optional: false }));
      if (name === "Readonly" && args.length === 1)
        return next(args[0])?.map((m) => ({ ...m, readonly: true }));
      if ((name === "Omit" || name === "Pick") && args.length === 2) {
        const keys = literalKeys(args[1], env);
        return next(args[0])?.filter(
          (m) =>
            m.unexpanded === true || keys.includes(memberKey(source, m.node)) === (name === "Pick"),
        );
      }
      const types = decls.get(name)?.filter((d) => d.kind === "type") ?? [];
      const alias = types.find((d) => d.node.type === "TSTypeAliasDeclaration");
      if (alias !== undefined)
        return next(child(alias.node, "typeAnnotation"), bindTypeParameters(alias.node, args, env));
      const interfaces = types.filter((d) => d.node.type === "TSInterfaceDeclaration");
      if (interfaces.length === 0) return undefined;
      const inherited: Member[] = [];
      const declared: Member[] = [];
      for (const { node: decl } of interfaces) {
        const declEnv = bindTypeParameters(decl, args, env);
        for (const heritage of children(decl, "extends"))
          inherited.push(
            ...(next(heritage, declEnv) ?? [{ node: heritage, env: declEnv, unexpanded: true }]),
          );
        declared.push(...own(children(child(decl, "body")!, "body"), declEnv));
      }
      return [...overridden(source, inherited, declared), ...declared];
    }
    default:
      return undefined;
  }
}

/**
 * The inherited members an interface keeps: not those it declares itself under the same name,
 * and a field once when two bases both have it.
 */
function overridden(source: string, inherited: Member[], declared: Member[]): Member[] {
  const ownKeys = new Set(declared.map((m) => memberKey(source, m.node)).filter((k) => k !== ""));
  const seen = new Set<string>();
  return inherited.filter((m) => {
    if (m.unexpanded === true) return true;
    const key = memberKey(source, m.node);
    if (key === "") return true;
    if (ownKeys.has(key)) return false;
    if (m.node.type !== "TSPropertySignature") return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Walks `node` with the type parameters of `env` in scope, and the arguments they stand for. */
function walkExpanded(cutter: Cutter, node: Node, env: Env, seen = new Set<Binding>()): void {
  cutter.walk(node, new Set(env.keys()));
  for (const binding of env.values()) {
    if (binding.node === undefined || seen.has(binding)) continue;
    seen.add(binding);
    walkExpanded(cutter, binding.node, binding.env, seen);
  }
}

/** The first line of text of a doc comment, as a one-line doc comment. */
function firstDocLine(comment: string | undefined): string | undefined {
  const line = comment
    ?.replace(/^\/\*\*\s*/, "")
    .split("\n")
    .map((l) => l.replace(/^\s*\*\s?/, "").trim())
    .find((l) => l.length > 0 && !l.startsWith("*/"));
  return line === undefined ? undefined : `/** ${line.replace(/\*\/.*$/, "").trim()} */`;
}

/** One field of an outline. */
interface OutlineField {
  /** The field's name, for the list of fields left out. */
  name: string;
  /** Its first doc line, indented, or `""`. */
  doc: string;
  /** The field itself, indented. */
  text: string;
}

/** The most characters of names the "fields left out" entry of an outline lists. */
const LEFT_OUT_NAMES_CHARS = 1000;

function leftOutEntry(fields: OutlineField[]): string {
  const names: string[] = [];
  let chars = 0;
  for (const f of fields) {
    if (names.length > 0 && chars + f.name.length + 2 > LEFT_OUT_NAMES_CHARS) break;
    names.push(f.name);
    chars += f.name.length + 2;
  }
  const rest = fields.length - names.length;
  return (
    `  // Fields left out to stay under the limit (${fields.length}): ${names.join(", ")}` +
    (rest === 0 ? "" : `, … ${rest} more`)
  );
}

/**
 * The outline of a params type over the cap: its top-level fields with their types summarised,
 * after the SDK declarations it uses and the params' doc comment. The outline itself keeps to
 * `capBytes`: over it, the params' doc comes down to its first line, then the fields lose their
 * docs, then the last fields are left out and named in a "fields left out" entry.
 */
function outline(
  source: string,
  sdkDeclarations: string[],
  doc: string | undefined,
  typeName: string,
  root: Node,
  members: Member[] | undefined,
  fullBytes: number,
  capBytes: number,
): string {
  const header =
    `// Outline: the full declaration is ${fullBytes} bytes, over the limit of ${capBytes}. ` +
    "Field types are summarised; the types they name are listed in omittedTypes.";
  const assemble = (rootDoc: string | undefined, body: string[]) =>
    [...sdkDeclarations, ...(rootDoc === undefined ? [] : [rootDoc]), header, ...body].join("\n");
  if (members === undefined)
    return assemble(doc, [`type ${typeName} = ${summarizeType(source, root)};`]);

  const fields = members.map((m): OutlineField => {
    const member = m.node;
    if (m.unexpanded === true) {
      const base = squash(render(source, member, m.env));
      return {
        name: `extends ${base}`,
        doc: "",
        text: `  // extends ${base} — not expanded: its fields are not shown`,
      };
    }
    const docLine = firstDocLine(docComment(member));
    const shownDoc = docLine === undefined ? "" : `  ${docLine}`;
    if (member.type !== "TSPropertySignature") {
      const shown = squash(render(source, member, m.env)).slice(0, OUTLINE_TYPE_CHARS);
      return { name: shown.slice(0, 40), doc: shownDoc, text: `  ${shown}` };
    }
    const type = child(child(member, "typeAnnotation") ?? member, "typeAnnotation");
    const key = squash(source.slice(child(member, "key")!.start, child(member, "key")!.end));
    const shownKey = member.computed === true ? `[${key}]` : key;
    const optional = (m.optional ?? member.optional === true) ? "?" : "";
    const readonly = (m.readonly ?? member.readonly === true) ? "readonly " : "";
    const shownType = type === undefined ? "unknown" : summarizeType(source, type, m.env);
    return {
      name: shownKey,
      doc: shownDoc,
      text: `  ${readonly}${shownKey}${optional}: ${shownType};`,
    };
  });
  const withDocs = (f: OutlineField) => (f.doc === "" ? [f.text] : [f.doc, f.text]);
  const body = (kept: string[], leftOut: OutlineField[]) => [
    `type ${typeName} = {`,
    ...kept,
    ...(leftOut.length === 0 ? [] : [leftOutEntry(leftOut)]),
    "};",
  ];
  const fits = (text: string) => Buffer.byteLength(text, "utf8") <= capBytes;

  const shortDoc = firstDocLine(doc);
  const attempts = [
    assemble(doc, body(fields.flatMap(withDocs), [])),
    assemble(shortDoc, body(fields.flatMap(withDocs), [])),
    assemble(
      shortDoc,
      body(
        fields.map((f) => f.text),
        [],
      ),
    ),
  ];
  const fitting = attempts.find(fits);
  if (fitting !== undefined) return fitting;
  // The most leading fields that fit with the entry naming the rest.
  let kept = fields.length - 1;
  let text = "";
  for (; kept >= 0; kept--) {
    text = assemble(
      shortDoc,
      body(
        fields.slice(0, kept).map((f) => f.text),
        fields.slice(kept),
      ),
    );
    if (fits(text)) break;
  }
  return text;
}

/**
 * Where the params type starts: `type` is the type node, `declared` the declaration that names
 * it, when there is one. The kind's type argument is used as written, unless it is a bare name
 * of a local type, or the same text as a local `BlockParams` (the inline argument a build makes
 * of a named type), whose doc comment is then kept.
 */
function paramsRoot(source: string, decls: Map<string, Decl[]>): { type: Node; declared?: Decl } {
  const blockParams = decls.get("BlockParams")?.find((d) => d.kind === "type");
  const aliasType = (decl: Decl): Node =>
    decl.node.type === "TSTypeAliasDeclaration"
      ? child(decl.node, "typeAnnotation")!
      : {
          type: "TSTypeReference",
          start: decl.node.start,
          end: decl.node.end,
          typeName: child(decl.node, "id"),
        };

  const argument = kindTypeArgument(decls);
  if (argument === undefined) {
    if (blockParams === undefined)
      throw new Error("No params type: neither `kind: CompiledBlockKind<…>` nor `BlockParams`.");
    return { type: aliasType(blockParams), declared: blockParams };
  }

  const name = identifierName(child(argument, "typeName"));
  const local = decls.get(name ?? "")?.find((d) => d.kind === "type");
  if (
    argument.type === "TSTypeReference" &&
    child(argument, "typeParameters") === undefined &&
    local
  )
    return { type: aliasType(local), declared: local };

  const sameText =
    blockParams?.node.type === "TSTypeAliasDeclaration" &&
    squash(source.slice(argument.start, argument.end)) ===
      squash(source.slice(aliasType(blockParams).start, aliasType(blockParams).end));
  return sameText ? { type: argument, declared: blockParams } : { type: argument };
}

/** The top-level declarations of `dts` by name. */
function declarations(dts: string): Map<string, Decl[]> {
  const { program } = parse(dts, {
    sourceType: "module",
    plugins: [["typescript", { dts: true }]],
    // Bundled declarations re-export names in ways the parser's scope checks reject; only the
    // shape of the declarations matters here.
    errorRecovery: true,
  });
  if (!isNode(program)) throw new Error("The declaration did not parse to a program.");

  const decls = new Map<string, Decl[]>();
  for (const statement of children(program, "body"))
    for (const decl of declsOf(statement)) {
      const list = decls.get(decl.name) ?? [];
      list.push(decl);
      decls.set(decl.name, list);
    }
  return decls;
}

/**
 * Cuts the params declaration out of `dts`, a kind's `kind.d.ts` or a params declaration
 * published beside it.
 *
 * @throws when `dts` is not TypeScript or declares no params type.
 */
export function extractParamsContract(
  dts: string,
  capBytes: number = PARAMS_CONTRACT_CAP_BYTES,
): ParamsContract {
  const decls = declarations(dts);
  const cutter = new Cutter(decls);
  const root = paramsRoot(dts, decls);
  if (root.declared !== undefined) cutter.reference(root.declared.name, "type", new Set());
  else cutter.walk(root.type, new Set());
  const typeName =
    root.declared?.name ??
    ([...cutter.included].some((d) => d.name === "BlockParams") ? "KindParams" : "BlockParams");

  const sdkTypes = [...cutter.sdkTypes].sort();
  const sdkDeclarations = sdkTypes.map((name) => SDK_TYPES[name]);
  const full = [
    ...sdkDeclarations,
    ...[...cutter.included]
      .sort((a, b) => a.node.start - b.node.start)
      .map((decl) => declarationText(dts, decl)),
    ...(root.declared === undefined
      ? [`type ${typeName} = ${dts.slice(root.type.start, root.type.end)};`]
      : []),
  ].join("\n");
  const fullBytes = Buffer.byteLength(full, "utf8");

  if (fullBytes <= capBytes)
    return {
      typeName,
      declaration: full,
      complete: true,
      fullBytes,
      sdkTypes,
      omittedTypes: [...cutter.omitted].sort(),
    };

  // The outline names types it does not declare: those are the omitted ones worth listing. The
  // whole closure can run to hundreds of names, most of them far from the params.
  const members = objectMembers(dts, decls, root.type);
  const named = new Cutter(decls, false);
  for (const m of members ?? [{ node: root.type, env: NO_ENV }]) walkExpanded(named, m.node, m.env);
  const outlineSdkTypes = [...named.sdkTypes].sort();
  const doc = root.declared === undefined ? undefined : docComment(root.declared.statement);
  return {
    typeName,
    declaration: outline(
      dts,
      outlineSdkTypes.map((name) => SDK_TYPES[name]),
      doc,
      typeName,
      root.type,
      members,
      fullBytes,
      capBytes,
    ),
    complete: false,
    fullBytes,
    sdkTypes: outlineSdkTypes,
    omittedTypes: [...new Set([...named.named, ...named.omitted])].sort(),
  };
}

/** What {@link makeParamsDeclaration} makes of a kind's declarations. */
export type ParamsDeclarationResult =
  | {
      /** Text of the params declaration file. */
      text: string;
      /** The cut the file is made of. */
      contract: ParamsContract;
    }
  | {
      text?: undefined;
      /** Why no file is made, as a sentence fragment: "the params declaration is …". */
      reason: string;
    };

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * Makes the params declaration of a kind: the file published beside its `kind.d.ts` as
 * `params.d.ts`. It holds the cut of {@link extractParamsContract} as a self-contained
 * declaration module that exports the params type as `BlockParams`.
 *
 * Readers cut this file as they cut `kind.d.ts`, so it is made only when the cut is whole and
 * reads back the same way: within `capBytes`, with no type left out, and with the params type
 * named `BlockParams` when read back. Otherwise the result says why, and readers keep cutting
 * `kind.d.ts`, which gives them the same outline.
 *
 * Doc comments reach the file only when they reach `kind.d.ts`: JSDoc comments do, `//` comments
 * do not.
 *
 * @param kindDts the kind's `kind.d.ts`
 * @param opts.kind the kind, `{name}@{version}`, named in the file's header
 */
export function makeParamsDeclaration(
  kindDts: string,
  opts: { kind?: string; capBytes?: number } = {},
): ParamsDeclarationResult {
  const capBytes = opts.capBytes ?? PARAMS_CONTRACT_CAP_BYTES;
  let contract: ParamsContract;
  try {
    contract = extractParamsContract(kindDts, capBytes);
  } catch (e: unknown) {
    return { reason: `the params type was not cut out of kind.d.ts: ${errorText(e)}` };
  }
  if (!contract.complete)
    return {
      reason:
        `the params declaration is too large: ${contract.fullBytes} bytes, over the limit of ` +
        `${capBytes}`,
    };
  if (contract.omittedTypes.length > 0)
    return {
      reason: `the params use types the cut leaves out: ${contract.omittedTypes.join(", ")}`,
    };

  let exported: string;
  if (contract.typeName === "BlockParams") exported = "export type { BlockParams };";
  else if (declarations(contract.declaration).has("BlockParams"))
    return {
      reason:
        `the params type is ${contract.typeName}, and the type named BlockParams beside it is ` +
        "another one",
    };
  else exported = `export type BlockParams = ${contract.typeName};`;

  const text = [
    `// The init params of ${opts.kind === undefined ? "a block kind" : `block kind ${opts.kind}`}: ` +
      "`BlockParams` and the types it uses.",
    "// Generated from kind.d.ts by @platforma-sdk/block-tools at publish. SDK types are declared",
    "// in short form; doc comments are those written as /** */ in the kind's source.",
    contract.declaration,
    exported,
    "",
  ].join("\n");

  let readBack: ParamsContract;
  try {
    readBack = extractParamsContract(text, capBytes);
  } catch (e: unknown) {
    return { reason: `the params declaration does not read back: ${errorText(e)}` };
  }
  if (!readBack.complete || readBack.typeName !== "BlockParams")
    return {
      reason:
        `the params declaration does not read back whole: ${readBack.fullBytes} bytes, ` +
        `params type ${readBack.typeName}`,
    };
  return { text, contract };
}
