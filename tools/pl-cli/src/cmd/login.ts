import { Command, Option } from "commander";
import {
  plAddressToConfig,
  type AuthInformation,
  type LoginMethod,
  type UnauthenticatedPlClient,
} from "@milaboratories/pl-client";
import { addOptions, AddressOptions } from "../cmd-opts";
import { probeInstance } from "../connection";
import { parsePlToken } from "../jwt";
import { outputText } from "../output";
import { promptLine } from "../prompt";
import { SessionStore, type SessionLoginKind } from "../session_store";
import { openInBrowser, runOidcLogin, sanitizeForTerminal } from "../sso";

export default function loginCommand(): Command {
  const cmd = new Command("login").description(
    "Sign in to a Backend and store the session. Later commands to the same Backend instance use " +
      "the stored session. The default method is SSO when the Backend offers it; give --user " +
      "(and --password) to sign in with a login and password instead.",
  );

  addOptions(cmd, AddressOptions());
  cmd.addOption(
    new Option("-u, --user <user>", "Sign in with this login and a password").env("PL_USER"),
  );
  cmd.addOption(
    new Option(
      "-p, --password <password>",
      "Password (or access token) for --user. Asked for when not given",
    ).env("PL_PASSWORD"),
  );
  cmd.addOption(
    new Option("--method <id>", "ID of the login method to use, as the Backend advertises it"),
  );
  cmd.addOption(new Option("--sso", "Use the SSO login method even when --user is given"));
  cmd.addOption(
    new Option("--no-browser", "Do not open a browser for SSO; only print the sign-in URL"),
  );
  cmd.addOption(
    new Option("--timeout <seconds>", "How long to wait for the SSO sign-in to complete")
      .default(300)
      .argParser((v) => {
        const n = Number(v);
        if (!Number.isFinite(n) || n <= 0) throw new Error("--timeout must be a positive number");
        return n;
      }),
  );

  cmd.action(async (flags) => {
    await login(flags);
  });

  return cmd;
}

export interface LoginFlags {
  address: string;
  user?: string;
  password?: string;
  method?: string;
  sso?: boolean;
  browser?: boolean;
  timeout?: number;
}

/** Signs in to the Backend at `flags.address` and stores the session. */
export async function login(
  flags: LoginFlags,
  store: SessionStore = new SessionStore(),
): Promise<void> {
  const { unauth, instanceId } = await probeInstance(plAddressToConfig(flags.address));
  try {
    if (!(await unauth.requireAuth())) {
      outputText(`The Backend at ${flags.address} needs no authentication. No session was stored.`);
      return;
    }

    const method = pickMethod(unauth, flags);
    const kind: SessionLoginKind =
      method?.kind ?? (unauth.supportedAuthSchemes.token ? "token" : "basic");

    const authInformation =
      method?.kind === "sso"
        ? await ssoLogin(unauth, method, flags)
        : await passwordLogin(unauth, method, kind, flags);

    const token = authInformation.jwtToken;
    if (token === undefined) throw new Error("The Backend returned no token.");
    const claims = parsePlToken(token);
    // Sessions are keyed by the instance ID from the ping answer. A token of another instance
    // would be stored under the wrong key, so store nothing.
    if (claims.issuer !== instanceId)
      throw new Error(
        `The token is for instance ${claims.issuer ?? "(none)"}, but the ping answer names ` +
          `instance ${instanceId}. No session was stored. Make sure that one Backend answers at ` +
          `${flags.address} and try again.`,
      );

    const now = new Date().toISOString();
    store.put(instanceId, {
      login: claims.login,
      address: flags.address,
      token,
      loginMethod: method === undefined ? undefined : { id: method.id, kind },
      createdAt: now,
      updatedAt: now,
    });

    const expiry =
      claims.expiresAt === undefined ? "" : ` until ${new Date(claims.expiresAt).toISOString()}`;
    outputText(
      `Signed in to ${flags.address} (instance ${instanceId}) as "${claims.login}". ` +
        `The session is stored${expiry} in ${store.path}.`,
    );
  } finally {
    await unauth.ll.close();
  }
}

/** Selects the login method: `--method` by ID; `--sso`; a password method when `--user` or
 * `--password` is given; else SSO when the Backend offers it, else a password method.
 * Returns undefined for an old Backend that advertises no methods (password sign-in). */
function pickMethod(unauth: UnauthenticatedPlClient, flags: LoginFlags): LoginMethod | undefined {
  const methods = unauth.loginMethods();
  const describe = () =>
    methods.length === 0
      ? "The Backend advertises no login methods."
      : `Login methods of the Backend: ${methods.map((m) => `${m.id} (${m.kind})`).join(", ")}.`;

  if (flags.method !== undefined) {
    const found = methods.find((m) => m.id === flags.method);
    if (found === undefined)
      throw new Error(`The Backend has no login method "${flags.method}". ${describe()}`);
    return found;
  }
  const sso = methods.find((m) => m.kind === "sso");
  const password = methods.find((m) => m.kind === "basic" || m.kind === "token");
  if (flags.sso) {
    if (sso === undefined) throw new Error(`The Backend offers no SSO login. ${describe()}`);
    return sso;
  }
  if (flags.user !== undefined || flags.password !== undefined) {
    if (password === undefined && methods.length > 0)
      throw new Error(`The Backend offers no password login. ${describe()}`);
    return password;
  }
  return sso ?? password;
}

async function passwordLogin(
  unauth: UnauthenticatedPlClient,
  method: LoginMethod | undefined,
  kind: SessionLoginKind,
  flags: LoginFlags,
): Promise<AuthInformation> {
  // A token method takes only the token; the login comes from the token that the Backend returns.
  const user =
    kind === "token" ? (flags.user ?? "") : (flags.user ?? (await promptLine("Login: ")));
  const password =
    flags.password ??
    (await promptLine(kind === "token" ? "Access token: " : "Password: ", { hidden: true }));
  return await unauth.login(user, password, method?.id);
}

async function ssoLogin(
  unauth: UnauthenticatedPlClient,
  method: Extract<LoginMethod, { kind: "sso" }>,
  flags: LoginFlags,
): Promise<AuthInformation> {
  const signal = AbortSignal.timeout((flags.timeout ?? 300) * 1000);
  const attempt = await unauth.beginSSOLogin(method.id);
  const tokenResponse = await runOidcLogin({
    method,
    nonce: attempt.nonce,
    clientSecret: attempt.clientSecret,
    signal,
    openUrl: async (url) => {
      const redirect = new URL(url).searchParams.get("redirect_uri") ?? "";
      process.stderr.write(
        `Sign in with ${sanitizeForTerminal(method.title)} in the browser. If no browser opens, open this URL:\n\n` +
          `  ${url}\n\n` +
          `The browser must reach ${redirect} on this computer ` +
          `(when you work over SSH, forward that port).\n` +
          `Waiting for the sign-in (up to ${flags.timeout ?? 300} s)...\n`,
      );
      if (flags.browser !== false && !(await openInBrowser(url)))
        process.stderr.write("Could not open a browser; open the URL above.\n");
    },
  }).catch((err: unknown) => {
    if (signal.aborted)
      throw new Error(`SSO sign-in did not complete in ${flags.timeout ?? 300} s.`, { cause: err });
    throw err;
  });
  // The identity provider tokens go to the Backend only. pl-cli keeps the Platforma token.
  return await unauth.loginSSO({ tokenResponse, idP: method.id });
}
