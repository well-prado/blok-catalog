// bun run gate: installs from the lockfiles, then fails on any broken catalog rule (scripts/checks.ts), a type error
// (tsc --noEmit) or a failing test (every connector's and recipe's tests, the kit's and these scripts'). It runs every check
// before it fails, so one run shows everything that is red.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { RULES, checkCatalog, type Rule } from "./checks";
import { findConnectors, findNodes, readJson } from "./index";

const root = join(import.meta.dir, "..");
const run = (cmd: string[], cwd = root) =>
  Bun.spawnSync(cmd, { cwd, stdout: "inherit", stderr: "inherit" }).exitCode === 0;
let red = 0;
const report = (ok: boolean, name: string) => {
  console.log(`${ok ? "✓" : "✗"} ${name}`);
  if (!ok) red++;
};

// A connector or a single node (nodes/<family>/<name>/) with packages of its own keeps its lockfile in its folder, so
// adding one touches no root file.
const hasPackages = (dir: string) =>
  existsSync(join(dir, "bun.lock")) ||
  (existsSync(join(dir, "package.json")) && Object.keys(readJson(join(dir, "package.json")).dependencies ?? {}).length > 0);
const packs = [...findConnectors(root), ...findNodes(root)].map((c) => join(root, c.dir));
const installs = [root, ...packs.filter(hasPackages)];
for (const dir of installs) {
  if (!run(["bun", "install", "--frozen-lockfile"], dir)) {
    console.log(`✗ install in ${dir}`);
    process.exit(1);
  }
}

const problems = checkCatalog(root);
for (const rule of Object.keys(RULES) as Rule[]) {
  const mine = problems.filter((p) => p.rule === rule);
  report(!mine.length, `${rule}: ${RULES[rule]}`);
  for (const p of mine) console.log(`    ${p.at}: ${p.message}`);
}
report(run([join(root, "node_modules/.bin/tsc"), "--noEmit", "-p", root]), "tsc --noEmit");
// Recipe tests eject each recipe into a real app, so they need blokctl: BLOKCTL, else the one on PATH, else a sibling
// BLOK checkout's release build. Without one they would skip in silence; the gate says so and is red, unless
// GATE_SKIP_RECIPES=1 says the skip is on purpose.
const sibling = join(root, "..", "blok", "target", "release", "blokctl");
const blokctl = Bun.env.BLOKCTL || Bun.which("blokctl") || (existsSync(sibling) ? sibling : "");
const testEnv = { ...Bun.env, ...(blokctl ? { BLOKCTL: blokctl } : {}) };
const tests = Bun.spawnSync(["bun", "test"], { cwd: root, env: testEnv, stdout: "inherit", stderr: "inherit" });
report(tests.exitCode === 0, "bun test (every connector, recipe, kit/, scripts/)");
if (blokctl) console.log(`  recipe tests ran with ${blokctl}`);
else report(Bun.env.GATE_SKIP_RECIPES === "1", "recipe tests: no blokctl found (set BLOKCTL=<path>, or GATE_SKIP_RECIPES=1 to skip them on purpose)");

console.log(red ? `\ngate: ${red} check(s) red` : "\ngate: green");
process.exit(red ? 1 : 0);
