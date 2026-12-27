// Finds the connectors (connectors/<category>/<name>/), recipes (recipes/<name>/) and single nodes (nodes/<family>/<name>/)
// from the folders and generates index.json, the file `blokctl` and agents search, and NODES.md, one section per node, the
// page agents and the Brain read. There is no hand-written list anywhere: a connector exists because its folder does.
// Both files come out byte for byte as `blokctl node publish` writes them (keys sorted, two-space JSON), so a publish
// followed by `bun run index` changes nothing.
// It also brings the copies of shared code (COPIES) up to date.
// Run: bun run index   (bun run gate fails when either file is out of date; never edit them by hand)
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export type Contract = {
  id: string;
  title?: string;
  icon?: string;
  description?: string;
  input?: unknown;
  output?: any;
  errors?: unknown;
  effects?: unknown;
  connections?: Record<string, unknown>;
};
export type Found = {
  dir: string; // connectors/<category>/<name>, from the root
  category: string;
  name: string;
  manifest: any; // connector.json; null when missing
  contracts: { file: string; contract: Contract }[]; // nodes/v<major>/<connector>/<node>/<node>.contract.json
};

const dirs = (path: string) =>
  existsSync(path) ? readdirSync(path).filter((d) => statSync(join(path, d)).isDirectory()).sort() : [];
export const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8"));

export function findConnectors(root: string): Found[] {
  const found: Found[] = [];
  for (const category of dirs(join(root, "connectors")))
    for (const name of dirs(join(root, "connectors", category))) {
      const dir = join("connectors", category, name);
      const manifestPath = join(root, dir, "connector.json");
      const contracts = [...new Bun.Glob("nodes/v*/*/*/*.contract.json").scanSync({ cwd: join(root, dir) })]
        .sort()
        .map((f) => ({ file: join(dir, f), contract: readJson(join(root, dir, f)) }));
      found.push({ dir, category, name, manifest: existsSync(manifestPath) ? readJson(manifestPath) : null, contracts });
    }
  return found;
}

// A node is ejected alone, so code that several share is a copy in each: the file by this name in a node's folder or its
// connector's lib is the same as this one.
export const COPIES: Record<string, string> = { "poll.ts": "kit/poll.ts", "registration.ts": "kit/registration.ts", "pdf.ts": "nodes/pdf/extract-text/nodes/v1/pdf/extract-text/extract-text.ts", "unzip.ts": "nodes/zip/extract/nodes/v1/zip/extract/extract.ts", "feed.ts": "nodes/rss/read/nodes/v1/rss/read/read.ts" };
export const findCopies = (root: string) =>
  [...new Bun.Glob(`{connectors,nodes}/**/nodes/v*/**/{${Object.keys(COPIES)}}`).scanSync({ cwd: root })]
    .filter((f) => !f.includes("/node_modules/")).sort().map((file) => ({ file, from: COPIES[file.split("/").at(-1)!]! }));

export type Recipe = {
  dir: string; // recipes/<name>, from the root
  name: string;
  manifest: any; // recipe.json; null when missing
};
// What `blokctl add recipe` ejects into the app.
export const RECIPE_PARTS = ["workflows", "queries", "migrations", "templates"];

export function findRecipes(root: string): Recipe[] {
  return dirs(join(root, "recipes")).map((name) => {
    const dir = join("recipes", name);
    const path = join(root, dir, "recipe.json");
    return { dir, name, manifest: existsSync(path) ? readJson(path) : null };
  });
}

const recipeFiles = (root: string, dir: string) =>
  RECIPE_PARTS.flatMap((part) =>
    existsSync(join(root, dir, part)) ? [...new Bun.Glob(`${part}/**/*`).scanSync({ cwd: join(root, dir) })] : [],
  ).sort();

export type NodePack = {
  dir: string; // nodes/<family>/<name>, from the root
  family: string;
  name: string;
  manifest: any; // node.json; null when missing
  contracts: { file: string; contract: Contract }[]; // nodes/v<major>/<family>/<name>/<name>.contract.json, in the pack
};

// A node published alone by `blokctl node publish`: nodes/<family>/<name>/ holding node.json, README.md, CHANGELOG.md and
// what `blokctl node add` ejects, nodes/v<major>/<family>/<name>/.
export function findNodes(root: string): NodePack[] {
  const packs: NodePack[] = [];
  for (const family of dirs(join(root, "nodes")))
    for (const name of dirs(join(root, "nodes", family))) {
      const dir = join("nodes", family, name);
      const manifestPath = join(root, dir, "node.json");
      const contracts = [...new Bun.Glob("nodes/v*/*/*/*.contract.json").scanSync({ cwd: join(root, dir) })]
        .sort()
        .map((f) => ({ file: join(dir, f), contract: readJson(join(root, dir, f)) }));
      packs.push({ dir, family, name, manifest: existsSync(manifestPath) ? readJson(manifestPath) : null, contracts });
    }
  return packs;
}

// Objects with their keys sorted, as serde_json writes them (blokctl), so both tools write the same bytes.
export function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map((k) => [k, sorted((value as any)[k])]));
}

function nodeEntries(root: string) {
  return findNodes(root)
    .filter((p) => p.manifest && p.contracts.some((c) => c.contract.id === p.manifest.id))
    .map((p) => ({ ...p.manifest, path: p.dir, contract: p.contracts.find((c) => c.contract.id === p.manifest.id)!.contract }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function buildIndex(root: string): string {
  const connectors = findConnectors(root)
    .filter((c) => c.manifest)
    .map(({ dir, manifest: m, contracts }) => ({
      name: m.name,
      category: m.category,
      version: m.version,
      description: m.description,
      icon: m.icon, // left out of the file when there is none
      keywords: m.keywords,
      path: dir,
      connections: m.connections ?? {},
      dependencies: m.dependencies ?? {},
      nodes: contracts.map(({ contract: c }) => ({
        id: c.id,
        title: c.title,
        icon: c.icon,
        description: c.description,
        input: c.input,
        output: c.output,
        errors: c.errors,
        effects: c.effects,
        connections: c.connections ?? {},
      })),
    }));
  const recipes = findRecipes(root)
    .filter((r) => r.manifest)
    .map(({ dir, manifest: m }) => ({
      name: m.name,
      title: m.title,
      titles: m.titles ?? {},
      version: m.version,
      description: m.description,
      keywords: m.keywords,
      path: dir,
      connectors: m.connectors ?? [],
      blocks: m.blocks ?? [],
      setup: m.setup ?? [],
      files: recipeFiles(root, dir),
    }));
  const note =
    "Generated by scripts/index.ts from connectors/<category>/<name>/, recipes/<name>/ and nodes/<family>/<name>/: never edit by hand (bun run index).";
  return `${JSON.stringify(sorted({ note, connectors, recipes, nodes: nodeEntries(root) }), null, 2)}\n`;
}

// One node as Markdown, the same as blokctl's node_doc (crates/blok-cli/src/commands/node_publish.rs).
function nodeDoc(id: string, c: any, heading: string): string {
  const code = (s: unknown) => `\`${typeof s === "string" ? s : ""}\``;
  const list = (items: string[]) => (items.length ? items.join(", ") : "none");
  let out = `${heading} ${id}\n\n${c?.description ?? ""}\n\n`;
  for (const [title, key] of [["Input", "input"], ["Output", "output"]] as const) {
    const schema = c?.[key] ?? {};
    const required: string[] = Array.isArray(schema.required) ? schema.required : [];
    const fields = Object.keys(schema.properties ?? {})
      .sort()
      .map((name) => {
        const t = schema.properties[name]?.type;
        const kind = t === undefined ? "any" : JSON.stringify(t).replace(/^"+|"+$/g, "");
        return `\`${name}\` ${kind}${required.includes(name) ? " (required)" : ""}`;
      });
    out += `- ${title}: ${list(fields)}\n`;
  }
  for (const [title, key] of [["Errors", "errors"], ["Effects", "effects"]] as const)
    out += `- ${title}: ${list((Array.isArray(c?.[key]) ? c[key] : []).map(code))}\n`;
  out += `- Connections: ${list(Object.keys(c?.connections ?? {}).sort().map(code))}\n`;
  return `${out}- Add: \`blokctl node add ${id}\`\n`;
}

// NODES.md: every node of the catalog (published alone first, then each connector's), from index.json's text.
export function buildNodesMd(indexText: string): string {
  const index = JSON.parse(indexText);
  let out =
    "# BLOK node catalog\n\nEvery node this catalog offers, one section each. Before writing a node, find one here or with " +
    "`blokctl node search <words>`, then `blokctl node add <id>`. Generated by `blokctl node publish` and " +
    "`bun run index`: never edit by hand.\n\n";
  for (const n of index.nodes ?? [])
    out += `${nodeDoc(n.id ?? "", n.contract ?? {}, "##")}- Version: ${n.version ?? ""} (published alone)\n\n`;
  for (const c of index.connectors ?? [])
    for (const k of c.nodes ?? [])
      out += `${nodeDoc(k.id ?? "", k, "##")}- Version: ${c.version ?? ""} (connector ${c.name ?? ""})\n\n`;
  return `${out.trimEnd()}\n`;
}

if (import.meta.main) {
  const root = join(import.meta.dir, "..");
  for (const { file, from } of findCopies(root)) await Bun.write(join(root, file), Bun.file(join(root, from)));
  const index = buildIndex(root);
  await Bun.write(join(root, "index.json"), index);
  await Bun.write(join(root, "NODES.md"), buildNodesMd(index));
  console.log("index.json and NODES.md written");
}
