// The recipe ejected into a real app with the plane and sentry connectors, run under blokctl dev --workers against
// their fakes. The test app also gets a workflow whose step fails and reports itself from onError.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FAKE_KEY, PROJECT, startFakePlane, WORKSPACE } from "../../../connectors/dev/plane/fake/server";
import { FAKE_DSN, startFakeSentry } from "../../../connectors/observability/sentry/fake/server";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

// A route of the app itself whose step fails for good (a date it cannot read) and hands the error to the recipe.
const BOOM = {
  $schema: "../../../.blok/project-workflow.schema.json",
  name: "Boom",
  version: "1.0.0",
  trigger: { http: { method: "POST", path: "/boom", status: 200, errors: { invalid_date: 400, unknown_timezone: 500 } } },
  steps: [
    {
      name: "due",
      node: "time/add@1",
      inputs: { date: "${request.body.when}", days: 1 },
      onError: [
        {
          name: "report",
          node: "queue/enqueue@1",
          inputs: { queue: "error-ticket", payload: { service: "app", type: "${error.code}", message: "${error.message}", route: "/boom" } },
        },
      ],
    },
  ],
  result: { due: "${due.iso}" },
};

// A job of the app that fails for good and reports nothing: BLOK tells the recipe.
const NIGHTLY = {
  $schema: "../../../.blok/project-workflow.schema.json",
  name: "Nightly",
  version: "1.0.0",
  trigger: { queue: { name: "nightly" } },
  steps: [{ name: "due", node: "time/add@1", inputs: { date: "${request.body.when}", days: 1 } }],
  result: { due: "${due.iso}" },
};
const START = {
  $schema: "../../../.blok/project-workflow.schema.json",
  name: "Start",
  version: "1.0.0",
  trigger: { http: { method: "POST", path: "/start", status: 202 } },
  steps: [{ name: "queued", node: "queue/enqueue@1", inputs: { queue: "nightly", payload: { when: "${request.body.when}" } } }],
  result: { queued: "${queued.enqueued}" },
};

describe.skipIf(!hasBlokctl)("error-to-ticket", () => {
  const plane = startFakePlane();
  const sentry = startFakeSentry();
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("error-to-ticket", {
      connections: {
        plane: { provider: "plane", fields: { apiKey: FAKE_KEY, apiBase: plane.url } },
        sentry: { provider: "sentry", fields: { dsn: FAKE_DSN, apiBase: sentry.url } },
      },
      env: { BLOK_PUBLIC_PLANE_WORKSPACE: WORKSPACE, BLOK_PUBLIC_PLANE_PROJECT_ID: PROJECT, BLOK_PUBLIC_ERRORS_TO_SENTRY: "on" },
      workers: true,
      edit: (dir) => {
        for (const [name, workflow] of Object.entries({ boom: BOOM, nightly: NIGHTLY, start: START })) {
          mkdirSync(join(dir, `workflows/v1/${name}`), { recursive: true });
          writeFileSync(join(dir, `workflows/v1/${name}/${name}.json`), JSON.stringify(workflow, null, 2));
        }
      },
    });
  }, 60_000);
  afterAll(() => {
    app?.stop();
    plane.stop();
    sentry.stop();
  });

  const headers = { "content-type": "application/json", authorization: "Bearer dev:billing-service" };
  const report = async (error: Record<string, unknown>) => {
    const res = await fetch(`${app.url}/errors`, { method: "POST", headers, body: JSON.stringify({ service: "billing", type: "TypeError", ...error }) });
    return { status: res.status, body: await res.json() };
  };
  const errors = async (): Promise<any[]> => (await fetch(`${app.url}/errors`, { headers }).then((r) => r.json())).errors;
  const kind = async (message: string) => (await errors()).find((e) => e.message === message);
  const issuePosts = (message: string) =>
    plane.requestsTo(`/api/v1/workspaces/${WORKSPACE}/projects/${PROJECT}/issues/`, "POST").filter((r) => r.body?.name?.endsWith(message));
  const commentsOn = (issue: string) => plane.requestsTo(`/api/v1/workspaces/${WORKSPACE}/projects/${PROJECT}/issues/${issue}/comments/`, "POST");

  test("the first occurrence opens one work item and reports to Sentry with the fingerprint", async () => {
    const message = "Cannot read properties of undefined (reading 'amount')";
    const res = await report({ id: "req-1", message, stack: "TypeError: boom\n    at charge (billing.ts:10:5)", route: "/checkout", release: "1.4.2" });
    expect(res).toEqual({ status: 202, body: { accepted: "req-1", queued: true } });

    const seen = await eventually(async () => (await kind(message))?.issueId && kind(message));
    expect(seen).toMatchObject({ service: "billing", type: "TypeError", count: 1, issueSequence: expect.any(Number) });
    expect(seen.fingerprint).toMatch(/^[0-9a-f]{64}$/);

    const [post] = issuePosts(message);
    expect(post.body).toMatchObject({ name: `[billing] TypeError: ${message}`, priority: "high", external_id: `error:${seen.fingerprint}`, external_source: "blok-errors" });
    expect(post.body.description_html).toContain("Route: /checkout");
    expect(post.body.description_html).toContain("at charge (billing.ts:10:5)");

    const event = await eventually(() => [...sentry.events.values()].find((e) => e.fingerprint?.[0] === seen.fingerprint));
    expect(event.tags).toMatchObject({ service: "billing" });
    expect(event.release).toBe("1.4.2");
  }, 20_000);

  test("the same error again comments on that work item instead of opening another; a resent occurrence counts once", async () => {
    const message = "Card network timeout";
    await report({ id: "req-10", message });
    const first = await eventually(async () => (await kind(message))?.issueId && kind(message));

    expect((await report({ id: "req-11", message })).status).toBe(202);
    expect((await report({ id: "req-11", message })).body.queued).toBe(false); // the same occurrence sent twice
    await report({ id: "req-12", message });

    const later = await eventually(async () => {
      const k = await kind(message);
      return k?.count === 3 && commentsOn(first.issueId).length === 2 && k;
    });
    expect(later.issueId).toBe(first.issueId);
    expect(issuePosts(message).length).toBe(1);
    expect(commentsOn(first.issueId).map((c) => c.body.comment_html).sort()).toEqual([
      expect.stringContaining("2 times so far"),
      expect.stringContaining("3 times so far"),
    ]);
    await Bun.sleep(1000);
    expect((await kind(message)).count).toBe(3);
  }, 20_000);

  test("another message is another work item", async () => {
    await report({ id: "req-20", message: "Ledger out of balance" });
    await report({ id: "req-21", message: "Ledger out of balance by 1 cent" });
    const a = await eventually(async () => (await kind("Ledger out of balance"))?.issueId);
    const b = await eventually(async () => (await kind("Ledger out of balance by 1 cent"))?.issueId);
    expect(a).not.toBe(b);
  }, 20_000);

  test("two first reports at once still make one work item", async () => {
    const message = "Deadlock detected";
    await Promise.all([report({ id: "req-30", message }), report({ id: "req-31", message })]);
    const k = await eventually(async () => {
      const k = await kind(message);
      return k?.count === 2 && k.issueId && commentsOn(k.issueId).length === 1 && k;
    });
    for (const post of issuePosts(message)) expect(post.body.external_id).toBe(`error:${k.fingerprint}`);
    expect(commentsOn(k.issueId)[0].body.comment_html).toContain("2 times so far");
  }, 20_000);

  test("while Plane is down the job is retried and opens the work item once", async () => {
    const message = "Plane was down for this one";
    plane.script({ method: "POST", path: `/api/v1/workspaces/${WORKSPACE}/projects/${PROJECT}/issues/`, status: 503, times: 2 });
    expect((await report({ id: "req-40", message })).status).toBe(202);
    const k = await eventually(async () => (await kind(message))?.issueId && kind(message), 30_000);
    expect(k.count).toBe(1);
    expect(issuePosts(message).length).toBeGreaterThanOrEqual(1);
    expect(commentsOn(k.issueId).length).toBe(0);
  }, 40_000);

  test("a workflow's onError hands its failure to the same job", async () => {
    const boom = () => fetch(`${app.url}/boom`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ when: "31/12/2026" }) });
    expect((await boom()).status).toBe(400);
    expect((await boom()).status).toBe(400);
    const k = await eventually(async () => {
      const k = (await errors()).find((e) => e.service === "app" && e.type === "invalid_date");
      return k?.count === 2 && k.issueId && k;
    });
    expect(new Set(issuePosts(k.message).map((p) => p.body.external_id))).toEqual(new Set([`error:${k.fingerprint}`]));
    await eventually(() => commentsOn(k.issueId).length === 1);
  }, 20_000);

  test("a run that fails for good opens its own work item, with no onError in the workflow", async () => {
    const start = () => fetch(`${app.url}/start`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ when: "31/12/2026" }) });
    expect((await start()).status).toBe(202);
    const failed = async () => (await errors()).filter((e) => e.service === "workflows/nightly@1");
    const [k] = await eventually(async () => (await failed())[0]?.issueId && failed(), 30_000);
    expect(k).toMatchObject({ type: "invalid_date", message: "failed at step due", count: 1 });
    const [post] = issuePosts(k.message);
    expect(post.body.name).toBe("[workflows/nightly@1] invalid_date: failed at step due");
    expect(post.body.description_html).toContain("Run ");
    // The route that answered 400 to its caller is no failed run: only its own onError reported it.
    expect((await errors()).some((e) => e.service === "workflows/boom@1")).toBe(false);
  }, 40_000);

  test("reporting needs a signed-in caller and the error's fields", async () => {
    const anonymous = await fetch(`${app.url}/errors`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: "x", service: "s", type: "t", message: "m" }) });
    expect(anonymous.status).toBe(401);
    expect((await report({ id: "req-50" })).status).toBe(422);
  });
});
