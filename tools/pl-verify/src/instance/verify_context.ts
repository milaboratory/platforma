import type { AuthInformation, LoginMethod, PlClientConfig } from "@milaboratories/pl-client";
import { PlClient, UnauthenticatedPlClient, plAddressToConfig } from "@milaboratories/pl-client";
import type { ClientDownload, ClientUpload } from "@milaboratories/pl-drivers";
import { LsDriver, createDownloadClient, createUploadBlobClient } from "@milaboratories/pl-drivers";
import type { MiLogger, Signer } from "@milaboratories/ts-helpers";
import { HmacSha256Signer } from "@milaboratories/ts-helpers";
import { randomBytes, randomUUID } from "node:crypto";
import type { InstanceSnapshot } from "./instance_snapshot";
import type { InstanceReadings } from "./instance_readings";
import { readInstanceReadings } from "./instance_readings";
import { signInWithSso } from "./sso_sign_in";

/** defaultColdStartWaitMs is the wait of one cold start before the one retry (D4). */
export const defaultColdStartWaitMs = 60_000;

/** PingResponse is the answer of the backend to a ping. */
type PingResponse = Awaited<ReturnType<UnauthenticatedPlClient["ping"]>>;

/** defaultVerifyUser is the user that the installer makes for verify (D13), like the admin. */
export const defaultVerifyUser = "platforma-verification";

/**
 * VerifySignIn is how verify signs in (D13). Nothing of it is stored or sent anywhere but to the backend
 * and the provider.
 *   - user: a user of the instance. provider names the sign-in method: the id the backend advertises,
 *     or a kind: "sso" (the first SSO method), "ldap" or "htpasswd" (the first method with a name and
 *     password). Not set: the default method of the backend. With SSO the operator signs in at the
 *     provider in a browser, as in the Desktop App, and login is not used; openUrl opens the sign-in
 *     page. password is asked only when the method needs it.
 *   - session: a sign-in that the caller already holds, such as the session of the Desktop App.
 */
export type VerifySignIn =
  | {
      kind: "user";
      login: string;
      provider?: string;
      password: () => Promise<string>;
      openUrl: (url: string) => void;
    }
  | { kind: "session"; authInformation: AuthInformation };

/**
 * pickLoginMethod returns the sign-in method that --auth-provider names: the method with that id, else
 * for "sso" the first SSO method, for "ldap" or "htpasswd" the first method with a name and password
 * (the client cannot tell the two apart). It returns undefined when provider is not set: the backend
 * then takes its default method. It throws when the backend has no such method.
 */
export function pickLoginMethod(
  methods: LoginMethod[],
  provider: string | undefined,
): LoginMethod | undefined {
  if (provider === undefined) return undefined;
  const method =
    methods.find((m) => m.id === provider) ??
    (provider === "sso"
      ? methods.find((m) => m.kind === "sso")
      : provider === "ldap" || provider === "htpasswd"
        ? methods.find((m) => m.kind === "basic")
        : undefined);
  if (method === undefined) {
    const known = methods.map((m) => `${m.id} (${m.kind})`).join(", ");
    throw new Error(`the backend has no sign-in method ${provider}; it has: ${known}`);
  }
  return method;
}

/** VerifyInstanceOptions are the inputs of `verify instance`. */
export interface VerifyInstanceOptions {
  /** The address of the backend, as the Desktop App takes it. */
  url: string;
  /** Run the group "The network of the user": set by the Desktop App (D19). */
  userNetwork?: boolean;
  /** The proxy of the gRPC connection to the backend, as the Desktop App connects (D17, D23). */
  grpcProxy?: PlClientConfig["grpcProxy"];
  /** The proxy of the HTTP calls of the drivers (upload, download), as the Desktop App makes them. */
  httpProxy?: PlClientConfig["httpProxy"];
  /** How verify signs in. Needed when the backend asks for a sign-in. */
  signIn?: VerifySignIn;
  /** The snapshot the updater took before the update (`--before`, D18). */
  before?: InstanceSnapshot;
  /** Wait of one cold start, before the one retry of a failed check (D4). Default: 60 s. */
  coldStartWaitMs?: number;
  /** Limit of the whole run (D4). Default: 20 minutes. */
  runBudgetMs?: number;
  /** Limit of one attempt of one check. Default: 5 minutes. */
  checkTimeoutMs?: number;
  logger: MiLogger;
  signal?: AbortSignal;
  /** Called after each check, for progress in the Desktop App panel and the CLI. */
  onCheckDone?: (result: import("./check_result").CheckResult) => void;
  /** Called when a check starts, so a caller can show which check runs now. */
  onCheckStarted?: (check: import("./check_catalog").CheckDefinition) => void;
  /**
   * Called when a failed check waits one cold start before its second attempt (D4). The wait can
   * be minutes; without this a caller sees no progress for that time.
   */
  onCheckRetry?: (retry: VerifyCheckRetry) => void;
}

/** VerifyCheckRetry tells that a check failed once and waits before its second attempt. */
export interface VerifyCheckRetry {
  check: import("./check_catalog").CheckDefinition;
  /** The message of the failed first attempt. */
  firstMessage: string;
  /** The wait before the second attempt, in milliseconds. */
  waitMs: number;
}

/** VerifyContext holds the connection to the instance, shared by the checks of one run. */
export class VerifyContext {
  /** The name of the alternative root of this run: every resource `verify` makes is under it,
   * so INS-SAFE-02 removes it in one call. */
  public readonly alternativeRoot = `verify_instance_${randomUUID()}`;
  public readonly plConfig: PlClientConfig;
  /** The signer of local file handles. Only this process reads it. */
  public readonly signer: Signer = new HmacSha256Signer(randomBytes(32).toString("hex"));

  private unauthClient?: UnauthenticatedPlClient;
  private plClient?: PlClient;
  private pingResponse?: PingResponse;
  private authInformation?: AuthInformation;
  private cachedReadings?: InstanceReadings;
  /** extraRoots are the alternative roots of the clients of newClient. */
  private readonly extraRoots: string[] = [];
  /** rootMade tells that a client made the alternative root and no removal took it away since. */
  private rootMade = false;
  private drivers?: {
    downloadClient: ClientDownload;
    uploadClient: ClientUpload;
    lsDriver: LsDriver;
  };

  constructor(public readonly options: VerifyInstanceOptions) {
    this.plConfig = plAddressToConfig(options.url);
    this.plConfig.alternativeRoot = this.alternativeRoot;
    if (options.grpcProxy !== undefined) this.plConfig.grpcProxy = options.grpcProxy;
    if (options.httpProxy !== undefined) this.plConfig.httpProxy = options.httpProxy;
  }

  /**
   * backend is where the client connects, from the client config: the host without brackets, the port,
   * and whether it uses TLS. An address with no scheme connects without TLS.
   */
  get backend(): { host: string; port: number; tls: boolean } {
    const url = new URL(`tcp://${this.plConfig.hostAndPort}`);
    return {
      host: url.hostname.replace(/^\[|\]$/g, ""),
      port: Number(url.port),
      tls: this.plConfig.ssl,
    };
  }

  get logger(): MiLogger {
    return this.options.logger;
  }

  /** coldStartWaitMs is the wait of one cold start of this run (D4). */
  get coldStartWaitMs(): number {
    return this.options.coldStartWaitMs ?? defaultColdStartWaitMs;
  }

  /** unauthenticated returns the client that needs no sign-in. */
  async unauthenticated(): Promise<UnauthenticatedPlClient> {
    this.unauthClient ??= await UnauthenticatedPlClient.build(this.plConfig);
    return this.unauthClient;
  }

  /** ping returns the ping answer of the backend, taken once per run. */
  async ping(): Promise<PingResponse> {
    this.pingResponse ??= await (await this.unauthenticated()).ping();
    return this.pingResponse;
  }

  /** signIn signs in once per run; INS-AUTH-01 calls it first. */
  async signIn(): Promise<AuthInformation> {
    this.authInformation ??= await this.signInOnce();
    return this.authInformation;
  }

  private async signInOnce(): Promise<AuthInformation> {
    const unauth = await this.unauthenticated();
    if (!(await unauth.requireAuth())) return {};
    const signIn = this.options.signIn;
    if (signIn === undefined) {
      throw new Error("the backend asks for a sign-in: give the user of verify");
    }
    if (signIn.kind === "session") return signIn.authInformation;

    await unauth.authMethods();
    const methods = unauth.loginMethods();
    const method = pickLoginMethod(methods, signIn.provider);
    if (method?.kind === "sso") {
      const signal = this.options.signal ?? new AbortController().signal;
      return await signInWithSso(unauth, method, signIn.openUrl, signal);
    }
    return await unauth.login(signIn.login, await signIn.password(), method?.id);
  }

  /** readings returns the readings of the instance statistics context, read once per run after the
   * sign-in: the instance statistics of the runner and the health readings of the health controller. */
  async readings(): Promise<InstanceReadings> {
    this.cachedReadings ??= await readInstanceReadings(await this.client());
    return this.cachedReadings;
  }

  /** stats returns the instance statistics, read fresh at each call: the runner writes them every 10 s. */
  async stats(): Promise<InstanceReadings> {
    return await readInstanceReadings(await this.client());
  }

  /** client returns the signed-in client; its root is the alternative root of this run. */
  async client(): Promise<PlClient> {
    if (this.plClient === undefined) {
      const authInformation = await this.signIn();
      this.rootMade = true;
      this.plClient = await PlClient.init(this.plConfig, { authInformation });
    }
    return this.plClient;
  }

  /**
   * newClient returns a second signed-in client on an alternative root of its own, named after the
   * root of this run and label. It cannot share the root of the run: a client that starts on an
   * alternative root makes it anew and drops the old one. removeAlternativeRoot removes it too.
   * The caller closes the client; the middle layer closes the client it is given.
   */
  async newClient(label: string): Promise<PlClient> {
    const authInformation = await this.signIn();
    const alternativeRoot = `${this.alternativeRoot}_${label}`;
    this.extraRoots.push(alternativeRoot);
    this.rootMade = true;
    return await PlClient.init({ ...this.plConfig, alternativeRoot }, { authInformation });
  }

  /** storageDrivers returns the upload, download and listing clients of the Desktop App. */
  async storageDrivers(): Promise<NonNullable<VerifyContext["drivers"]>> {
    if (this.drivers === undefined) {
      const client = await this.client();
      this.drivers = {
        downloadClient: createDownloadClient(this.logger, client),
        uploadClient: createUploadBlobClient(client, this.logger),
        lsDriver: await LsDriver.init(
          this.logger,
          client,
          this.signer,
          () => Promise.resolve(undefined),
          [],
        ),
      };
    }
    return this.drivers;
  }

  /**
   * removeAlternativeRoot removes the alternative root of this run, with everything `verify`
   * made under it. It returns true if the root existed. It closes the client of the run first:
   * a client cannot remove the root it works in.
   */
  async removeAlternativeRoot(): Promise<boolean> {
    const authInformation = await this.signIn();
    await this.closeRunClient();
    const rootConfig: PlClientConfig = { ...this.plConfig, alternativeRoot: undefined };
    const rootClient = await PlClient.init(rootConfig, { authInformation });
    try {
      for (const extraRoot of this.extraRoots) await rootClient.deleteAlternativeRoot(extraRoot);
      const existed = await rootClient.deleteAlternativeRoot(this.alternativeRoot);
      this.rootMade = false;
      return existed;
    } finally {
      await rootClient.close();
    }
  }

  /**
   * leftRoot tells that the run made its alternative root and did not remove it since: a removal that
   * failed, or a client made after the removal, leaves it.
   */
  leftRoot(): boolean {
    return this.rootMade;
  }

  /** close closes every connection of the run, the one that needs no sign-in too. */
  async close(): Promise<void> {
    await this.closeRunClient();
    await this.unauthClient?.ll.close();
    this.unauthClient = undefined;
  }

  /** closeRunClient closes the client of the run and its drivers: a client cannot remove its root. */
  private async closeRunClient(): Promise<void> {
    this.drivers?.downloadClient.close();
    this.drivers?.uploadClient.close();
    this.drivers = undefined;
    await this.plClient?.close();
    this.plClient = undefined;
  }
}
