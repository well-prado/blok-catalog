// bun live/live.ts [service...]: runs connectors against the real services they talk to, not the fakes. Each service
// starts in Docker (live/services.ts), a new BLOK app ejects the connector, and every call goes through `blokctl run`,
// so the host checks the contract too. It needs Docker and blokctl (BLOKCTL=<path>, else the one on PATH).
// Not part of the gate: it downloads several GB of images and GitLab alone takes minutes to start.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SERVICES } from "./services";

const ROOT = join(import.meta.dir, "..");
const BLOKCTL = Bun.env.BLOKCTL ?? Bun.which("blokctl");
if (!BLOKCTL) throw new Error("live tests need blokctl (set BLOKCTL=<path>)");

async function sh(cmd: string[], cwd = ROOT, stdin = ""): Promise<string> {
  const p = Bun.spawn(cmd, { cwd, stdin: new Blob([stdin]), stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  if (code !== 0) throw new Error(`${cmd.slice(0, 3).join(" ")} failed: ${(out + err).trim().slice(-800)}`);
  return out;
}

export type Fields = Record<string, string>;
export type Kit = {
  // Starts a container on this run's network under the name `name`, and removes it at the end.
  start: (name: string, image: string, opts?: { ports?: string[]; env?: Fields; args?: string[]; flags?: string[] }) => Promise<void>;
  exec: (name: string, cmd: string[], stdin?: string) => Promise<string>;
  // Polls until `check` answers without throwing.
  until: <T>(check: () => Promise<T>, seconds?: number) => Promise<T>;
  // A JSON request that sets the service up; it throws on a refusal.
  json: (method: string, url: string, headers: Fields, body?: unknown) => Promise<any>;
  // The network's gateway: this machine, as a container sees it.
  gateway: () => Promise<string>;
};
// Runs a node on the service's connection (or `on` another one) and expects an answer, or the error code `fails`.
export type Call = (label: string, id: string, input: unknown, expect?: { fails?: string; on?: string }) => Promise<any>;
export type Service = {
  connector: string;
  handle?: string; // the connection's name in the contracts, when it is not the connector's
  needs?: string[]; // a hosted service: the variables with its test account's keys; it starts no container
  up: (kit: Kit) => Promise<{ connection: Fields; bad?: Fields }>; // bad: the same service, a wrong credential
  cases: (call: Call, kit: Kit) => Promise<void>;
};

const NET = `blok-live-${process.pid}`;
let containers: string[] = [];
const clean = () => {
  if (containers.length) Bun.spawnSync(["docker", "rm", "-f", "-v", ...containers]);
  if (Bun.which("docker")) Bun.spawnSync(["docker", "network", "rm", NET]);
  containers = [];
};
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => (clean(), process.exit(1)));

async function run(name: string, service: Service): Promise<boolean> {
  const base = mkdtempSync(join(tmpdir(), "blok-live-"));
  const app = join(base, "app");
  let red = 0;
  const real = (n: string) => `${NET}-${n}`;
  const kit: Kit = {
    async start(n, image, { ports = [], env = {}, args = [], flags = [] } = {}) {
      containers.push(real(n));
      await sh(["docker", "run", "-d", "--name", real(n), "--network", NET, "--network-alias", n, ...flags,
        ...ports.flatMap((p) => ["-p", `127.0.0.1:${p}`]), ...Object.entries(env).flatMap(([k, v]) => ["-e", `${k}=${v}`]), image, ...args]);
    },
    exec: (n, cmd, stdin = "") => sh(["docker", "exec", "-i", real(n), ...cmd], ROOT, stdin),
    async until(check, seconds = 120) {
      for (const end = Date.now() + seconds * 1000; ; await Bun.sleep(1000)) {
        try {
          return await check();
        } catch (e) {
          if (Date.now() > end) throw e;
        }
      }
    },
    async json(method, url, headers, body) {
      const res = await fetch(url, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await res.text();
      if (!res.ok) throw new Error(`${method} ${url}: HTTP ${res.status} ${text.slice(0, 300)}`);
      return text ? JSON.parse(text) : null;
    },
    gateway: async () => (await sh(["docker", "network", "inspect", NET, "-f", "{{(index .IPAM.Config 0).Gateway}}"])).trim(),
  };

  const call: Call = async (label, id, input, { fails, on } = {}) => {
    const [family, node] = id.split("@")[0]!.split("/") as [string, string];
    const contract = JSON.parse(readFileSync(join(app, "nodes/v1", family, node, `${node}.contract.json`), "utf8"));
    const dir = join(app, "workflows/v1/live");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "live.json"), JSON.stringify({
      $schema: "../../../.blok/project-workflow.schema.json", name: "live", version: "1.0.0", description: "One live call.",
      trigger: { http: { method: "POST", path: "/live", errors: Object.fromEntries((contract.errors as string[]).map((e) => [e, 422])) } },
      steps: [{ name: "call", node: id, inputs: input, connect: { [service.handle ?? service.connector]: on ?? service.connector } }],
    }));
    // Not spawnSync: a webhook the call sets off is answered by this process while the call waits.
    const p = Bun.spawn([BLOKCTL!, "run", "workflows/live@1"], { cwd: app, stdout: "pipe", stderr: "pipe" });
    const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
    const said = `${out}${err}`.trim();
    const failed = code === 0 ? undefined : (/error \[(\w+)\]/.exec(said)?.[1] ?? "unknown");
    const ok = failed === fails;
    if (!ok) red++;
    console.log(`  ${ok ? "✓" : "✗"} ${id} ${label}${ok ? "" : `: wanted ${fails ?? "an answer"}, got ${said.slice(0, 600)}`}`);
    return failed ? null : JSON.parse(out.slice(out.indexOf("{")));
  };

  console.log(name);
  try {
    if (!service.needs) await sh(["docker", "network", "create", NET]);
    const { connection, bad } = await service.up(kit);
    await sh([BLOKCTL!, "init", "app"], base);
    await sh([BLOKCTL!, "add", "connector", service.connector, "--from", ROOT], app);
    for (const [alias, fields] of Object.entries({ [service.connector]: connection, ...(bad ? { bad } : {}) }))
      await sh([BLOKCTL!, "connection", "add", service.connector, "--name", alias, ...Object.entries(fields).flatMap(([k, v]) => ["--field", `${k}=${v}`])], app);
    await service.cases(call, kit);
  } catch (e: any) {
    red++;
    console.log(`  ✗ ${e.message}`);
  } finally {
    clean();
    rmSync(base, { recursive: true, force: true });
  }
  return red === 0;
}

const wanted = process.argv.slice(2);
for (const n of wanted) if (!SERVICES[n]) throw new Error(`no live service ${n}: ${Object.keys(SERVICES).join(", ")}`);
const failed: string[] = [];
for (const [name, service] of Object.entries(SERVICES)) {
  if (wanted.length ? !wanted.includes(name) : service.needs?.some((n) => !Bun.env[n])) continue;
  const missing = service.needs?.filter((n) => !Bun.env[n]) ?? [];
  if (missing.length) throw new Error(`${name} needs ${missing.join(", ")} (live/accounts.ts)`);
  if (!(await run(name, service))) failed.push(name);
}
console.log(failed.length ? `\nlive: red (${failed.join(", ")})` : "\nlive: green");
process.exit(failed.length ? 1 : 0);
