// What the tests of the approvals-* recipes share: the recipe's app with one route of its own that asks a person and
// answers what they said, as an app would.
import { Database } from "bun:sqlite";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { eventually, recipeApp, type Connection } from "./blok-app";

export const APP_URL = "https://app.example.com";

const ASK = {
  $schema: "../../../.blok/project-workflow.schema.json",
  name: "ask",
  description: "Asks for a refund and answers what was decided.",
  version: "1.0.0",
  trigger: { http: { method: "POST", path: "/ask", body: { type: "object" }, errors: { invalid_input: 400, not_found: 500, still_open: 500 } } },
  steps: [
    {
      name: "said",
      node: "workflows/approvals/ask@1",
      inputs: { title: "${request.body.title}", details: "${request.body.details}", kind: "${request.body.kind}", approvers: "${request.body.approvers}", requestedBy: "rui", expiresIn: "1h" },
    },
  ],
  result: "${said}",
};

export async function approvalsApp(recipe: string, connections: Record<string, Connection>, env: Record<string, string> = {}) {
  const app = await recipeApp(recipe, {
    connections,
    env: { BLOK_PUBLIC_APP_URL: APP_URL, ...env },
    workers: true,
    edit: (dir) => {
      mkdirSync(join(dir, "workflows/v1/ask"), { recursive: true });
      writeFileSync(join(dir, "workflows/v1/ask/ask.json"), JSON.stringify(ASK, null, 2));
    },
  });
  const rows = (sql: string) => {
    const db = new Database(join(app.dir, ".blok/dev.sqlite"), { readonly: true });
    try {
      return db.query(sql).all() as any[];
    } finally {
      db.close();
    }
  };
  // Asks; `ended()` waits for the run to end and gives its output.
  const ask = (body: object) => {
    const asked = fetch(`${app.url}/ask`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json() as Promise<any>);
    const ended = async () => {
      const { runId } = await asked;
      return eventually(async () => {
        const seen: any = await fetch(`${app.url}/__blok/api/runs/${runId}`).then((r) => r.json());
        return (seen.run ?? seen).status === "completed" ? (seen.run ?? seen).output : null;
      }, 20_000);
    };
    return { ended };
  };
  // Whether the @blok/approvals of this blokctl takes a question to a channel (BLOK beta.43).
  const takesPlace = readFileSync(join(app.dir, "nodes/v1/approvals/decide/decide.contract.json"), "utf8").includes('"place"');
  return { app, rows, ask, takesPlace, stop: app.stop };
}
