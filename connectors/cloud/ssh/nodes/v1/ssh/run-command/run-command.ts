import { commandsOf, fail, session, type Client, type Ctx } from "../lib/ssh";

type Input = { command: string; stdin?: string; timeoutSeconds?: number; allowFailure?: boolean; repeatable?: boolean };
type Output = { exitCode: number | null; signal: string | null; stdout: string; stderr: string; truncated: boolean };

const MAX_OUTPUT = 1024 * 1024; // of stdout, and of stderr
const TOLD = 2000; // of each, in an error

// Keeps the first bytes and reads the rest away, so a command that never stops talking neither fills the memory nor hangs.
function kept(stream: NodeJS.ReadableStream) {
  const parts: Buffer[] = [];
  let [size, cut] = [0, false];
  stream.on("data", (b: Buffer) => {
    const part = b.subarray(0, MAX_OUTPUT - size);
    cut ||= part.length < b.length;
    size += part.length;
    if (part.length) parts.push(part);
  });
  return { text: () => Buffer.concat(parts).toString("utf8"), cut: () => cut };
}

function run(ssh: Client, command: string, input: Input, lost: (why: string) => Error): Promise<Output> {
  const seconds = input.timeoutSeconds ?? 60;
  let timer: ReturnType<typeof setTimeout>;
  return new Promise<Output>((resolve, reject) => {
    timer = setTimeout(() => reject(lost(`it did not end in ${seconds} s`)), seconds * 1000);
    ssh.on("error", (e) => reject(lost(e.message))).on("close", () => reject(lost("the connection was lost")));
    ssh.exec(command, (e, channel) => {
      // The server's own "no": this user may not run commands, or has too many sessions open.
      if (e) return reject(/unable to exec|open failure/i.test(e.message) ? fail("forbidden", "the SSH server does not let this user run commands") : lost(e.message));
      const [out, err] = [kept(channel), kept(channel.stderr)];
      let end: { exitCode: number | null; signal: string | null } | null = null;
      channel.on("exit", (code: number | null, signal?: string) => void (end = { exitCode: code ?? null, signal: signal ?? null }));
      channel.on("close", () => (end ? resolve({ ...end, stdout: out.text(), stderr: err.text(), truncated: out.cut() || err.cut() }) : reject(lost("the server did not say how it ended"))));
      channel.on("error", () => {}); // it stopped reading its stdin: how it ended says the rest
      channel.end(input.stdin ?? "");
    });
  }).finally(() => clearTimeout(timer));
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const commands = commandsOf(ctx);
  const command = commands.get(input.command);
  if (command === undefined) throw fail("invalid_input", `the ssh connection allows no command named "${input.command}"`);
  if (!input.repeatable && (ctx.stepStarts ?? 1) > 1) throw fail("ssh_maybe_ran", `"${input.command}" may have run in an earlier try of this step, so it was not started again`);
  const lost = (why: string) =>
    input.repeatable ? fail("upstream_unavailable", `"${input.command}" may not have ended: ${why}`) : fail("ssh_maybe_ran", `"${input.command}" was started, and may have run to its end or not: ${why}`);

  const done = await session(ctx, (ssh) => run(ssh, command, input, lost));
  if (done.exitCode === 0 || input.allowFailure) return done;
  const how = done.signal ? `was ended by the signal ${done.signal}` : `ended with code ${done.exitCode}`;
  throw fail("ssh_command_failed", `"${input.command}" ${how}`, { exitCode: done.exitCode, signal: done.signal, stdout: done.stdout.slice(-TOLD), stderr: done.stderr.slice(-TOLD) });
}
