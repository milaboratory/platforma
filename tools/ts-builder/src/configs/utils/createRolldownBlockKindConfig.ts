import type { RolldownOptions } from "rolldown";
import { buildTsconfig } from "./buildTsconfig";
import { dts } from "rolldown-plugin-dts";
import { createRolldownNodeConfig, type RolldownNodeConfigProps } from "./createRolldownNodeConfig";

export interface RolldownBlockKindConfigProps extends RolldownNodeConfigProps {
  output?: string;
}

/**
 * Imports `contract.d.ts` keeps as imports: the Platforma SDK, whose types a reader knows by name,
 * and Node built-ins. Everything else is written out in the file.
 */
function isKeptImport(id: string): boolean {
  return /^(@platforma-sdk|@milaboratories)\//.test(id) || id.startsWith("node:");
}

/**
 * A kind builds three times, for consumers that want different things — the first two are the
 * split `createRolldownBlockModelConfig` makes.
 *
 * - **`index.js` / `index.cjs`**, dependencies external. What a block imports. A kind
 *   that validates its params depends on a schema library, and a block model that
 *   uses the same one must end up with ONE copy in its bundle: a self-contained kind
 *   would contribute a second, and the model bundle is re-evaluated on every model-VM
 *   call, so the duplicate is paid per call rather than once.
 * - **`kind.js`**, everything inlined. What the registry publishes and what
 *   `build-kind-manifest` hashes into the kind's `manifest.json`. It has to stand alone
 *   because nothing resolves node_modules for it on the way out.
 * - **`contract.d.ts`**, the declaration published beside `kind.js` for agents to read: one
 *   file with the kind's own types written out and the SDK types they use (`@platforma-sdk/*`,
 *   `@milaboratories/*`) imported by name. Inlining the SDK too would put its column-id and
 *   kind-descriptor types in every file, which takes most kinds over the 16 KB an agent is
 *   given. The file name is `KindContractFileName` of `@platforma-sdk/block-tools`, whose
 *   `build-kind-manifest` requires the file and fails naming this target when it is missing.
 */
export function createRolldownBlockKindConfig(
  props?: RolldownBlockKindConfigProps,
): RolldownOptions[] {
  const output = props?.output ?? "dist";
  const input = { kind: "src/index.ts" };
  const transform = { target: "ES2022" };

  return [
    ...createRolldownNodeConfig(props),
    {
      input,
      external: () => false,
      output: {
        dir: output,
        format: "es",
        entryFileNames: "[name].js",
        sourcemap: true,
      },
      transform,
    },
    {
      input: { contract: input.kind },
      external: isKeptImport,
      plugins: [dts({ tsconfig: buildTsconfig(), emitDtsOnly: true, sourcemap: true })],
      output: {
        dir: output,
        format: "es",
        entryFileNames: "[name].js",
        sourcemap: true,
      },
      transform,
    },
  ];
}
