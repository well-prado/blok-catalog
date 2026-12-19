// Every single node's own cases (nodes/<family>/<name>/nodes/v<major>/<family>/<name>/<name>.test.json, the file
// `blokctl test` runs in an app) run here too, so the gate is red when a published node breaks its promise. A case
// here gets the input and checks the output (a subset) or the error code; one that needs the database (setup or
// expect.sql) or a connection is left to `blokctl test`, which runs it on a fresh SQLite.
import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { findNodes, readJson } from "./index";

const ROOT = join(import.meta.dir, "..");
const ctx = (name: string) => ({ runId: "run_1", stepKey: `run_1:${name}`, attempt: 1, stepStarts: 1, connections: {} });
const needsHost = (file: any, c: any) =>
  Boolean(file.setup?.length || c.setup?.length || c.expect?.sql?.length || c.connections || Object.keys(file.connections ?? {}).length);

for (const pack of findNodes(ROOT))
  for (const { file } of pack.contracts) {
    const folder = join(ROOT, dirname(file));
    const casesPath = join(folder, `${pack.name}.test.json`);
    const handler = ["ts", "mjs", "js"].map((ext) => join(folder, `${pack.name}.${ext}`)).find(existsSync);
    if (!existsSync(casesPath) || !handler) continue;
    const cases = readJson(casesPath);
    describe(cases.node ?? pack.manifest?.id ?? pack.dir, () => {
      for (const c of cases.cases ?? [])
        (needsHost(cases, c) ? test.skip : test)(c.name, async () => {
          const execute = (await import(handler)).default;
          const run = execute(c.input ?? {}, ctx(c.name));
          if (c.expect?.error) {
            const e: any = await run.then(() => null, (e: unknown) => e);
            expect(e?.code).toBe(c.expect.error);
          } else expect(await run).toMatchObject(c.expect?.output ?? {});
        });
    });
  }
