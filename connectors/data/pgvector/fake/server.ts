// Postgres speaks its own protocol: the tests run against a real pgvector/pgvector:pg17 in Docker (kit/docker.ts).
// Run alone: bun fake/server.ts (prints the connection to bind; Ctrl-C removes it)
import { SQL } from "bun";
import { startContainer } from "../../../../kit/docker";

export const PASSWORD = "fake-pg-pass";
const urlOf = (port: number) => `postgres://postgres:${PASSWORD}@127.0.0.1:${port}/app`;

// The table of the README, for vectors of `size`.
export const tableSql = (name: string, size: number) => `
  CREATE TABLE ${name} (id text PRIMARY KEY, embedding vector(${size}) NOT NULL, metadata jsonb NOT NULL DEFAULT '{}');
  CREATE INDEX ON ${name} USING hnsw (embedding vector_cosine_ops);
  CREATE INDEX ON ${name} USING gin (metadata jsonb_path_ops);`;

export async function startPgvector() {
  const box = await startContainer({
    image: "pgvector/pgvector:pg17", port: 5432, env: { POSTGRES_PASSWORD: PASSWORD, POSTGRES_DB: "app" },
    ready: async (port) => {
      const sql = new SQL(urlOf(port), { max: 1, connectionTimeout: 1 });
      try {
        await sql`SELECT 1`;
      } finally {
        await sql.close();
      }
    },
  });
  const admin = new SQL(urlOf(box.port));
  await admin.unsafe("CREATE EXTENSION vector");
  return { ...box, admin, conn: { url: urlOf(box.port) }, stop: () => (void admin.close().catch(() => {}), box.stop()) };
}

if (import.meta.main) {
  const server = await startPgvector();
  console.log(`pgvector as ${server.name}:`, server.conn);
  process.on("SIGINT", () => (server.stop(), process.exit(0)));
}
