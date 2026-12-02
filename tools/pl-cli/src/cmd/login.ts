import { Command, Option } from "commander";
import {
  plAddressToConfig,
  type AuthInformation,
  type LoginMethod,
  type UnauthenticatedPlClient,
} from "@milaboratories/pl-client";
import { addOptions, AddressOptions } from "../cmd-opts";
import { OldBackendMessage, MinSessionBackendVersion, probeInstance } from "../connection";
import { parsePlToken } from "../jwt";
import { formatTable, outputJson, outputText } from "../output";
import { promptLine } from "../prompt";
import { SessionStore, type SessionLoginKind } from "../session_store";
import { openInBrowser, runOidcLogin, sanitizeForTerminal } from "../sso";

export default function loginCommand(): Command {
  const cmd = new Command("login").description(
    "Sign in to a Backend and store the session. Later commands to the same Backend instance use " +
      "the stored session. Select the login method with --method <id>; see the IDs with " +
      `--list-methods. Needs Backend v${MinSessionBackendVersion} or newer.`,
  );

  addOptions(cmd, AddressOptions());
  cmd.addOption(
    new Option(
      "--method <id>",
      "ID of the login method (SSO provider, password or token method). Required to sign in",
    ),
  );
  cmd.addOption(
    new Option("--list-methods", "Show the login methods of the Backend and exit; do not sign in"),
  );
  cmd.addOption(
    new Option("-f, --format <format>", "Output format of --list-methods")
      .choices(["text", "json"])
      .default("text"),
  );
  cmd.addOption(
    new Option("-u, --user <user>", "Login for a password method. Asked for when not given").env(
      "PL_USER",
    ),
  );
  cmd.addOption(
    new Option(
      "-p, --password <password>",
      "Password, or the token for a token method. Asked for when not given",
    ).env("PL_PASSWORD"),
  );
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
    if (flags.listMethods) await listMethods(flags);
    else await login(flags);
  });

  return cmd;
}

export interface LoginFlags {
  address: string;
  user?: string;
  password?: string;
  method?: string;
  browser?: boolean;
  timeout?: number;
}

/** Formats login methods as a table: ID, KIND, TITLE, ISSUER (SSO only). */
export function formatLoginMethods(methods: LoginMethod[]): string {
  if (methods.length === 0) return "The Backend advertises no login methods.";
  return formatTable(
    ["ID", "KIND", "TITLE", "ISSUER"],
    methods.map((m) => [
      sanitizeForTerminal(m.id),
      m.kind,
      sanitizeForTerminal(m.title),
      m.kind === "sso" ? sanitizeForTerminal(m.issuer) : "",
    ]),
  );
}

/** Prints the login methods of the Backend at `flags.address`. Does not sign in. */
export async function listMethods(flags: {
  address: string;
  format?: "text" | "json";
}): Promise<void> {
  const { unauth } = await probeInstance(plAddressToConfig(flags.address));
  try {
    const methods = unauth.loginMethods();
    if (flags.format === "json")
      outputJson(
        methods.map((m) =>
          m.kind === "sso"
            ? { id: m.id, kind: m.kind, title: m.title, issuer: m.issuer }
            : { id: m.id, kind: m.kind, title: m.title },
        ),
      );
    else outputText(formatLoginMethods(methods));
  } finally {
    await unauth.ll.close();
  }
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
    if (claims.issuer === undefined) throw new Error(OldBackendMessage);
    if (claims.issuer !== instanceId)
      throw new Error(
        `The token is for instance ${claims.issuer}, but the ping answer names ` +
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

/** Selects the login method named by `--method`. The method is never chosen implicitly, so
 * the user always knows which identity provider gets the sign-in.
 *
 * Exception: an old Backend that requires authentication but advertises no method that pl-cli
 * can use (no auth:v2). Without `--method`, this returns undefined, and the caller signs in with
 * login and password on the legacy path. */
function pickMethod(unauth: UnauthenticatedPlClient, flags: LoginFlags): LoginMethod | undefined {
  const methods = unauth.loginMethods();
  if (flags.method === undefined) {
    if (methods.length === 0) return undefined;
    throw new Error(
      `Select a login method with --method <id>. Login methods of the Backend:\n\n` +
        `${formatLoginMethods(methods)}\n\n` +
        `Run: pl-cli login -a ${flags.address} --method <id>`,
    );
  }
  const found = methods.find((m) => m.id === flags.method);
  if (found === undefined)
    throw new Error(
      `The Backend has no login method "${flags.method}". Login methods of the Backend:\n\n` +
        formatLoginMethods(methods),
    );
  return found;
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
