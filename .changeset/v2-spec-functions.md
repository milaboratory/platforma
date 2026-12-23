---
"@platforma-sdk/workflow-tengo": minor
"@platforma-sdk/tengo-builder": minor
---

A v2 workflow can export what its block's spec function gives. `:v2.spec-function` runs the spec function in the QuickJS component of `@milaboratories/sandbox-runtimes`. It finds the specs of the references the function asks for, and builds the exports from the data the body gives, each item under the spec the function gave. For the same args, upstream specs and block id, that is what the block's model announces. A template that imports `:v2.spec-function` grows by about 400 KB compressed and needs a backend with the capability `wasm:v1`.

When the spec function also gives `data`, the workflow exports that data: each item it names gets it, a column's rows as one `PColumnData/Json` resource and a `Json` item's value as a JSON resource, and the body gives no data for those items. The render fails when the body gives data for such an item, `null` included, when the data does not fit the specs or breaks the block ABI's rules on announced data, or when one item's data is over 3 MiB, as announced or as exported. The spec function and the SDK's helpers each run in a sandbox that may use 64 MiB, and the helpers get the data of all items at once. So data well within the limits can still fail the render when a sandbox runs out of memory: a column of many short rows (70,000 short labels export), or several items near 3 MiB of text in which each string holds a character beyond Latin-1, such as a Chinese one: the sandbox then keeps that whole string in UTF-16, two bytes for most characters and four for some, such as an emoji. A spec function built with a `@milaboratory/spec-function-core` that registers no `data` fails the render.

v2 refs take the block ABI's form, `{workflow: {block, workflow}, path: [name, ...]}`; a ref in the old form `{block, workflow, name}` fails the render. A v2 workflow may call `wf.prepare` more than once.

The builder compiles a block's spec function, `src/spec.ts`, into the library `:spec`, and adds the call that registers it, from `@milaboratory/spec-function-core`. It compiles other code for the sandbox, `src/<name>.sandbox.ts`, into the library `:<name>`. It no longer fails with "Can't resolve package.json" on a dependency that pnpm links from its store and whose exports have only an `import` entry.
