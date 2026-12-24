// IMAP is not HTTP: the tests run against GreenMail, a real IMAP server for tests, in Docker (kit/docker.ts).
// Run alone: bun fake/server.ts (prints the connection to bind; Ctrl-C removes it)
import { ImapFlow } from "imapflow";
import { startContainer } from "../../../../kit/docker";

export const PASSWORD = "fake-imap-pass";

export async function startImap() {
  const open = async (port: number) => {
    const c = new ImapFlow({ host: "127.0.0.1", port, secure: false, doSTARTTLS: false, auth: { user: "ana", pass: PASSWORD }, logger: false });
    c.on("error", () => {});
    await c.connect();
    return c;
  };
  const box = await startContainer({
    image: "greenmail/standalone:2.1.5", port: 3143,
    env: { GREENMAIL_OPTS: `-Dgreenmail.setup.test.all -Dgreenmail.hostname=0.0.0.0 -Dgreenmail.users=ana:${PASSWORD}@blok.test` },
    ready: async (port) => (await open(port)).logout(),
  });
  return { ...box, open: () => open(box.port), conn: { host: "127.0.0.1", port: box.port, user: "ana", password: PASSWORD, security: "none" } };
}

if (import.meta.main) {
  const server = await startImap();
  console.log(`GreenMail as ${server.name}:`, server.conn);
  process.on("SIGINT", () => (server.stop(), process.exit(0)));
}
