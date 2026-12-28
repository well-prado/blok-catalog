// The failures all plane nodes share, against the fake: wrong key, 403, 429, 5xx, a dropped connection, nothing listening.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_KEY, PROJECT, WORKSPACE, startFakePlane } from "../fake/server";
import commentContract from "../nodes/v1/plane/comment/comment.contract.json";
import comment from "../nodes/v1/plane/comment/comment";
import issueContract from "../nodes/v1/plane/create-issue/create-issue.contract.json";
import issue from "../nodes/v1/plane/create-issue/create-issue";
import setStateContract from "../nodes/v1/plane/set-state/set-state.contract.json";
import setState from "../nodes/v1/plane/set-state/set-state";
import { failure } from "./contract";

const fake = startFakePlane();
const ISSUE = fake.seedIssue();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ plane: { apiKey: FAKE_KEY, apiBase: fake.url, ...over } });
const ctx = (connections: unknown = conn()) => ({ stepKey: "run_1:s", attempt: 1, stepStarts: 1, connections });
const at = { workspaceSlug: WORKSPACE, projectId: PROJECT };
const nodes = [
  { name: "create-issue", contract: issueContract, method: "POST", path: "/api/v1/workspaces/*/projects/*/issues/", run: (c: any) => issue({ ...at, name: "x" }, c) },
  { name: "comment", contract: commentContract, method: "POST", path: "/api/v1/workspaces/*/projects/*/issues/*/comments/", run: (c: any) => comment({ ...at, issueId: ISSUE, text: "x" }, c) },
  { name: "set-state", contract: setStateContract, method: "PATCH", path: "/api/v1/workspaces/*/projects/*/issues/*/", run: (c: any) => setState({ ...at, issueId: ISSUE, state: "Done" }, c) },
];

for (const n of nodes)
  describe(n.name, () => {
    test("a wrong key: unauthorized, and the message carries no key", async () => {
      const e = await failure(n.run(ctx(conn({ apiKey: "plane_api_wrong" }))), n.contract, FAKE_KEY);
      expect(e).toMatchObject({ code: "unauthorized", message: "Given API token is not valid" });
      expect(e.message).not.toContain("plane_api_wrong");
    });

    test("403: forbidden", async () => {
      fake.script({ method: n.method, path: n.path, status: 403, body: { detail: "You do not have permission to perform this action." } });
      expect((await failure(n.run(ctx()), n.contract, FAKE_KEY)).code).toBe("forbidden");
    });

    test("429: rate_limited, with when to retry", async () => {
      fake.script({ method: n.method, path: n.path, status: 429, body: { detail: "Request was throttled. Expected available in 42 seconds." } });
      const e = await failure(n.run(ctx()), n.contract, FAKE_KEY);
      expect(e.code).toBe("rate_limited");
      expect(e.message).toContain("retry after");
    });

    test("a 5xx: upstream_unavailable; a retry finds it", async () => {
      fake.script({ method: n.method, path: n.path, status: 502 });
      const e = await failure(n.run(ctx()), n.contract, FAKE_KEY);
      expect(e.code).toBe("upstream_unavailable");
      expect(e.message).toContain("a retry finds");
    });

    test("a dropped connection: upstream_unavailable", async () => {
      fake.script({ method: n.method, path: n.path, drop: true });
      expect((await failure(n.run(ctx()), n.contract, FAKE_KEY)).code).toBe("upstream_unavailable");
    });

    test("nothing listening: upstream_unavailable, nothing was sent", async () => {
      const e = await failure(n.run(ctx(conn({ apiBase: "http://127.0.0.1:1" }))), n.contract, FAKE_KEY);
      expect(e.code).toBe("upstream_unavailable");
      expect(e.message).toContain("nothing was sent");
    });
  });
