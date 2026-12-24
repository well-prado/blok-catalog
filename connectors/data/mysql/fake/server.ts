// MySQL speaks its own protocol: the tests run against a real mysql:8.4 in Docker (kit/docker.ts), with the TLS
// certificate it makes for itself. Run alone: bun fake/server.ts (prints the connection to bind; Ctrl-C removes it)
import mysql from "mysql2/promise";
import { startContainer } from "../../../../kit/docker";

export const PASSWORD = "fake-mysql-pass";

export async function startMysql() {
  const login = { host: "127.0.0.1", user: "root", password: PASSWORD, database: "app", ssl: { rejectUnauthorized: false } };
  const box = await startContainer({
    image: "mysql:8.4", port: 3306, env: { MYSQL_ROOT_PASSWORD: PASSWORD, MYSQL_DATABASE: "app" },
    ready: async (port) => (await mysql.createConnection({ ...login, port, connectTimeout: 1000 })).end(),
  });
  const admin = await mysql.createConnection({ ...login, port: box.port, multipleStatements: true });
  return {
    ...box, admin, conn: { host: "127.0.0.1", port: box.port, user: "root", password: PASSWORD, database: "app", tls: "no-verify" },
    stop: () => (admin.destroy(), box.stop()),
  };
}

if (import.meta.main) {
  const server = await startMysql();
  console.log(`mysql:8.4 as ${server.name}:`, server.conn);
  process.on("SIGINT", () => (server.stop(), process.exit(0)));
}
