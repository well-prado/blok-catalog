// A fake Plane public API v1 (create an issue, comment on it, list project states, read/update an issue) on the shared
// fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and key: bind them as the plane connection's apiBase and apiKey)
// Answers follow Plane's shapes: 201 with the issue or comment; 200 with states or an issue; 401 {detail}; 404 {error};
// 400 {field: [messages]}; and 409 {error, id} for a second object with the same external_id and external_source.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_KEY = "plane_api_fake_key";
export const WORKSPACE = "acme";
export const PROJECT = "4af68566-94a4-4eb3-b39c-2f1d1a6ab2d3";
export const STATES = [
  { id: "10000000-1111-4222-8333-000000000001", name: "Backlog", group: "backlog" },
  { id: "10000000-1111-4222-8333-000000000002", name: "Todo", group: "unstarted" },
  { id: "10000000-1111-4222-8333-000000000003", name: "In Progress", group: "started" },
  { id: "10000000-1111-4222-8333-000000000004", name: "Done", group: "completed" },
  { id: "10000000-1111-4222-8333-000000000005", name: "Cancelled", group: "cancelled" },
] as const;

const uuid = (n: number) => `e1a2b3c4-1111-4222-8333-${String(n).padStart(12, "0")}`;

export function startFakePlane() {
  let n = 1;
  const issues = new Map<string, any>(); // id → issue
  const byExternal = new Map<string, string>(); // source|id → object id
  const states = STATES.map((s) => ({ ...s, project: PROJECT }));
  const fake = startFakeHttp((req) => {
    if (req.headers.get("x-api-key") !== FAKE_KEY) return Response.json({ detail: "Given API token is not valid" }, { status: 401 });

    const statesMatch = /^\/api\/v1\/workspaces\/([^/]+)\/projects\/([^/]+)\/states\/$/.exec(req.path);
    if (statesMatch && req.method === "GET") {
      if (statesMatch[1] !== WORKSPACE || statesMatch[2] !== PROJECT) return Response.json({ error: "Project not found" }, { status: 404 });
      return Response.json({ results: states }, { status: 200 });
    }

    const itemMatch = /^\/api\/v1\/workspaces\/([^/]+)\/projects\/([^/]+)\/issues\/([^/]+)\/$/.exec(req.path);
    if (itemMatch && (req.method === "GET" || req.method === "PATCH")) {
      if (itemMatch[1] !== WORKSPACE || itemMatch[2] !== PROJECT) return Response.json({ error: "Project not found" }, { status: 404 });
      const found = issues.get(itemMatch[3]!);
      if (!found) return Response.json({ error: "Issue not found" }, { status: 404 });
      if (req.method === "GET") return Response.json(found, { status: 200 });
      const b = req.body ?? {};
      if (b.state !== undefined) {
        if (!states.some((s) => s.id === b.state)) return Response.json({ state: [`Invalid pk "${b.state}" - object does not exist.`] }, { status: 400 });
        found.state = b.state;
      }
      return Response.json(found, { status: 200 });
    }

    const m = /^\/api\/v1\/workspaces\/([^/]+)\/projects\/([^/]+)\/issues\/(?:([^/]+)\/comments\/)?$/.exec(req.path);
    if (!m || req.method !== "POST") return Response.json({ detail: "Not found." }, { status: 404 });
    if (m[1] !== WORKSPACE || m[2] !== PROJECT) return Response.json({ error: "Project not found" }, { status: 404 });
    const b = req.body ?? {};
    const ext = b.external_id && b.external_source ? `${m[3] ?? ""}|${b.external_source}|${b.external_id}` : null;
    if (m[3] === undefined) {
      if (!b.name) return Response.json({ name: ["This field is required."] }, { status: 400 });
      if (ext && byExternal.has(ext))
        return Response.json({ error: "Issue with the same external id and external source already exists", id: byExternal.get(ext) }, { status: 409 });
      const issue = {
        id: uuid(n),
        sequence_id: n++,
        name: b.name,
        description_html: b.description_html ?? "<p></p>",
        priority: b.priority ?? "none",
        state: b.state ?? STATES[0].id,
        project: PROJECT,
        external_id: b.external_id ?? null,
        external_source: b.external_source ?? null,
      };
      issues.set(issue.id, issue);
      if (ext) byExternal.set(ext, issue.id);
      return Response.json(issue, { status: 201 });
    }
    if (!issues.has(m[3])) return Response.json({ error: "Issue not found" }, { status: 404 });
    if (!b.comment_html) return Response.json({ comment_html: ["This field is required."] }, { status: 400 });
    if (ext && byExternal.has(ext))
      return Response.json({ error: "Issue Comment with the same external id and external source already exists", id: byExternal.get(ext) }, { status: 409 });
    const comment = { id: uuid(1000 + n++), issue: m[3], comment_html: b.comment_html, access: b.access ?? "INTERNAL", external_id: b.external_id ?? null };
    if (ext) byExternal.set(ext, comment.id);
    return Response.json(comment, { status: 201 });
  });
  // Seeds an issue (to comment on or move) without a request; answers its id.
  const seedIssue = (state: string = STATES[0].id) => {
    const issue = { id: uuid(n), sequence_id: n++, name: "seeded", state, project: PROJECT };
    issues.set(issue.id, issue);
    return issue.id;
  };
  const getIssue = (id: string) => issues.get(id);
  return Object.assign(fake, { seedIssue, getIssue });
}

if (import.meta.main) {
  const fake = startFakePlane();
  const issue = fake.seedIssue();
  console.log(`fake Plane on ${fake.url}  (apiKey: ${FAKE_KEY}, workspace: ${WORKSPACE}, project: ${PROJECT}, issue: ${issue})`);
}
