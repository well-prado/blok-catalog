// RabbitMQ speaks AMQP, not HTTP: the tests run against a real rabbitmq:4 in Docker (kit/docker.ts).
// Run alone: bun fake/server.ts (prints the url to bind; Ctrl-C removes it)
import amqp from "amqplib";
import { startContainer } from "../../../../kit/docker";

export const PASSWORD = "fake-rabbit-pass";

export async function startRabbit() {
  const url = (port: number) => `amqp://blok:${PASSWORD}@127.0.0.1:${port}`;
  const box = await startContainer({
    image: "rabbitmq:4", port: 5672, env: { RABBITMQ_DEFAULT_USER: "blok", RABBITMQ_DEFAULT_PASS: PASSWORD },
    ready: async (port) => (await amqp.connect(url(port), { timeout: 2000 })).close(),
  });
  const admin = await amqp.connect(url(box.port));
  admin.on("error", () => {});
  return { ...box, admin, conn: { url: url(box.port) } };
}

if (import.meta.main) {
  const server = await startRabbit();
  console.log(`rabbitmq:4 as ${server.name}:`, server.conn);
  process.on("SIGINT", () => (server.stop(), process.exit(0)));
}
