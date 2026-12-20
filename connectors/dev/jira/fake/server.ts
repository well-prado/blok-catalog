// A fake Jira Cloud REST API v3 (POST /rest/api/3/issue) on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and credentials: bind them as the jira connection's apiBase, email, apiToken)
// Answers follow Jira's documented shapes: 201 {id, key, self}; errors {errorMessages: [..], errors: {field: message}}.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_EMAIL = "dev@example.com";
export const FAKE_TOKEN = "fake-jira-api-token";
export const PROJECT = "ENG";

const refuse = (status: number, errorMessages: string[], errors: Record<string, string> = {}) =>
  Response.json({ errorMessages, errors }, { status });

export function startFakeJira() {
  let n = 42;
  const fake = startFakeHttp((req) => {
    if (req.method !== "POST" || req.path !== "/rest/api/3/issue") return refuse(404, ["Not found"]);
    if (req.headers.get("authorization") !== `Basic ${btoa(`${FAKE_EMAIL}:${FAKE_TOKEN}`)}`)
      return new Response("Client must be authenticated to access this resource.", { status: 401 });
    const f = req.body?.fields ?? {};
    if (f.project?.key !== PROJECT) return refuse(400, [], { project: "valid project is required" });
    if (!f.summary) return refuse(400, [], { summary: "You must specify a summary of the issue." });
    if (f.description && (f.description.type !== "doc" || f.description.version !== 1))
      return refuse(400, [], { description: "Operation value must be an Atlassian Document (see the Atlassian Document Format)" });
    const id = 10000 + n;
    const key = `${PROJECT}-${n++}`;
    return Response.json({ id: String(id), key, self: `${fake.url}/rest/api/3/issue/${id}` }, { status: 201 });
  });
  return fake;
}

if (import.meta.main) {
  const fake = startFakeJira();
  console.log(`fake Jira on ${fake.url}  (email: ${FAKE_EMAIL}, apiToken: ${FAKE_TOKEN}, project: ${PROJECT})`);
}
