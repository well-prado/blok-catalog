// The ssh nodes against OpenSSH in Docker (fake/server.ts): one test per behaviour the contracts promise.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { PASSWORD, startSsh } from "../fake/server";
import contract from "../nodes/v1/ssh/run-command/run-command.contract.json";
import checkConnection from "../nodes/v1/ssh/check-connection/check-connection";
import runCommand from "../nodes/v1/ssh/run-command/run-command";

const COMMANDS = {
  hello: "echo olá; echo oops >&2", three: "echo why >&2; exit 3", count: "cat | wc -c", flood: "head -c 3000000 /dev/zero | tr '\\0' x", slow: "echo x >> /tmp/slow; sleep 30",
  once: "echo x >> /tmp/once", killed: "kill -9 $$", ignores: "exit 0",
};
let server: Awaited<ReturnType<typeof startSsh>>;
beforeAll(async () => void (server = await startSsh()), 60_000);
afterAll(() => server?.stop());

const ctx = (over: object = {}, conn: object = {}) => ({ stepKey: "run_1:cmd", stepStarts: 1, connections: { ssh: { ...server.conn, commands: JSON.stringify(COMMANDS), ...conn } }, ...over });
async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(e.message).not.toContain(PASSWORD);
  return e as Error & { code: string; details?: any };
}
const lines = (file: string) => Number(server.exec("sh", "-c", `cat ${file} 2>/dev/null | wc -l`));

describe("ssh/run-command@1", () => {
  test("answers what the command wrote and how it ended", async () => {
    expect(await runCommand({ command: "hello" }, ctx())).toEqual({ exitCode: 0, signal: null, stdout: "olá\n", stderr: "oops\n", truncated: false });
    expect(await runCommand({ command: "hello" }, ctx({}, { commands: COMMANDS }))).toMatchObject({ exitCode: 0 }); // an object works as well as its text
  });

  test("a command that fails is an error with its output, or an answer when that is allowed", async () => {
    expect(await failure(runCommand({ command: "three" }, ctx()))).toMatchObject({ code: "ssh_command_failed", details: { exitCode: 3, stderr: "why\n" } });
    expect(await runCommand({ command: "three", allowFailure: true }, ctx())).toMatchObject({ exitCode: 3, stderr: "why\n" });
    expect(await failure(runCommand({ command: "killed" }, ctx()))).toMatchObject({ code: "ssh_command_failed", details: { exitCode: null, signal: "SIGKILL" } });
  });

  test("text from outside is data on stdin, never a command", async () => {
    const evil = "$(touch /tmp/owned); `touch /tmp/owned`; touch /tmp/owned\n";
    expect((await runCommand({ command: "count", stdin: evil }, ctx())).stdout.trim()).toBe(String(evil.length));
    for (const command of ["hello; touch /tmp/owned", "touch /tmp/owned", "", "constructor", "__proto__", "HELLO", "echo olá; echo oops >&2"])
      expect((await failure(runCommand({ command }, ctx()))).code).toBe("invalid_input");
    expect(() => server.exec("ls", "/tmp/owned")).toThrow();
  });

  test("a megabyte goes in to a command that does not read it, and only the first comes out of one that floods", async () => {
    expect(await runCommand({ command: "ignores", stdin: "x".repeat(1024 * 1024) }, ctx())).toMatchObject({ exitCode: 0 });
    const { stdout, truncated } = await runCommand({ command: "flood" }, ctx());
    expect([stdout.length, truncated]).toEqual([1024 * 1024, true]);
  });

  test("it starts once: a lost end is ssh_maybe_ran, and the next try starts nothing", async () => {
    expect((await failure(runCommand({ command: "slow", timeoutSeconds: 1 }, ctx()))).code).toBe("ssh_maybe_ran");
    expect((await failure(runCommand({ command: "slow", timeoutSeconds: 1 }, ctx({ stepStarts: 2 })))).code).toBe("ssh_maybe_ran");
    expect(lines("/tmp/slow")).toBe(1);
    expect((await failure(runCommand({ command: "slow", timeoutSeconds: 1, repeatable: true }, ctx({ stepStarts: 2 })))).code).toBe("upstream_unavailable");
    expect(lines("/tmp/slow")).toBe(2);
  });

  test("the connection dies while it runs", async () => {
    const going = failure(runCommand({ command: "slow" }, ctx()));
    await Bun.sleep(700);
    server.exec("sh", "-c", "pkill -f 'sshd.*blok'");
    expect((await going).code).toBe("ssh_maybe_ran");
  });

  test("no server, a wrong password: nothing ran", async () => {
    expect((await failure(runCommand({ command: "once" }, ctx({}, { port: 9 })))).code).toBe("ssh_not_sent");
    expect((await failure(runCommand({ command: "once" }, ctx({}, { password: "wrong-one" })))).code).toBe("unauthorized");
    expect(lines("/tmp/once")).toBe(0);
  });

  test("another server's key: refused before the password is sent, naming the key it saw", async () => {
    const e: any = await runCommand({ command: "once" }, ctx({}, { hostFingerprint: "SHA256:other" })).catch((e) => e);
    expect(e.code).toBeUndefined();
    expect(e.message).toContain(server.conn.hostFingerprint);
    expect((await runCommand({ command: "once" }, ctx({}, { hostFingerprint: "" })).catch((e) => e)).message).toContain("ssh-keyscan");
  });

  test("signs in with a private key", async () => {
    server.exec("sh", "-c", "ssh-keygen -q -t ed25519 -N '' -f /tmp/k; mkdir -p /home/blok/.ssh; cp /tmp/k.pub /home/blok/.ssh/authorized_keys; chown -R blok /home/blok/.ssh; chmod 700 /home/blok/.ssh; chmod 600 /home/blok/.ssh/authorized_keys");
    expect(await runCommand({ command: "hello" }, ctx({}, { password: undefined, privateKey: server.exec("cat", "/tmp/k").replaceAll("\n", "\\n") }))).toMatchObject({ exitCode: 0 });
  });

  test("a list that is not one is refused", async () => {
    for (const commands of ["restart", "[]", '{"a": 1}', '{"a": " "}', undefined]) expect((await runCommand({ command: "a" }, ctx({}, { commands })).catch((e) => e)).message).toContain("JSON object");
  });
});

test("ssh/check-connection@1 signs in and names the commands, running none", async () => {
  expect(await checkConnection({}, ctx())).toEqual({ commands: Object.keys(COMMANDS).sort() });
  expect((await failure(checkConnection({}, ctx({}, { password: "wrong-one" })))).code).toBe("unauthorized");
  expect(lines("/tmp/once")).toBe(0);
});
