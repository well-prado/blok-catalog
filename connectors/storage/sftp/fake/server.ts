// SFTP is not HTTP: the tests run against OpenSSH in Docker (atmoz/sftp, kit/docker.ts). It makes new host keys on each
// start; `hostFingerprint` is read from it. Run alone: bun fake/server.ts (prints the connection to bind; Ctrl-C removes it)
import { createHash } from "node:crypto";
import Client from "ssh2-sftp-client";
import { startContainer } from "../../../../kit/docker";

export const PASSWORD = "fake-sftp-pass";

export async function startSftp() {
  let hostFingerprint = "";
  const box = await startContainer({
    image: "atmoz/sftp:alpine", port: 22, command: [`blok:${PASSWORD}:1001::upload`],
    ready: async (port) => {
      const quiet = { error: () => {}, end: () => {}, close: () => {} } as any;
      const c = new Client("fake", quiet);
      const hostVerifier = (key: Buffer) => Boolean((hostFingerprint = `SHA256:${createHash("sha256").update(key).digest("base64").replace(/=+$/, "")}`));
      await c.connect({ host: "127.0.0.1", port, username: "blok", password: PASSWORD, readyTimeout: 2000, hostVerifier });
      await c.end();
    },
  });
  return { ...box, conn: { host: "127.0.0.1", port: box.port, user: "blok", password: PASSWORD, hostFingerprint, root: "/upload" } };
}

if (import.meta.main) {
  const server = await startSftp();
  console.log(`OpenSSH as ${server.name}:`, server.conn);
  process.on("SIGINT", () => (server.stop(), process.exit(0)));
}
