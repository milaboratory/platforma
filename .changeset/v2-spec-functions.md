---
"@platforma-sdk/workflow-tengo": minor
"@platforma-sdk/tengo-builder": minor
---

A v2 workflow can export what its block's spec function gives. `:v2.spec-function` runs the spec function in the QuickJS component of `@milaboratories/sandbox-runtimes`. It finds the specs of the references the function asks for, and builds the exports from the data the body gives, each item under the spec the function gave. For the same args, upstream specs and block id, that is what the block's model announces. A template that imports `:v2.spec-function` grows by about 400 KB compressed and needs a backend with the capability `wasm:v1`.

v2 refs take the block ABI's form, `{workflow: {block, workflow}, path: [name, ...]}`; a ref in the old form `{block, workflow, name}` fails the render. A v2 workflow may call `wf.prepare` more than once.

The builder compiles a block's spec function, `src/spec.ts`, into the library `:spec`, and adds the call that registers it, from `@milaboratory/spec-function-core`. It compiles other code for the sandbox, `src/<name>.sandbox.ts`, into the library `:<name>`. It no longer fails with "Can't resolve package.json" on a dependency that pnpm links from its store and whose exports have only an `import` entry.
