// bun run gate: installs from the lockfiles, then fails on any broken catalog rule (scripts/checks.ts), a type error
// (tsc --noEmit) or a failing test (every connector's tests, the kit's and these scripts'). It runs every check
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
report(run(["bun", "test"]), "bun test (every connector, kit/, scripts/)");

console.log(red ? `\ngate: ${red} check(s) red` : "\ngate: green");
process.exit(red ? 1 : 0);
