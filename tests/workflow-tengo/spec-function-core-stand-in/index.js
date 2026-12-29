/**
 * `specFunctionRegistry` as platforma2's `@milaboratory/spec-function-core` gives it: the parts of a spec function in the
 * form the workflow calls them, where `specs` gets the resolved specs as a list and `data` is always there. Unlike the
 * real one, it:
 *  - does not put the inputs into one JSON form (frozen, with sorted keys);
 *  - does not drop a reference that `refs` gives twice;
 *  - throws a plain `Error` for a reference that `refs` did not give;
 *  - does not check what the spec function gives.
 * A test that depends on any of these needs the real one.
 */

/** The key of a reference: its block, its workflow and its path. */
const key = (ref) => JSON.stringify([ref.workflow.block, ref.workflow.workflow, ...ref.path]);

/** The functions of a spec function that a workflow calls. */
export function specFunctionRegistry(specFunction) {
  return {
    refs: (args) => specFunction.refs(args),
    specs: (args, resolved, blockId) => {
      const specs = new Map(resolved.map((entry) => [key(entry.ref), entry.spec]));
      const lookup = {
        spec(ref) {
          const spec = specs.get(key(ref));
          if (spec === undefined) throw new Error(`refs did not return ${ref.path.join("/")}`);
          return spec;
        },
      };
      return specFunction.specs(args, lookup, blockId);
    },
    data: (args) => (specFunction.data === undefined ? {} : specFunction.data(args)),
  };
}
