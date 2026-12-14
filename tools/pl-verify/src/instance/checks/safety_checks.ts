import type { PlClient } from "@milaboratories/pl-client";
import { isNotFoundError, isPermissionDenied, isUnauthenticated } from "@milaboratories/pl-client";
import type { InstanceCheck } from "../instance_check";
import { errorText, failed, passed, warned } from "../check_result";

/**
 * leavesNothingBehindCheck (INS-SAFE-02): every resource of the run is under the alternative
 * root of the run; removing the root removes them all. It runs last.
 */
export const leavesNothingBehindCheck: InstanceCheck = {
  id: "INS-SAFE-02",
  needs: "session",
  retryOnFail: true,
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
      return failed(`removing what this run made failed: ${errorText(e)}`);
    }
  },
};

/** verificationSessionMaxMs is the longest life of a session of the verification account (D13). */
export const verificationSessionMaxMs = 2 * 60 * 60 * 1000;

/** jwtExpiryMs returns the expiry of a JWT in Unix milliseconds, or undefined when it has none. */
export function jwtExpiryMs(jwt: string): number | undefined {
  const payload = jwt.split(".")[1];
  if (payload === undefined) throw new Error("the token is not a JWT");
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { exp?: number };
  return claims.exp === undefined ? undefined : claims.exp * 1000;
}

/**
 * othersDataCheck (INS-SAFE-01): the verification account cannot see the data of others. The
 * backend refuses it the list of the users. With a real user (--sso-user or --user), the two accounts
 * also try to read the root of each other, each with a reference that the other got from the
 * backend, and the backend refuses both. Without a real user only the list is checked: a warning.
 */
export const othersDataCheck: InstanceCheck = {
  id: "INS-SAFE-01",
  needs: "session",
  retryOnFail: false,
  async run(ctx, signal) {
    const client = await ctx.client();
    try {
      const users = await client.listUsers();
      return failed(
        `the verification account can list the ${users.length} users of the backend`,
        "report this to MiLaboratories support: the account must see its own data only",
      );
    } catch (e: unknown) {
      if (!isRefusal(e)) {
        return failed(`the list of the users failed in an unexpected way: ${errorText(e)}`);
      }
    }

    const realUser = await ctx.realUserClient(signal);
    if (realUser === undefined) {
      return warned(
        "the backend refuses the verification account the list of the users; no other user was " +
          "given, so the data of another user was not tried",
        "run verify with --sso-user or --user to try the data of a real user too",
      );
    }
    const readsOther = async (
      reader: PlClient,
      owner: PlClient,
      name: string,
    ): Promise<string | undefined> => {
      try {
        await reader.withReadTx(
          "verifyOthersData",
          async (tx) => await tx.getResourceData(owner.clientRoot, false),
        );
        return `${name} read the root of the other account`;
      } catch (e: unknown) {
        return isRefusal(e) ? undefined : `${name} failed in an unexpected way: ${errorText(e)}`;
      }
    };
    const problems = (
      await Promise.all([
        readsOther(client, realUser, "the verification account"),
        readsOther(realUser, client, "the real user"),
      ])
    ).filter((problem) => problem !== undefined);
    if (problems.length > 0) {
      return failed(
        problems.join("; "),
        "report this to MiLaboratories support: an account must see its own data only",
      );
    }
    return passed(
      "the backend refuses the verification account the list of the users, and the verification " +
        "account and a real user cannot read the root of each other",
    );
  },
};

/** isRefusal tells whether e is the backend refusing a call, not a failure of the call. */
function isRefusal(e: unknown): boolean {
  return isPermissionDenied(e) || isUnauthenticated(e) || isNotFoundError(e);
}

/** sessionLifetimeCheck (INS-SAFE-03): the session of the verification account ends within two
 * hours of the sign-in (D13). */
export const sessionLifetimeCheck: InstanceCheck = {
  id: "INS-SAFE-03",
  needs: "session",
  retryOnFail: false,
  async run(ctx) {
    const auth = await ctx.signIn();
    if (auth.jwtToken === undefined) return passed("the backend asks for no sign-in");

    const expiresAt = jwtExpiryMs(auth.jwtToken);
    if (expiresAt === undefined) {
      return failed(
        "the session of the verification account has no end",
        "report this to MiLaboratories support",
      );
    }
    const leftMs = expiresAt - Date.now();
    if (leftMs > verificationSessionMaxMs) {
      return failed(
        `the session of the verification account ends in ${Math.round(leftMs / 60_000)} minutes, ` +
          `later than two hours`,
        "report this to MiLaboratories support",
      );
    }
    return passed(
      `the session of the verification account ends in ${Math.round(leftMs / 60_000)} minutes`,
    );
  },
};
