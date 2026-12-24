// Each node's <name>.test.json (the cases `blokctl test` runs in an app) run here too, against the handler: every node
// has one, with at least two cases (one when it takes no input), and each case's output (a subset) or error code holds.
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../nodes/v1");
for (const connector of readdirSync(ROOT))
  for (const name of readdirSync(join(ROOT, connector)).filter((n) => n !== "lib")) {
    const dir = join(ROOT, connector, name);
    const file = join(dir, `${name}.test.json`);
    test(`${connector}/${name} has a test.json with enough cases`, () => {
      expect(existsSync(file)).toBe(true);
      const takes = Object.keys(JSON.parse(readFileSync(join(dir, `${name}.contract.json`), "utf8")).input.properties ?? {});
      expect(JSON.parse(readFileSync(file, "utf8")).cases.length).toBeGreaterThanOrEqual(takes.length ? 2 : 1);
    });
    if (!existsSync(file)) continue;
    const spec = JSON.parse(readFileSync(file, "utf8"));
    describe(spec.node, () => {
      for (const c of spec.cases)
        test(c.name, async () => {
          const { default: execute } = await import(join(dir, `${name}.ts`));
          const connections = { ...spec.connections, ...c.connections };
          const run = execute(c.input ?? {}, { runId: "run_1", stepKey: `run_1:${name}`, attempt: 1, stepStarts: 1, now: Date.parse(c.now ?? "") || Date.now(), connections });
          if (c.expect?.error) expect((await run.then(() => null, (e: any) => e))?.code).toBe(c.expect.error);
          else expect(await run).toMatchObject(c.expect?.output ?? {});
        });
    });
  }
