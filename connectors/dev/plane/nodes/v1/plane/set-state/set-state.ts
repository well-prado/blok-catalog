// plane/set-state@1: moves a Plane work item (issue) to another state through the public API v1
// (GET /api/v1/workspaces/{slug}/projects/{project_id}/states/, GET .../issues/{issue_id}/,
// PATCH .../issues/{issue_id}/).
// Accepts the state by name (case-insensitive) or UUID. An unknown state fails with not_found listing the project's
// states. If the issue is already in that state, no PATCH is sent and the node answers status unchanged, so repeating
// or retrying the step never causes a double effect.
import { checkIds, checkSlug, fail, isUuid, plane, type Ctx } from "../lib/client.ts";

type Input = {
  workspaceSlug: string;
  projectId: string;
  issueId: string;
  state: string;
};
type Output = {
  status: "updated" | "unchanged";
  id: string;
  stateId: string;
  state: string;
};
type PlaneState = { id: string; name: string };

const MAX_STATE_PAGES = 10;

async function listStates(api: ReturnType<typeof plane>, base: string): Promise<PlaneState[]> {
  const out: PlaneState[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  for (let page = 0; page < MAX_STATE_PAGES; page++) {
    const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
    const res = await api.get(`${base}/states/${query}`, "project states");
    const rows = Array.isArray(res.body) ? res.body : Array.isArray(res.body?.results) ? res.body.results : null;
    if (!rows) throw fail("upstream_unavailable", "Plane answered project states in an unexpected format");
    for (const s of rows)
      if (typeof s?.id === "string" && typeof s?.name === "string") out.push({ id: s.id, name: s.name });
    if (!res.body || Array.isArray(res.body) || !res.body.next_page_results) break;
    const next = typeof res.body.next_cursor === "string" ? res.body.next_cursor : "";
    if (!next || seen.has(next)) break;
    seen.add(next);
    cursor = next;
  }
  return out;
}

function resolveState(states: PlaneState[], wanted: string): PlaneState {
  const lower = wanted.toLowerCase();
  const hit =
    (isUuid(wanted) ? states.find((s) => s.id.toLowerCase() === lower) : undefined) ??
    states.find((s) => s.name.trim().toLowerCase() === lower);
  if (hit) return hit;
  const names = states.map((s) => s.name.trim()).filter(Boolean);
  throw fail(
    "not_found",
    names.length
      ? `no state "${wanted}" in this project (have: ${names.join(", ")})`
      : `no state "${wanted}" in this project (the project has no states)`,
  );
}

function stateIdOf(issue: any): string | undefined {
  if (typeof issue?.state === "string") return issue.state;
  if (typeof issue?.state?.id === "string") return issue.state.id;
  if (typeof issue?.state_id === "string") return issue.state_id;
  return undefined;
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const api = plane(ctx);
  checkSlug(input.workspaceSlug);
  checkIds({ projectId: input.projectId, issueId: input.issueId });
  const wanted = input.state?.trim() ?? "";
  if (!wanted) throw fail("invalid_input", "state is empty");

  const base = `/api/v1/workspaces/${encodeURIComponent(input.workspaceSlug)}/projects/${input.projectId}`;
  const states = await listStates(api, base);
  const target = resolveState(states, wanted);

  const issuePath = `${base}/issues/${input.issueId}/`;
  const current = await api.get(issuePath, "issue");
  if (!current.body?.id) throw fail("upstream_unavailable", "Plane answered without an issue id");
  const currentStateId = stateIdOf(current.body);
  if (currentStateId && currentStateId.toLowerCase() === target.id.toLowerCase()) {
    return { status: "unchanged", id: String(current.body.id), stateId: target.id, state: target.name };
  }

  const patched = await api.patch(issuePath, { state: target.id }, "issue");
  if (!patched.body?.id) throw fail("upstream_unavailable", "Plane answered without an issue id; a retry finds the issue updated or sets it");
  return { status: "updated", id: String(patched.body.id), stateId: target.id, state: target.name };
}
