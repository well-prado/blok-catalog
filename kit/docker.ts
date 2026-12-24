// The shared helper for a service that speaks its own protocol, not HTTP: its tests run against the real server in
// Docker. startContainer() starts one container with a unique name on a free port of 127.0.0.1 and waits until `ready`
// stops throwing; stop() removes that container only (never a prune, never another container).

export type Container = { name: string; port: number; exec: (...cmd: string[]) => string; stop: () => void; pause: () => void; unpause: () => void };
type Options = {
  image: string;
  port: number; // the port the server listens on, inside
  env?: Record<string, string>;
  args?: string[]; // docker run options
  command?: string[]; // after the image
  ready: (port: number) => Promise<unknown>;
  readyMs?: number;
};

export function docker(...args: string[]): string {
  const r = Bun.spawnSync(["docker", ...args], { stderr: "pipe" });
  if (r.exitCode !== 0) throw new Error(`docker ${args[0]} failed: ${r.stderr.toString().trim()}`);
  return r.stdout.toString().trim();
}

// A port nobody listens on now, for a server that must be told its outside port before it starts (Kafka).
export function freePort(): number {
  const s = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { data() {} } });
  s.stop(true);
  return s.port;
}

export async function startContainer(o: Options & { hostPort?: number }): Promise<Container> {
  const name = `blokcat-${o.image.split("/").pop()!.split(":")[0]}-${crypto.randomUUID().slice(0, 8)}`;
  const env = Object.entries(o.env ?? {}).flatMap(([k, v]) => ["-e", `${k}=${v}`]);
  docker("run", "-d", "--rm", "--name", name, "-p", `127.0.0.1:${o.hostPort ?? ""}:${o.port}`, ...env, ...(o.args ?? []), o.image, ...(o.command ?? []));
  const stop = () => void Bun.spawnSync(["docker", "rm", "-f", name], { stdout: "ignore", stderr: "ignore" });
  const until = Date.now() + (o.readyMs ?? 60_000);
  try {
    const port = Number(docker("port", name, `${o.port}/tcp`).split("\n")[0]!.split(":").pop());
    for (;;) {
      try {
        await o.ready(port);
        return {
          name, port, stop, exec: (...cmd) => docker("exec", name, ...cmd),
          pause: () => void docker("pause", name), unpause: () => void docker("unpause", name),
        };
      } catch (e) {
        if (Date.now() > until) throw new Error(`${name} did not answer in time: ${(e as Error).message}`);
        await Bun.sleep(300);
      }
    }
  } catch (e) {
    stop();
    throw e;
  }
}
