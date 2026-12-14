import type { InstanceCheck } from "../instance_check";
import { errorText, failed, passed, skipped } from "../check_result";

/**
 * ssoSignInCheck (INS-USR-11): a real SSO user signs in for real, as in the Desktop App. The operator
 * signs in at the provider in a browser; the backend takes the answer of the provider and opens a
 * session, and the session reads the root of the user. A wrong claim or group mapping fails here.
 */
export const ssoSignInCheck: InstanceCheck = {
  id: "INS-USR-11",
  needs: "backend",
  retryOnFail: false,
  async run(ctx, signal) {
    if (ctx.options.realUser?.kind !== "sso") {
      return skipped("no SSO user to sign in: run verify with --sso-user");
    }
    try {
      const client = await ctx.realUserClient(signal);
      if (client === undefined) return skipped("no SSO user to sign in");
      await client.withReadTx(
        "verifySsoUser",
        async (tx) => await tx.getResourceData(client.clientRoot, false),
      );
    } catch (e: unknown) {
      return failed(
        `the SSO user could not sign in: ${errorText(e)}`,
        "check the SSO settings of the backend: the claims it reads, the groups it maps and the callback ports",
      );
    }
    return passed("an SSO user signed in for real and opened their own data");
  },
};
