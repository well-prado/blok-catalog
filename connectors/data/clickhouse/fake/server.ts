// The tests run against a real ClickHouse in Docker (kit/docker.ts); the outages it cannot be told to have come from a
// scripted HTTP server in the tests. Run alone: bun fake/server.ts (prints the connection to bind; Ctrl-C removes it)
import { startContainer } from "../../../../kit/docker";

export const PASSWORD = "fake-clickhouse-påss";
const IMAGE = Bun.env.CLICKHOUSE_IMAGE ?? "clickhouse/clickhouse-server:26.12-alpine";

export async function startClickhouse() {
  const box = await startContainer({
    image: IMAGE, port: 8123,
    env: { CLICKHOUSE_USER: "blok", CLICKHOUSE_PASSWORD: PASSWORD, CLICKHOUSE_DB: "app", CLICKHOUSE_DEFAULT_ACCESS_MANAGEMENT: "1" },
    ready: async (port) => {
      if (!(await fetch(`http://127.0.0.1:${port}/ping`)).ok) throw new Error("not ready");
    },
  });
  const sql = (text: string) => box.exec("clickhouse-client", "--user", "blok", "--password", PASSWORD, "--database", "app", "--multiquery", "--query", text);
  return { ...box, sql, conn: { url: `http://127.0.0.1:${box.port}`, user: "blok", password: PASSWORD, database: "app" } };
}

if (import.meta.main) {
  const server = await startClickhouse();
  console.log(`${IMAGE} as ${server.name}:`, server.conn);
  process.on("SIGINT", () => (server.stop(), process.exit(0)));
}
