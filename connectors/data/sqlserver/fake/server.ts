// SQL Server speaks its own protocol: the tests run against the real mssql/server:2022 in Docker (kit/docker.ts; x86,
// about 2 GB of memory). Run alone: bun fake/server.ts (prints the connection to bind; Ctrl-C removes it)
import sql from "mssql";
import { startContainer } from "../../../../kit/docker";

export const PASSWORD = "Fake-Mssql-1";

export async function startSqlserver() {
  const config = (port: number): sql.config => ({
    server: "127.0.0.1", port, user: "sa", password: PASSWORD, connectionTimeout: 2000, options: { trustServerCertificate: true },
  });
  let admin!: sql.ConnectionPool;
  const box = await startContainer({
    image: "mcr.microsoft.com/mssql/server:2022-latest", port: 1433, env: { ACCEPT_EULA: "Y", MSSQL_SA_PASSWORD: PASSWORD }, readyMs: 90_000,
    ready: async (port) => (admin = await new sql.ConnectionPool(config(port)).connect()),
  });
  return {
    ...box, run: (text: string) => admin.request().query(text),
    conn: { host: "127.0.0.1", port: box.port, user: "sa", password: PASSWORD, database: "master", tls: "no-verify" },
    stop: async () => (await admin.close().catch(() => {}), box.stop()),
  };
}

if (import.meta.main) {
  const server = await startSqlserver();
  console.log(`SQL Server 2022 as ${server.name}:`, server.conn);
  process.on("SIGINT", async () => (await server.stop(), process.exit(0)));
}
