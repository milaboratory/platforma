/**
 * `registerSpecFunction` as platforma2's `@milaboratory/spec-function-core/guest` gives it: the sandbox gets the spec
 * function's `refs`, its `specs` with the resolved specs as an object whose `spec(ref)` gives the spec of a
 * reference that `refs` returned, and its `data`. Unlike the real one, it:
 *  - does not put the inputs into one JSON form (frozen, with sorted keys);
 *  - does not drop a reference that `refs` gives twice;
 *  - throws a plain `Error` for a reference that `refs` did not give;
 *  - does not check what the spec function gives.
 * A test that depends on any of these needs the real one.
 */
import { register } from "@milaboratories/sandbox-js-1-guest";

/** The key of a reference: its block, its workflow and its path. */
const key = (ref) => JSON.stringify([ref.workflow.block, ref.workflow.workflow, ...ref.path]);

/** Registers a spec function's `refs`, `specs` and `data`, `{}` when it has none, with the sandbox. */
export function registerSpecFunction(specFunction) {
  register("data", (args) => (specFunction.data === undefined ? {} : specFunction.data(args)));
  register("refs", (args) => specFunction.refs(args));
  register("specs", (args, resolved, blockId) => {
    const specs = new Map(resolved.map((entry) => [key(entry.ref), entry.spec]));
    const lookup = {
      spec(ref) {
        const spec = specs.get(key(ref));
        if (spec === undefined) throw new Error(`refs did not return ${ref.path.join("/")}`);
        return spec;
      },
    };
    return specFunction.specs(args, lookup, blockId);
  });
}
