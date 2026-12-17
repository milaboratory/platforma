# Overview

This repo contains a tool, that facilitates integration of `tengo` libraries and template build and distribution process into npm infrastructure.

# Commands

The package installs one binary, `pl-tengo`.

| Command                                              | What it does                                                               |
| ---------------------------------------------------- | -------------------------------------------------------------------------- |
| `pl-tengo build`                                     | Builds the sources in `./src` into a distributable pack in `./dist`.       |
| `pl-tengo check [paths...]`                          | Checks the sources with the tengo language processor. Defaults to `./src`. |
| `pl-tengo test [paths...]`                           | Runs the tengo tests. Defaults to `./src`.                                 |
| `pl-tengo imports [paths...]`                        | Finds the imports the sources do not use. Defaults to `./src`.             |
| `pl-tengo dump artifacts` / `pl-tengo dump software` | Prints the parsed artifacts or software descriptors.                       |

## `pl-tengo imports`

An import is used when its alias appears with a dot somewhere else in the code:
`text.split(...)`. Comments do not count as usage, so an alias that is left only
in a comment is reported.

| Mode      | What it does                                                         |
| --------- | -------------------------------------------------------------------- |
| `--check` | Reports the unused imports and exits with an error. Changes no file. |
| `--fix`   | Removes the unused imports from the sources.                         |
| no option | `--fix`, or `--check` when the `CI` environment variable is set.     |

The default keeps CI honest: a person who builds gets the sources cleaned, while
CI reports the problem instead of making a change nobody reviewed.

A source the parser cannot read is reported and kept as it is. The other
sources are still cleaned, and the command exits with an error.

# Spec functions

A block's spec function goes in `src/spec.ts`, which exports it as `spec`. The builder compiles the file into the library `spec`, and the run workflow imports it:

```go
specFunction := import("@platforma-sdk/workflow-tengo:v2.spec-function")
spec := import(":spec")

announced := specFunction.load(spec)
```

The run workflow then exports the data of what the spec function announces; the comment at the top of `:v2.spec-function` shows how.

A template runs the spec function in the sandbox: QuickJS, a JavaScript engine that the backend runs. The builder adds the call that registers `spec` with the sandbox, so `spec.ts` does not call `registerSpecFunction` itself; a second call would make the render fail. The builder takes that call from `@milaboratory/spec-function-core`, which the package must have installed; `devDependencies` is enough, because its code is compiled into the library. Every package that `spec.ts` imports code from must be installed too.

A block with a second run workflow puts that workflow's spec function in a directory: `src/qc/spec.ts` gives the library `qc.spec`. Only a file named exactly `spec.ts` is a spec function; `qc.spec.ts` is not.

# Code for the sandbox

`src/<name>.sandbox.ts` holds other code that a template runs in the sandbox. The file registers each of its functions itself, with `register(name, fn)` of `@milaboratories/sandbox-js-1-guest`. It gives the library `<name>`, with a dot for each directory: the SDK's own `src/v2/spec-names.sandbox.ts` gives `v2.spec-names`.

The builder compiles a spec function or a `.sandbox.ts` file, with the modules it reaches, into one ES module that imports only `sandbox:sys` from the sandbox runtime. The library exports the module's text, and every template that imports the library carries the text in its pack. The build checks the imports esbuild records; esbuild records no import inside `if (false) { ... }` whose name is written out. The build fails, with a message that names the file, when:

- the code imports a Node built-in (an import statement counts even when nothing uses it);
- it imports a module that cannot be found;
- it calls `import()` or `require()` for a module the builder does not compile in, such as `sandbox:sys`, or with a name esbuild cannot work out from the code;
- `spec.ts` does not export `spec`, or `@milaboratory/spec-function-core` is not installed; when `spec.ts` passes on an export from a module that lacks it, the render fails instead, when the template loads the spec function;
- the package of a `.sandbox.ts` file marks it as free of side effects (`sideEffects` in `package.json`);
- nothing the compiled code keeps imports `sandbox:sys`, so it can register no function;
- another source gives a library of the same id;
- the library would be larger than 2 MiB.

<!--
# Example config & file layout

`package.json`

```json5
{
  // if your repo is a library or template collection, this sets its name in npm repo
  "name": "@milaboratory/tengo-test-repo-1",
  // package version for publishing
  "version": "1.1.0",
  "description": "Test tengo pl template",
  "scripts": {
    // builds source files and puts compiled & normalized sources to ./dist folder
    "build": "pl-tengo-build"
  },
  "license": "UNLICENSED",
  // (see important comment about dependencies)
  "dependencies": {
  },
  "files": [
    "dist"
  ],
  // (see important comment about dependencies)
  "devDependencies": {
    // use latest version of tengo-template-builder package
    "@milaboratory/tengo-template-builder": "1.0.1"
  }
}
```

Standard layout:

```
src
  library-1.lib.tengo
  library-2.lib.tengo
  template-1.tpl.tengo
  template-2.tpl.tengo
package.json
```

### Dependencies

Only if you are developing a library, and use external libraries or templates in your code add such dependencies
in `"dependencies"`, because your users will have to have those libraries as their transient dependencies. In all other
cases use `"devDependencies"`. For example use of `"devDependencies"` is recommended if you are consuming external
library code only in templates. -->
