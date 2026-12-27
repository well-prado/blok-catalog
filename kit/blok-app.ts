// A real BLOK app for a recipe's test: `blokctl init`, `blokctl add recipe <name> --from <this catalog>`, the
// connections the test gives, `blokctl check`, then `blokctl dev` on a free port. It needs a blokctl that has
// `add recipe` (BLOKCTL=<path>, else the one on PATH); without one, `hasBlokctl` is false and the recipe's tests skip.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const BLOKCTL = Bun.env.BLOKCTL ?? Bun.which("blokctl");

export const hasBlokctl =
  !!BLOKCTL && Bun.spawnSync([BLOKCTL, "add", "recipe", "--help"], { stdout: "ignore", stderr: "ignore" }).exitCode === 0;
if (!hasBlokctl) console.warn("skipped: recipe tests need a blokctl with `add recipe` (set BLOKCTL=<path>)");

export type Connection = { provider: string; fields: Record<string, string> };
export type RecipeApp = {
  url: string;
  dir: string;
  log: () => string; // what blokctl dev printed so far
  stop: () => void;
  crash: () => Promise<void>; // kill -9 of blokctl and all it started, then starts it again on the same database
};

function blokctl(cwd: string, args: string[]): string {
  const run = Bun.spawnSync([BLOKCTL!, ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const out = `${run.stdout.toString()}${run.stderr.toString()}`;
  if (run.exitCode !== 0) throw new Error(`blokctl ${args.join(" ")} failed:\n${out}`);
  return out;
}

const freePort = () => {
  const probe = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() });
  const { port } = probe;
  probe.stop(true);
  return port;
};

export const recipeApp = (recipe: string, setup: Setup = {}) => catalogApp(["recipe", recipe], setup);

// workers: queued jobs, crons and durable retries run (blokctl dev --workers); edit: changes the ejected app first
type Setup = {
  connections?: Record<string, Connection>;
  env?: Record<string, string>;
  workers?: boolean;
  db?: string; // a Postgres URL, instead of the app's .blok/dev.sqlite
  also?: [string, string][]; // more of this catalog in the same app, added first
  edit?: (dir: string) => void;
};

// An app with one thing of this catalog in it: ["recipe", <name>] or ["connector", <name>].
export async function catalogApp(add: [string, string], setup: Setup = {}): Promise<RecipeApp> {
  const base = mkdtempSync(join(tmpdir(), `blok-${add.join("-")}-`));
  const dir = join(base, "app");
  blokctl(base, ["init", "app"]);
  for (const one of [...(setup.also ?? []), add]) blokctl(dir, ["add", ...one, "--from", ROOT]);
  for (const [name, c] of Object.entries(setup.connections ?? {}))
    blokctl(dir, ["connection", "add", c.provider, "--name", name, ...Object.entries(c.fields).flatMap(([k, v]) => ["--field", `${k}=${v}`])]);
  setup.edit?.(dir);
  blokctl(dir, ["check"]);

  const port = freePort();
  const args = ["dev", "--port", String(port), ...(setup.workers ? ["--workers"] : []), ...(setup.db ? ["--db", setup.db] : [])];
  let printed = "";
  const start = () => {
    const dev = Bun.spawn([BLOKCTL!, ...args], {
      cwd: dir,
      env: { ...Bun.env, BLOK_DEV_WATCH: "0", ...setup.env },
      stdout: "pipe",
      stderr: "pipe",
    });
    for (const stream of [dev.stdout, dev.stderr])
      (async () => {
        for await (const chunk of stream) printed += new TextDecoder().decode(chunk);
      })();
    return dev;
  };
  let dev = start();
  const url = `http://127.0.0.1:${port}`;
  const stop = () => {
    dev.kill();
    rmSync(base, { recursive: true, force: true });
  };
  const ready = async () => {
    for (let i = 0; i < 100; i++) {
      if (await fetch(`${url}/ready`).then((r) => r.ok, () => false)) return;
      await Bun.sleep(100);
    }
    stop();
    throw new Error(`blokctl dev did not get ready:\n${printed}`);
  };
  const crash = async () => {
    dev.kill("SIGKILL");
    await dev.exited;
    dev = start();
    await ready();
  };
  await ready();
  return { url, dir, log: () => printed, stop, crash };
}

// Polls until `check` returns something truthy (a queue worker, a cron), or fails after `ms`.
export async function eventually<T>(check: () => T | Promise<T>, ms = 10_000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const got = await check();
    if (got) return got;
    if (Date.now() > until) throw new Error("timed out waiting");
    await Bun.sleep(100);
  }
}
