---
"@platforma-sdk/workflow-tengo": minor
"@platforma-sdk/tengo-builder": minor
---

Tengo code can call TypeScript functions. A file `src/<name>.sandbox.ts` exports them, and `<name> := import(":<name>")` gives them ready to call: values in, values out, run in a sandbox. The new library `:js` describes the rules. A template that uses such functions grows by about 400 KB compressed and needs a backend with the capability `wasm:v1`.

A v2 workflow can export what its block's spec function gives, with `:v2.spec-function`: each item under the spec the function gives, with data from the body or from the function's own `data`. For the same args, upstream specs and block id, that is what the block's model announces.

Changes in the unstable v2 modules:

- A ref is `{workflow: {block, workflow}, path: [name, ...]}`, as a block's model gives it. The form `{block, workflow, name}` fails the render.
- `wf.prepare` may be called more than once before `wf.body`. A call in the body or inside a prepare callback fails the render; before, it was ignored.

The builder also finds the dependencies of packages that pnpm links into its store and that export only an `import` entry.
