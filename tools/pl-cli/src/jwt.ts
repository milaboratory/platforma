/** Claims of a Platforma token that pl-cli reads. The Backend verifies the token; pl-cli only
 * reads the claims to name the login and to know the expiry time. */
export interface PlTokenClaims {
  /** The login of the user. */
  login: string;
  /** The instance ID of the Backend that issued the token. */
  issuer?: string;
  /** Expiry time, ms since epoch. */
  expiresAt?: number;
}

/** Reads the claims of a Platforma JWT without verifying its signature. */
export function parsePlToken(token: string): PlTokenClaims {
  const part = token.split(".")[1];
  if (part === undefined) throw new Error("The Backend returned a token that is not a JWT.");
  let payload: { sub?: unknown; iss?: unknown; exp?: unknown; user?: { login?: unknown } };
  try {
    payload = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
  } catch (err) {
    throw new Error("The Backend returned a token that is not a JWT.", { cause: err });
  }
  // Current Backends write the login to "sub" and copy it to the deprecated "user.login". Old
  // Backends write the login only to "user.login" and can put a user ID into "sub".
  const login =
    typeof payload.user?.login === "string" && payload.user.login !== ""
      ? payload.user.login
      : typeof payload.sub === "string" && payload.sub !== ""
        ? payload.sub
        : undefined;
  if (login === undefined) throw new Error("The token from the Backend has no login.");
  return {
    login,
    issuer: typeof payload.iss === "string" ? payload.iss : undefined,
    expiresAt: typeof payload.exp === "number" ? payload.exp * 1000 : undefined,
  };
}
