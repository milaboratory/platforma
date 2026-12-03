import { createInterface } from "node:readline";

/** Reads one line from the terminal. Shows the typed characters unless `hidden` is true.
 * Fails when stdin is not a terminal, so scripts get an error instead of a wait. */
export async function promptLine(
  question: string,
  opts: { hidden?: boolean } = {},
): Promise<string> {
  const input = process.stdin;
  const output = process.stderr;
  if (!input.isTTY)
    throw new Error(`Cannot ask for input: stdin is not a terminal. (${question.trim()})`);

  if (!opts.hidden) {
    const rl = createInterface({ input, output, terminal: true });
    try {
      return await new Promise<string>((resolve) => rl.question(question, resolve));
    } finally {
      rl.close();
    }
  }

  output.write(question);
  input.setRawMode(true);
  input.resume();
  input.setEncoding("utf8");
  try {
    return await new Promise<string>((resolve, reject) => {
      let value = "";
      const onData = (chunk: string) => {
        for (const ch of chunk) {
          if (ch === "\r" || ch === "\n" || ch === "\u0004") {
            input.removeListener("data", onData);
            output.write("\n");
            resolve(value);
            return;
          }
          if (ch === "\u0003") {
            input.removeListener("data", onData);
            output.write("\n");
            reject(new Error("Cancelled."));
            return;
          }
          if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
          else value += ch;
        }
      };
      input.on("data", onData);
    });
  } finally {
    input.setRawMode(false);
    input.pause();
  }
}
