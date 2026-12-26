// Shared by the ssh nodes (ejected with them): the commands the connection allows, and one signed-in session per call,
// with the server checked by its key's fingerprint before the password is sent.
import { createHash } from "node:crypto";
import { Client } from "ssh2";

export type { Client };

export type Conn = {
  host?: string;
  port?: number | string;
  user?: string;
  password?: string;
  privateKey?: string;
  passphrase?: string;
  hostFingerprint?: string;
  commands?: string | Record<string, string>;
};
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { ssh?: Conn } };

const CONNECT_TIMEOUT_MS = 10_000;

export const fail = (code: string, message: string, details?: object) => Object.assign(new Error(message), { code, ...(details && { details }) });

const bare = (print: string) => print.trim().replace(/^SHA256:/i, "").replace(/=+$/, "");

// The only commands this connection runs, by name. Each is a whole fixed text: no caller adds to one.
export function commandsOf(ctx: Ctx): Map<string, string> {
  const said = ctx.connections?.ssh?.commands;
  let list: unknown = said;
  try {
    if (typeof said === "string") list = JSON.parse(said);
  } catch {
    list = null;
  }
  if (!list || typeof list !== "object" || Array.isArray(list) || !Object.values(list).every((c) => typeof c === "string" && c.trim()))
    throw new Error('the ssh connection\'s commands must be a JSON object of name and command: {"restart": "systemctl restart shop"}');
  return new Map(Object.entries(list as Record<string, string>));
}

export async function session<T>(ctx: Ctx, work: (ssh: Client) => Promise<T>): Promise<T> {
  const conn = ctx.connections?.ssh;
  if (!conn?.host || !conn.user || !(conn.password || conn.privateKey)) throw new Error("the ssh connection needs the fields host, user and password (or privateKey)");
  if (!conn.hostFingerprint) throw new Error("the ssh connection has no hostFingerprint: read it with ssh-keyscan <host> | ssh-keygen -lf -");
  const wanted = bare(conn.hostFingerprint);
  let offered = "";
  const ssh = new Client();
  try {
    await new Promise<void>((resolve, reject) => {
      ssh.on("ready", resolve).on("error", reject).on("close", () => reject(new Error("connection closed")));
      ssh.connect({
        host: conn.host,
        port: Number(conn.port || 22),
        username: conn.user,
        password: conn.password,
        // A PEM bound from a shell often holds the two characters \n in place of a line break.
        privateKey: conn.privateKey?.replaceAll("\\n", "\n"),
        passphrase: conn.passphrase,
        readyTimeout: CONNECT_TIMEOUT_MS,
        keepaliveInterval: 10_000,
        hostVerifier: (key: Buffer) => {
          offered = createHash("sha256").update(key).digest("base64").replace(/=+$/, "");
          return offered === wanted;
        },
      });
    }).catch((e: any) => {
      if (offered && offered !== wanted) throw new Error(`the server's key is SHA256:${offered}, not the ssh connection's hostFingerprint: nothing was sent`);
      const said = String(e?.message ?? "");
      if (/authentication methods failed/i.test(said)) throw fail("unauthorized", "the SSH server refused the login");
      if (/parse privateKey|passphrase/i.test(said)) throw new Error("the ssh connection's privateKey cannot be read, or its passphrase is wrong");
      throw fail("ssh_not_sent", `the SSH server did not answer, and nothing ran (${typeof e?.code === "string" ? e.code : said})`);
    });
    return await work(ssh);
  } finally {
    ssh.on("error", () => {}); // a session that dies after its work is over
    ssh.end();
  }
}
