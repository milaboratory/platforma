import { decodeLicenseToken } from "@milaboratories/pl-client";
import type { InstanceCheck } from "../instance_check";
import { errorText, failed, passed, warned } from "../check_result";

/** licenceWarningDays is how long before its end a licence gives a warning (INS-LIC-01). */
export const licenceWarningDays = 30;

const msPerDay = 24 * 60 * 60 * 1000;

/**
 * signInCheck (INS-AUTH-01): `verify` signs in as the verification account (D13), by its name with no
 * password. The backend lets it in for two hours after the backend starts; the sign-in resets the account.
 */
export const signInCheck: InstanceCheck = {
  id: "INS-AUTH-01",
  needs: "backend",
  retryOnFail: true,
  async run(ctx) {
    try {
      const auth = await ctx.signIn();
      await ctx.client();
      if (auth.jwtToken === undefined) {
        return passed("the backend asks for no sign-in");
      }
      return passed("signed in as the verification account");
    } catch (e: unknown) {
      return failed(
        `sign-in failed: ${errorText(e)}`,
        "restart the backend: the verification account signs in only for two hours after the backend starts",
      );
    }
  },
};

/**
 * licenceCheck (INS-LIC-01): the backend really fetched a valid licence.
 * Warning when it ends in less than 30 days.
 */
export const licenceCheck: InstanceCheck = {
  id: "INS-LIC-01",
  needs: "session",
  retryOnFail: true,
  async run(ctx) {
    const client = await ctx.client();
    const licence = await client.license();
    if (!licence.isOk) {
      return failed(
        `the backend has no valid licence: the licence server answered ${licence.status}`,
        "check the licence key and that the backend reaches the licence server",
      );
    }

    let payload;
    try {
      payload = decodeLicenseToken(licenceTokenFromBody(licence.responseBody));
    } catch (e: unknown) {
      return failed(
        `the licence the backend holds cannot be read: ${errorText(e)}`,
        "restart the backend so it fetches the licence again",
      );
    }

    if (payload.le === undefined) {
      return passed("the licence is valid; its end date is not in the token");
    }
    const endsAt = new Date(payload.le * 1000);
    const daysLeft = Math.floor((endsAt.getTime() - Date.now()) / msPerDay);
    if (daysLeft < 0) {
      return failed(
        `the licence ended on ${endsAt.toISOString().slice(0, 10)}`,
        "renew the licence",
      );
    }
    if (daysLeft < licenceWarningDays) {
      return warned(
        `the licence ends in ${daysLeft} days, on ${endsAt.toISOString().slice(0, 10)}`,
        "renew the licence",
      );
    }
    return passed(`the licence is valid until ${endsAt.toISOString().slice(0, 10)}`);
  },
};

/** licenceTokenFromBody returns the licence token from the License answer; the backend
 * passes the body of the licence server on, a JSON string that holds the token. */
export function licenceTokenFromBody(body: Uint8Array): string {
  const text = new TextDecoder().decode(body).trim();
  if (!text.startsWith('"')) return text;
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== "string") throw new Error("the licence answer is not a token");
  return parsed;
}
