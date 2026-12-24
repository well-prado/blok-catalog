// Every node's own cases: a connector's (connectors/<category>/<name>/nodes/v<major>/<name>/<node>/<node>.test.json,
// STANDARD.md) and every single node's (nodes/<family>/<name>/nodes/v<major>/<family>/<name>/<name>.test.json, the file
// `blokctl test` runs in an app) run here too, so the gate is red when a published node breaks its promise. A case
// here gets the input and its connections and checks the output (a subset) or the error code; one that needs the
// database (setup or expect.sql) is left to `blokctl test`, which runs it on a fresh SQLite.
import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { findConnectors, findNodes, readJson } from "./index";

const ROOT = join(import.meta.dir, "..");
// The case's connections stand in for the app's, as in `blokctl test` (a case's own replace the file's).
const ctx = (name: string, file: any, c: any) => ({
  runId: "run_1",
  stepKey: `run_1:${name}`,
  attempt: 1,
  stepStarts: 1,
  ...(c.now ?? file.now ? { now: Date.parse(c.now ?? file.now) } : {}),
  connections: { ...(file.connections ?? {}), ...(c.connections ?? {}) },
});
const needsHost = (file: any, c: any) => Boolean(file.setup?.length || c.setup?.length || c.expect?.sql?.length);

function runCases(casesPath: string, handler: string, label: string) {
  const cases = readJson(casesPath);
  describe(cases.node ?? label, () => {
    for (const c of cases.cases ?? [])
      (needsHost(cases, c) ? test.skip : test)(c.name, async () => {
        const execute = (await import(handler)).default;
        const run = Promise.resolve().then(() => execute(c.input ?? {}, ctx(c.name, cases, c)));
        if (c.expect?.error) {
          const e: any = await run.then(() => null, (e: unknown) => e);
          expect(e?.code).toBe(c.expect.error);
        } else expect(await run).toMatchObject(c.expect?.output ?? {});
      });
  });
}

const handlerOf = (folder: string, name: string) => ["ts", "mjs", "js"].map((ext) => join(folder, `${name}.${ext}`)).find(existsSync);

for (const c of findConnectors(ROOT))
  for (const { file } of c.contracts) {
    const casesPath = join(ROOT, file.replace(/\.contract\.json$/, ".test.json"));
    const name = file.split("/").pop()!.replace(/\.contract\.json$/, "");
    const handler = handlerOf(join(ROOT, dirname(file)), name);
    if (existsSync(casesPath) && handler) runCases(casesPath, handler, file);
  }

for (const pack of findNodes(ROOT))
  for (const { file } of pack.contracts) {
    const folder = join(ROOT, dirname(file));
    const casesPath = join(folder, `${pack.name}.test.json`);
    const handler = handlerOf(folder, pack.name);
    if (existsSync(casesPath) && handler) runCases(casesPath, handler, pack.manifest?.id ?? pack.dir);
  }
