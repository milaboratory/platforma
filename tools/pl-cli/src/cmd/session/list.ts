import { Command, Option } from "commander";
import { redactAddress } from "../../address";
import { parsePlToken } from "../../jwt";
import { formatDate, formatTable, outputJson, outputText } from "../../output";
import { SessionStore } from "../../session_store";

export default function sessionListCommand(): Command {
  const cmd = new Command("list").description(
    "List stored sessions: instance ID, login, address, login method and expiry. Never prints " +
      "tokens. DEFAULT: the session that commands without --address use. CURRENT: the session " +
      "that commands use when --address selects its instance.",
  );
  cmd.addOption(
    new Option("-f, --format <format>", "Output format").choices(["text", "json"]).default("text"),
  );
  cmd.action((flags: { format: "text" | "json" }) => {
    sessionList(flags);
  });
  return cmd;
}

export function sessionList(
  flags: { format: "text" | "json" },
  store: SessionStore = new SessionStore(),
): void {
  const now = Date.now();
  const rows = store.list().map(({ instanceId, current, default: isDefault, session }) => {
    let expiresAt: number | undefined;
    try {
      expiresAt = parsePlToken(session.token).expiresAt;
    } catch {
      expiresAt = undefined;
    }
    return {
      instanceId,
      default: isDefault,
      current,
      login: session.login,
      // Files written by earlier versions can hold an address with credentials.
      address: redactAddress(session.address),
      loginMethod: session.loginMethod,
      expiresAt: expiresAt === undefined ? undefined : new Date(expiresAt).toISOString(),
      expired: expiresAt !== undefined && expiresAt <= now,
    };
  });

  if (flags.format === "json") {
    outputJson(rows);
    return;
  }
  if (rows.length === 0) {
    outputText(`No stored sessions in ${store.path}.`);
    return;
  }
  outputText(
    formatTable(
      ["DEFAULT", "CURRENT", "INSTANCE", "LOGIN", "ADDRESS", "METHOD", "EXPIRES"],
      rows.map((r) => [
        r.default ? "*" : "",
        r.current ? "*" : "",
        r.instanceId,
        r.login,
        r.address,
        r.loginMethod === undefined ? "" : `${r.loginMethod.id} (${r.loginMethod.kind})`,
        r.expiresAt === undefined
          ? "(unknown)"
          : formatDate(new Date(r.expiresAt)) + (r.expired ? " (expired)" : ""),
      ]),
    ),
  );
}
