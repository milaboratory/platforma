import { Command, Option } from "commander";
import type { MiLogger } from "@milaboratories/ts-helpers";
import { buildVerifyResultJson } from "./instance/check_result";
import { formatCheckLine, formatVerifyReport } from "./instance/verify_report";
import {
  readInstanceSnapshot,
  takeInstanceSnapshot,
  writeInstanceSnapshot,
} from "./instance/instance_snapshot";
import { verifyInstance } from "./instance/verify_instance";
import { VerifyContext } from "./instance/verify_context";

/** stderrLogger writes the log of the clients to stderr, so stdout holds the result only. */
function stderrLogger(verbose: boolean): MiLogger {
  const write = (level: string) => (msg: string) => {
    if (verbose || level !== "info") process.stderr.write(`${level}: ${msg}\n`);
  };
  return { info: write("info"), warn: write("warn"), error: write("error") };
}

interface InstanceCommandOptions {
  url: string;
  key?: string;
  json?: boolean;
  verbose?: boolean;
  snapshot?: string;
  before?: string;
}

function instanceCommand(): Command {
  return new Command("instance")
    .description("Check that an installed Platforma instance works")
    .requiredOption("--url <address>", "address of the backend, as in the Desktop App")
    .addOption(
      new Option(
        "--key <key>",
        "verification key, printed on the backend host by `platforma --print-verification-key`",
      ).env("PL_VERIFY_KEY"),
    )
    .option("--json", "print the result as JSON")
    .option("-v, --verbose", "show every check and the client log")
    .option("--snapshot <file>", "write the snapshot to compare after an update, run no check")
    .option("--before <file>", "snapshot taken before the update, for the after-update checks")
    .action(async (opts: InstanceCommandOptions) => {
      const logger = stderrLogger(opts.verbose ?? false);

      if (opts.snapshot !== undefined) {
        const ctx = new VerifyContext({ url: opts.url, key: opts.key, logger });
        try {
          await writeInstanceSnapshot(opts.snapshot, await takeInstanceSnapshot(ctx));
        } finally {
          await ctx.close();
        }
        return;
      }

      const before =
        opts.before === undefined ? undefined : await readInstanceSnapshot(opts.before);
      const results = await verifyInstance({
        url: opts.url,
        key: opts.key,
        before,
        logger,
        onCheckDone: (result) => {
          if (!opts.json && opts.verbose) process.stderr.write(formatCheckLine(result) + "\n");
        },
      });

      const json = buildVerifyResultJson(results);
      if (opts.json) {
        console.log(JSON.stringify(json, null, 2));
      } else {
        console.log(formatVerifyReport(results, opts.verbose ?? false));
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
  await buildProgram().parseAsync(argv);
}
