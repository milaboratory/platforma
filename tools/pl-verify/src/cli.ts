import { Command } from "commander";
import type { MiLogger } from "@milaboratories/ts-helpers";
import { buildVerifyResultJson } from "./instance/check_result";
import { formatCheckLine, formatVerifyReport } from "./instance/verify_report";
import {
  readInstanceSnapshot,
  takeInstanceSnapshot,
  writeInstanceSnapshot,
} from "./instance/instance_snapshot";
import { verifyInstance } from "./instance/verify_instance";
import type { RealUserSignIn } from "./instance/verify_context";
import { VerifyContext } from "./instance/verify_context";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

/** stderrLogger writes the log of the clients to stderr, so stdout holds the result only. */
function stderrLogger(verbose: boolean): MiLogger {
  const write = (level: string) => (msg: string) => {
    if (verbose || level !== "info") process.stderr.write(`${level}: ${msg}\n`);
  };
  return { info: write("info"), warn: write("warn"), error: write("error") };
}

/**
 * openInBrowser shows the SSO sign-in address on stderr and opens it in the browser of the system
 * when it can. The address is on stderr also when the browser opens, for a machine without one.
 */
function openInBrowser(url: string): void {
  process.stderr.write(`sign in at the SSO provider in a browser:\n  ${url}\n`);
  const [command, args] =
    process.platform === "darwin"
      ? ["open", [url]]
      : process.platform === "win32"
        ? ["cmd", ["/c", "start", "", url]]
        : ["xdg-open", [url]];
  const opener = spawn(command, args, { detached: true, stdio: "ignore" });
  opener.on("error", () => {});
  opener.unref();
}

/**
 * readPassword asks for a password on the terminal and does not show what is typed. Without a
 * terminal it reads the first line of stdin. The password is never a flag, so it is not in the
 * shell history or the process list.
 */
async function readPassword(prompt: string): Promise<string> {
  const input = process.stdin;
  if (!input.isTTY) {
    const lines = createInterface({ input });
    for await (const line of lines) {
      lines.close();
      return line;
    }
    throw new Error("no password on stdin");
  }
  process.stderr.write(prompt);
  input.setRawMode(true);
  input.resume();
  input.setEncoding("utf8");
  let password = "";
  try {
    for await (const chunk of input) {
      for (const char of chunk as string) {
        if (char === "\r" || char === "\n") return password;
        if (char === "\u0003") throw new Error("cancelled");
        if (char === "\u007f" || char === "\b") password = password.slice(0, -1);
        else password += char;
      }
    }
    return password;
  } finally {
    input.setRawMode(false);
    input.pause();
    process.stderr.write("\n");
  }
}

interface InstanceCommandOptions {
  url: string;
  ssoUser?: string | true;
  kubeconfig?: string;
  namespace?: string;
  user?: string;
  json?: boolean;
  verbose?: boolean;
  snapshot?: string;
  before?: string;
}

function instanceCommand(): Command {
  return new Command("instance")
    .description("Check that an installed Platforma instance works")
    .requiredOption("--url <address>", "address of the backend, as in the Desktop App")
    .option(
      "--sso-user [provider]",
      "sign in a real SSO user in the browser, for INS-USR-11 and INS-SAFE-01; the first SSO sign-in when no provider is named",
    )
    .option(
      "--user <name>",
      "sign in a real LDAP or htpasswd user, for INS-SAFE-01; verify asks for the password",
    )
    .option(
      "--kubeconfig <file>",
      "kubeconfig of the cluster of the backend, for INS-CMP-01; verify reads the cluster with kubectl",
    )
    .option("--namespace <name>", "namespace of the backend, when the cluster has more than one")
    .option("--json", "print the result as JSON")
    .option("-v, --verbose", "show every check and the client log")
    .option("--snapshot <file>", "write the snapshot to compare after an update, run no check")
    .option("--before <file>", "snapshot taken before the update, for the after-update checks")
    .action(async (opts: InstanceCommandOptions) => {
      const logger = stderrLogger(opts.verbose ?? false);

      if (opts.snapshot !== undefined) {
        const ctx = new VerifyContext({ url: opts.url, logger });
        try {
          await writeInstanceSnapshot(opts.snapshot, await takeInstanceSnapshot(ctx));
        } finally {
          await ctx.close();
        }
        return;
      }

      if (opts.ssoUser !== undefined && opts.user !== undefined) {
        throw new Error("give --sso-user or --user, not both");
      }
      const realUser: RealUserSignIn | undefined =
        opts.ssoUser !== undefined
          ? {
              kind: "sso",
              providerId: opts.ssoUser === true ? undefined : opts.ssoUser,
              openUrl: openInBrowser,
            }
          : opts.user !== undefined
            ? {
                kind: "password",
                login: opts.user,
                password: await readPassword(`password of ${opts.user}: `),
              }
            : undefined;
      const before =
        opts.before === undefined ? undefined : await readInstanceSnapshot(opts.before);
      const results = await verifyInstance({
        url: opts.url,
        realUser,
        kubeconfig: opts.kubeconfig,
        namespace: opts.namespace,
        before,
        logger,
        onCheckDone: (result) => {
          if (!opts.json && opts.verbose) process.stderr.write(formatCheckLine(result) + "\n");
        },
      });

      const json = buildVerifyResultJson(results);
      if (opts.json) {
        process.stdout.write(JSON.stringify(json, null, 2) + "\n");
      } else {
        process.stdout.write(formatVerifyReport(results, opts.verbose ?? false) + "\n");
      }
      process.exitCode = json.ok ? 0 : 1;
    });
}

/** buildProgram builds the command line of pl-verify. */
export function buildProgram(): Command {
  const program = new Command();
  program.name("pl-verify").description("Verification of a Platforma installation");
  program.addCommand(instanceCommand());
  return program;
}

/** run parses the arguments and runs pl-verify. */
export async function run(argv: string[] = process.argv): Promise<void> {
  // The clients write some of their log to the console. stdout holds the result of verify only.
  console.log = console.error;
  console.info = console.error;
  console.debug = console.error;
  await buildProgram().parseAsync(argv);
}
