// NATS is not HTTP: the tests run against a real nats-server 2 in Docker (kit/docker.ts) with JetStream on. The user blok may
// not use secret.>. Run alone: bun fake/server.ts (prints the connection to bind; Ctrl-C removes it)
import { connect } from "@nats-io/transport-node";
import { startContainer } from "../../../../kit/docker";

export const PASSWORD = "fake-nats-pass";

const CONFIG = `
max_payload: 1MB
jetstream { store_dir: /tmp/js }
authorization { users: [ { user: blok, password: "${PASSWORD}", permissions: { publish: { deny: "secret.>" } } } ] }
`;

export async function startNats() {
  const open = (port: number) => connect({ servers: `127.0.0.1:${port}`, user: "blok", pass: PASSWORD, reconnect: false, timeout: 2000 });
  const box = await startContainer({
    image: "nats:2-alpine", port: 4222, env: { CONFIG }, args: ["--entrypoint", "sh"],
    command: ["-c", 'printf "%s" "$CONFIG" > /tmp/nats.conf && exec nats-server -c /tmp/nats.conf'],
    ready: async (port) => (await open(port)).close(),
  });
  return { ...box, open: () => open(box.port), conn: { url: `nats://127.0.0.1:${box.port}`, user: "blok", password: PASSWORD } };
}

if (import.meta.main) {
  const server = await startNats();
  console.log(`nats 2 as ${server.name}:`, server.conn);
  process.on("SIGINT", () => (server.stop(), process.exit(0)));
}
