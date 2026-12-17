// A fake GitHub REST API (issues, issue comments, workflow_dispatch) for one repository, on the shared fake-http kit.
// Run alone: bun fake/server.ts   (prints its URL and token: bind them as the github connection's apiBase and token)
// Errors follow GitHub's documented shape, {message, documentation_url, status, errors?}; a rate limit answers 403
// with retry-after (secondary limit) or x-ratelimit-remaining: 0 and x-ratelimit-reset (primary limit).
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "fake-github-token";
export const OWNER = "acme";
export const REPO = "app";
export const BRANCHES = ["main"];
// deploy.yml has a workflow_dispatch trigger with one input; ci.yml has none.
export const WORKFLOWS: Record<string, { id: number; dispatch: boolean; inputs: string[] }> = {
  "deploy.yml": { id: 161335, dispatch: true, inputs: ["environment"] },
  "ci.yml": { id: 161336, dispatch: false, inputs: [] },
};

const DOCS = "https://docs.github.com/rest";
const error = (status: number, message: string, extra: object = {}, headers?: HeadersInit) =>
  Response.json({ message, documentation_url: DOCS, status: String(status), ...extra }, { status, headers });
const missing = (resource: string, field: string) =>
  error(422, "Validation Failed", { errors: [{ resource, code: "missing_field", field }] });

export function startFakeGitHub() {
  const issues = new Map<number, { id: number; number: number; title: string; body?: string; labels: string[]; comments: any[] }>();
  const dispatches: { workflow: string; ref: string; inputs: Record<string, string> }[] = [];
  let limited: Record<string, string> | null = null;
  let nextComment = 5001;

  const http = startFakeHttp((req) => {
    if (limited) {
      const headers = limited;
      limited = null;
      return error(403, "You have exceeded a secondary rate limit. Please wait a few minutes before you try again.", {}, headers);
    }
    const auth = req.headers.get("authorization");
    if (auth !== `Bearer ${FAKE_TOKEN}` && auth !== `token ${FAKE_TOKEN}`) return error(401, "Bad credentials");
    const m = /^\/repos\/([^/]+)\/([^/]+)(\/.*)$/.exec(req.path);
    if (!m || m[1] !== OWNER || m[2] !== REPO || req.method !== "POST") return error(404, "Not Found");
    const rest = m[3]!;
    const body = req.body ?? {};
    const base = `https://github.com/${OWNER}/${REPO}`;

    if (rest === "/issues") {
      if (!body.title) return missing("Issue", "title");
      const number = issues.size + 1;
      const issue = { id: 1000 + number, number, title: body.title, body: body.body, labels: body.labels ?? [], comments: [] };
      issues.set(number, issue);
      return Response.json(
        {
          id: issue.id,
          node_id: `I_${issue.id}`,
          number,
          url: `https://api.github.com/repos/${OWNER}/${REPO}/issues/${number}`,
          html_url: `${base}/issues/${number}`,
          state: "open",
          title: issue.title,
          body: issue.body ?? null,
          labels: issue.labels.map((name: string) => ({ name })),
          assignees: (body.assignees ?? []).map((login: string) => ({ login })),
        },
        { status: 201 },
      );
    }

    const comment = /^\/issues\/(\d+)\/comments$/.exec(rest);
    if (comment) {
      const issue = issues.get(Number(comment[1]));
      if (!issue) return error(404, "Not Found");
      if (!body.body) return missing("IssueComment", "body");
      const id = nextComment++;
      const c = { id, body: body.body, html_url: `${base}/issues/${issue.number}#issuecomment-${id}` };
      issue.comments.push(c);
      return Response.json(c, { status: 201 });
    }

    const dispatch = /^\/actions\/workflows\/([^/]+)\/dispatches$/.exec(rest);
    if (dispatch) {
      const name = decodeURIComponent(dispatch[1]!);
      const wf = Object.entries(WORKFLOWS).find(([file, w]) => file === name || String(w.id) === name)?.[1];
      if (!wf) return error(404, "Not Found");
      if (!wf.dispatch) return error(422, "Workflow does not have 'workflow_dispatch' trigger");
      if (!BRANCHES.includes(body.ref)) return error(422, `No ref found for: ${body.ref}`);
      const unexpected = Object.keys(body.inputs ?? {}).filter((k) => !wf.inputs.includes(k));
      if (unexpected.length) return error(422, `Unexpected inputs provided: ${JSON.stringify(unexpected)}`);
      dispatches.push({ workflow: name, ref: body.ref, inputs: body.inputs ?? {} });
      return new Response(null, { status: 204 });
    }
    return error(404, "Not Found");
  });

  return {
    ...http,
    issues,
    dispatches,
    limit: (headers: Record<string, string>) => void (limited = headers), // the next request answers a 403 rate limit
    reset: () => {
      http.reset();
      issues.clear();
      dispatches.length = 0;
      limited = null;
    },
  };
}

if (import.meta.main) {
  const fake = startFakeGitHub();
  console.log(`fake GitHub on ${fake.url}  (token: ${FAKE_TOKEN}, repository: ${OWNER}/${REPO})`);
}
