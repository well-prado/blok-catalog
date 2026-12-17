// Redis speaks RESP, not HTTP, so kit/fake-http.ts cannot stand in for it: the tests run against a real redis:7 in
// Docker instead. startRedis() starts one container with a unique name, a password, on a random port of 127.0.0.1,
// and stop() removes that container only (never a prune, never another container).
// Run alone: bun fake/server.ts   (prints the url to bind as the redis connection; Ctrl-C removes it)
import { RedisClient } from "bun";

export const PASSWORD = "fake-redis-pass";
const READY_MS = 30_000;

function docker(...args: string[]) {
  const r = Bun.spawnSync(["docker", ...args], { stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(`docker ${args[0]} failed: ${r.stderr.toString().trim()}`);
  return r.stdout.toString().trim();
}

export async function startRedis() {
  const name = `blokcat-redis-${crypto.randomUUID().slice(0, 8)}`;
  docker("run", "-d", "--rm", "--name", name, "-p", "127.0.0.1::6379", "redis:7", "redis-server", "--requirepass", PASSWORD);
  const stop = () => void Bun.spawnSync(["docker", "rm", "-f", name], { stdout: "ignore", stderr: "ignore" });
  const port = docker("port", name, "6379/tcp").split("\n")[0]!.split(":").pop();
  const url = `redis://:${PASSWORD}@127.0.0.1:${port}`;
  const until = Date.now() + READY_MS;
  for (;;) {
    const client = new RedisClient(url, { autoReconnect: false, connectionTimeout: 1_000 });
    try {
      await client.send("PING", []);
      return { name, port: Number(port), url, client, stop: () => (client.close(), stop()) };
    } catch (e) {
      client.close();
      if (Date.now() > until) {
        stop();
        throw new Error(`${name} did not answer in ${READY_MS} ms: ${(e as Error).message}`);
      }
      await Bun.sleep(200);
    }
  }
}

if (import.meta.main) {
  const redis = await startRedis();
  console.log(`redis:7 as ${redis.name}: url ${redis.url}`);
  process.on("SIGINT", () => (redis.stop(), process.exit(0)));
}
