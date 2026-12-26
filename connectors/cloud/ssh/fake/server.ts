// SSH is not HTTP: the tests run against OpenSSH in Docker (kit/docker.ts), on the image the sftp connector uses, with a
// user that may run commands. It makes new host keys on each start; `hostFingerprint` is read from it. Run alone:
// bun fake/server.ts (prints the connection to bind; Ctrl-C removes it)
import { createHash } from "node:crypto";
import { Client } from "ssh2";
import { startContainer } from "../../../../kit/docker";

export const PASSWORD = "fake-ssh-pass";
const START = `adduser -D -s /bin/sh blok && echo "blok:${PASSWORD}" | chpasswd && ssh-keygen -A && exec /usr/sbin/sshd -D -e -o ListenAddress=0.0.0.0 -f /dev/null -o PasswordAuthentication=yes`;

export async function startSsh() {
  let hostFingerprint = "";
  const box = await startContainer({
    image: "atmoz/sftp:alpine", port: 22, args: ["--entrypoint", "/bin/sh"], command: ["-c", START],
    ready: (port) =>
      new Promise<void>((resolve, reject) => {
        const c = new Client();
        const hostVerifier = (key: Buffer) => Boolean((hostFingerprint = `SHA256:${createHash("sha256").update(key).digest("base64").replace(/=+$/, "")}`));
        c.on("ready", () => (c.end(), resolve())).on("error", reject).on("close", () => reject(new Error("closed")));
        c.connect({ host: "127.0.0.1", port, username: "blok", password: PASSWORD, readyTimeout: 2000, hostVerifier });
      }),
  });
  return { ...box, conn: { host: "127.0.0.1", port: box.port, user: "blok", password: PASSWORD, hostFingerprint, commands: JSON.stringify({ hello: "echo hello" }) } };
}

if (import.meta.main) {
  const server = await startSsh();
  console.log(`OpenSSH as ${server.name}:`, server.conn);
  process.on("SIGINT", () => (server.stop(), process.exit(0)));
}
