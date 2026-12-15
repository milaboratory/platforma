import type { InstanceCheck } from "../instance_check";
import { errorText, failed, passed, failedFrom } from "../check_result";

/**
 * leavesNothingBehindCheck (INS-SAFE-02): every resource of the run is under the alternative
 * root of the run; removing the root removes them all. It runs last.
 */
export const leavesNothingBehindCheck: InstanceCheck = {
  id: "INS-SAFE-02",
  needs: "session",
  retry: "transient",
  async run(ctx) {
    try {
      const existed = await ctx.removeAlternativeRoot();
      if (!existed) {
        return failed(
          `the root of this run (${ctx.alternativeRoot}) was not there to remove`,
          "report this to MiLaboratories support",
        );
      }
      const stillThere = await ctx.removeAlternativeRoot();
      if (stillThere) {
        return failed(
          `the root of this run (${ctx.alternativeRoot}) is still there after its removal`,
          "report this to MiLaboratories support",
        );
      }
      return passed("everything this run made is removed");
    } catch (e: unknown) {
      return failedFrom(e, `removing what this run made failed: ${errorText(e)}`);
    }
  },
};
