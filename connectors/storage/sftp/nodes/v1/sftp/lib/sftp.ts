// Shared by the sftp nodes (ejected with them): one signed-in session per call, the server checked by its key's
// fingerprint, keys kept under the connection's root, and refusals mapped to the catalog's common codes.
import { createHash } from "node:crypto";
import { posix } from "node:path";
import Client from "ssh2-sftp-client";

export type { Client };

export type Conn = {
  host?: string;
  port?: number | string;
  user?: string;
  password?: string;
  privateKey?: string;
  passphrase?: string;
  hostFingerprint?: string;
  root?: string;
};
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { sftp?: Conn } };

const CONNECT_TIMEOUT_MS = 10_000;
export const MAX_BYTES = 5 * 1024 * 1024;

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

const bare = (print: string) => print.trim().replace(/^SHA256:/i, "").replace(/=+$/, "");

// The key's path on the server. A key never climbs out of the root.
export function pathOf(ctx: Ctx, key: string): string {
  if (key.includes("\0") || key.split("/").includes("..")) throw fail("invalid_input", 'a key may not hold ".."');
  const root = ctx.connections?.sftp?.root;
  return root ? posix.join(root, key) : key;
}

export async function session<T>(ctx: Ctx, work: (sftp: Client) => Promise<T>): Promise<T> {
  const conn = ctx.connections?.sftp;
  if (!conn?.host || !conn.user || !(conn.password || conn.privateKey))
    throw new Error("the sftp connection needs the fields host, user and password (or privateKey)");
  if (!conn.hostFingerprint) throw new Error("the sftp connection has no hostFingerprint: read it with ssh-keyscan <host> | ssh-keygen -lf -");
  let offered = "";
  const sftp = new Client("blok", { error: () => {}, end: () => {}, close: () => {} } as any);
  try {
    await sftp.connect({
      host: conn.host,
      port: Number(conn.port || 22),
      username: conn.user,
      password: conn.password,
      // A PEM bound from a shell often holds the two characters \n in place of a line break.
      privateKey: conn.privateKey?.replaceAll("\\n", "\n"),
      passphrase: conn.passphrase,
      readyTimeout: CONNECT_TIMEOUT_MS,
      hostVerifier: (key: Buffer) => {
        offered = createHash("sha256").update(key).digest("base64").replace(/=+$/, "");
        return offered === bare(conn.hostFingerprint!);
      },
    });
    return await work(sftp);
  } catch (e: any) {
    if (offered && offered !== bare(conn.hostFingerprint))
      throw new Error(`the server's key is SHA256:${offered}, not the sftp connection's hostFingerprint: nothing was sent`);
    throw failure(e);
  } finally {
    await sftp.end().catch(() => {});
  }
}

const OURS = new Set(["invalid_input", "not_found", "conflict", "sftp_too_large"]);
const NO_SUCH_FILE = 2;
const PERMISSION_DENIED = 3;

function failure(e: any): Error {
  if (OURS.has(e?.code)) return e;
  const said = String(e?.message ?? "").replace(/^_?\w+: /, "");
  if (/authentication methods failed/i.test(said)) return fail("unauthorized", "the SFTP server refused the login");
  if (/parse privateKey|passphrase/i.test(said)) return new Error("the sftp connection's privateKey cannot be read, or its passphrase is wrong");
  if (e?.code === NO_SUCH_FILE || (e?.code === "ENOENT" && /no such file/i.test(said))) return fail("not_found", said);
  if (e?.code === PERMISSION_DENIED) return fail("forbidden", said);
  if (/no space|quota/i.test(said)) return fail("quota_exceeded", said);
  if (typeof e?.code === "number" && e.code !== 6 && e.code !== 7) return fail("provider_rejected", said); // 6, 7: the connection is gone
  if (e?.code !== undefined || /timed out|not connected|connection|closed|reset/i.test(said))
    return fail("upstream_unavailable", `the SFTP server did not answer (${typeof e?.code === "string" ? e.code : said})`);
  return e; // a bug: an unexpected 500
}
