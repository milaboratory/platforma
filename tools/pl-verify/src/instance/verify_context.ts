import type { AuthInformation, PlClientConfig } from "@milaboratories/pl-client";
import { PlClient, UnauthenticatedPlClient, plAddressToConfig } from "@milaboratories/pl-client";
import type { ClientDownload, ClientUpload } from "@milaboratories/pl-drivers";
import { LsDriver, createDownloadClient, createUploadBlobClient } from "@milaboratories/pl-drivers";
import type { MiLogger, Signer } from "@milaboratories/ts-helpers";
import { HmacSha256Signer } from "@milaboratories/ts-helpers";
import { randomBytes, randomUUID } from "node:crypto";
import type { InstanceSnapshot } from "./instance_snapshot";
import type { InstanceReadings } from "./instance_readings";
import { readInstanceReadings, readStatsReadings } from "./instance_readings";
import { signInWithSso } from "./sso_sign_in";

/** defaultColdStartWaitMs is the wait of one cold start before the one retry (D4). */
export const defaultColdStartWaitMs = 60_000;

/** PingResponse is the answer of the backend to a ping. */
type PingResponse = Awaited<ReturnType<UnauthenticatedPlClient["ping"]>>;

/**
 * RealUserSignIn is how verify signs in a real user of the instance, for INS-USR-11 and INS-SAFE-01.
 * Nothing of it is stored or sent anywhere but to the backend and the provider.
 *   - sso: the operator signs in at the provider in a browser, as in the Desktop App; openUrl opens
 *     the sign-in page. providerId picks the SSO method; the first one when not set.
 *   - password: the name and password of an LDAP or htpasswd user, which the backend checks.
 */
export type RealUserSignIn =
  | { kind: "sso"; providerId?: string; openUrl: (url: string) => void }
  | { kind: "password"; login: string; password: string; providerId?: string };

/** VerifyInstanceOptions are the inputs of `verify instance`. */
export interface VerifyInstanceOptions {
  /** The address of the backend, as the Desktop App takes it. */
  url: string;
  /** The verification key that `platforma --print-verification-key` prints (D13). verify signs in
   * with it as the verification account; each sign-in resets that account. */
  key?: string;
  /** Run the group "The network of the user": set by the Desktop App (D19). */
  userNetwork?: boolean;
  /** A real user to sign in, for INS-USR-11 and INS-SAFE-01. */
  realUser?: RealUserSignIn;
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
  /** realUserSession is the sign-in of the real user, made once per run. */
  private realUserSession?: Promise<PlClient | undefined>;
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
    if (this.authInformation !== undefined) return this.authInformation;
    const unauth = await this.unauthenticated();
    if (!(await unauth.requireAuth())) {
      this.authInformation = {};
      return this.authInformation;
    }
    if (this.options.key === undefined) {
      throw new MissingCredentialsError();
    }
    // The key is a token credential whatever login methods the backend advertises: the backend
    // takes a valid verification key before its login methods.
    this.authInformation = { jwtToken: await unauth.ll.loginWithToken(this.options.key) };
    return this.authInformation;
  }

  /** readings returns the readings of the instance, read once per run after the sign-in: the backend
   * writes the status readings at the sign-in (D14). */
  async readings(): Promise<InstanceReadings> {
    if (this.cachedReadings === undefined) {
      const authInformation = await this.signIn();
      const rootConfig: PlClientConfig = { ...this.plConfig, alternativeRoot: undefined };
      const rootClient = await PlClient.init(rootConfig, { authInformation });
      try {
        this.cachedReadings = await readInstanceReadings(rootClient);
      } finally {
        await rootClient.close();
      }
    }
    return this.cachedReadings;
  }

  /**
   * realUserClient signs the real user of the options in, once per run, and returns a client on the
   * own root of that user; undefined when the options name no real user. A failed sign-in throws, at
   * every call of the run.
   */
  async realUserClient(signal: AbortSignal): Promise<PlClient | undefined> {
    this.realUserSession ??= this.signInRealUser(signal);
    return await this.realUserSession;
  }

  private async signInRealUser(signal: AbortSignal): Promise<PlClient | undefined> {
    const realUser = this.options.realUser;
    if (realUser === undefined) return undefined;
    const unauth = await this.unauthenticated();
    let authInformation: AuthInformation;
    if (realUser.kind === "password") {
      authInformation = await unauth.login(realUser.login, realUser.password, realUser.providerId);
    } else {
      await unauth.authMethods();
      const methods = unauth.loginMethods().flatMap((m) => (m.kind === "sso" ? [m] : []));
      const method =
        realUser.providerId === undefined
          ? methods[0]
          : methods.find((m) => m.id === realUser.providerId);
      if (method === undefined) {
        throw new Error(
          realUser.providerId === undefined
            ? "the backend has no SSO sign-in"
            : `the backend has no SSO sign-in ${realUser.providerId}`,
        );
      }
      authInformation = await signInWithSso(unauth, method, realUser.openUrl, signal);
    }
    const rootConfig: PlClientConfig = { ...this.plConfig, alternativeRoot: undefined };
    return await PlClient.init(rootConfig, { authInformation });
  }

  /** stats returns the instance statistics, read fresh at each call: the runner writes them every 10 s. */
  async stats(): Promise<InstanceReadings> {
    return await readStatsReadings(await this.client());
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

  /** close closes every connection of the run: the one that needs no sign-in and the real user too. */
  async close(): Promise<void> {
    await this.closeRunClient();
    await this.unauthClient?.ll.close();
    this.unauthClient = undefined;
    const realUser = await this.realUserSession?.catch(() => undefined);
    this.realUserSession = undefined;
    await realUser?.close();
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

/** MissingCredentialsError tells that the backend asks for a sign-in and the run has no credentials. */
export class MissingCredentialsError extends Error {
  constructor() {
    super("the backend asks for a sign-in, but no verification key was given (--key)");
    this.name = "MissingCredentialsError";
  }
}
