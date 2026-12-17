// MongoDB speaks its own wire protocol, not HTTP, so kit/fake-http.ts cannot stand in for it: the tests run against a
// real mongo:7 in Docker instead. startMongo() starts one container with a unique name, auth on, on a random port of
// 127.0.0.1, and stop() removes that container only (never a prune, never another container).
// Run alone: bun fake/server.ts   (prints the uri and database to bind as the mongodb connection; Ctrl-C removes it)
import { MongoClient } from "mongodb";

export const USER = "blok";
export const PASSWORD = "fake-mongo-pass";
export const DATABASE = "blokcat";
const READY_MS = 60_000;

function docker(...args: string[]) {
  const r = Bun.spawnSync(["docker", ...args], { stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(`docker ${args[0]} failed: ${r.stderr.toString().trim()}`);
  return r.stdout.toString().trim();
}

export async function startMongo() {
  const name = `blokcat-mongo-${crypto.randomUUID().slice(0, 8)}`;
  docker("run", "-d", "--rm", "--name", name, "-p", "127.0.0.1::27017",
    "-e", `MONGO_INITDB_ROOT_USERNAME=${USER}`, "-e", `MONGO_INITDB_ROOT_PASSWORD=${PASSWORD}`, "mongo:7");
  const stop = () => void Bun.spawnSync(["docker", "rm", "-f", name], { stdout: "ignore", stderr: "ignore" });
  const port = docker("port", name, "27017/tcp").split("\n")[0]!.split(":").pop();
  const uri = `mongodb://${USER}:${PASSWORD}@127.0.0.1:${port}/?authSource=admin`;
  // The image starts once without auth to create the user, then restarts with it: wait for a ping as that user.
  const until = Date.now() + READY_MS;
  for (;;) {
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 1_000 });
    try {
      await client.db("admin").command({ ping: 1 });
      return { name, port: Number(port), uri, database: DATABASE, client, stop: async () => (await client.close(), stop()) };
    } catch (e) {
      await client.close();
      if (Date.now() > until) {
        stop();
        throw new Error(`${name} did not answer in ${READY_MS} ms: ${(e as Error).message}`);
      }
      await Bun.sleep(250);
    }
  }
}

if (import.meta.main) {
  const mongo = await startMongo();
  console.log(`mongo:7 as ${mongo.name}: uri ${mongo.uri}  database ${mongo.database}`);
  process.on("SIGINT", async () => (await mongo.stop(), process.exit(0)));
}
