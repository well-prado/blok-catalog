// The recipe ejected into a real app with the typeform and slack connectors, run under blokctl dev --workers against
// a fake form and the fake Slack. The poll runs every 3 seconds here (every five as shipped).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FAKE_BOT_TOKEN, startFakeSlack } from "../../../connectors/communication/slack/fake/server";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";
import { startFakeHttp } from "../../../kit/fake-http";

type Answer = { token: string; submitted_at: string; answers: unknown[] };
const answer = (token: string, submitted_at: string, email: string): Answer => ({
  token,
  submitted_at,
  answers: [{ type: "email", email, field: { id: "f1", ref: "email", type: "email" } }],
});

describe.skipIf(!hasBlokctl)("typeform-to-slack", () => {
  const form = [answer("r1", "2026-12-01T10:00:00Z", "old@example.com")];
  const reads: string[] = []; // the cursor of each scheduled read, "" for the first
  const typeform = startFakeHttp((req) => {
    const since = req.query.get("since") ?? "";
    reads.push(since);
    const items = since ? form.filter((r) => r.submitted_at >= since) : form.slice(-1);
    return Response.json({ items, total_items: form.length, page_count: 1 });
  });
  const slack = startFakeSlack();
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("typeform-to-slack", {
      connections: {
        typeform: { provider: "typeform", fields: { token: "fake-token", apiBase: typeform.url } },
        slack: { provider: "slack", fields: { botToken: FAKE_BOT_TOKEN, apiBase: slack.url } },
      },
      env: { BLOK_PUBLIC_TYPEFORM_FORM: "F1", BLOK_PUBLIC_SLACK_CHANNEL: "C0LEADS" },
      workers: true,
      edit: (dir) => {
        const file = join(dir, "workflows/v1/forms/poll/poll.json");
        writeFileSync(file, readFileSync(file, "utf8").replace('"*/5 * * * *"', '"*/3 * * * * *"'));
      },
    });
  }, 60_000);
  afterAll(() => {
    app?.stop();
    typeform.stop();
    slack.stop();
  });

  test("an answer from before is not posted; a new one is posted once, though Slack refuses the first try", async () => {
    await eventually(() => reads.length >= 1, 80_000);
    form.push(answer("r2", "2026-12-24T10:00:00Z", "ana@example.com"));
    slack.script({ path: "/chat.postMessage", status: 429, headers: { "retry-after": "7" } });
    await eventually(() => reads.length >= 3 && slack.requestsTo("/chat.postMessage").length >= 2, 140_000);
    expect(reads.slice(0, 3)).toEqual(["", "2026-12-01T10:00:00Z", "2026-12-24T10:00:00Z"]);
    const posts = slack.requestsTo("/chat.postMessage").map((r) => r.body);
    expect(posts.length).toBe(2); // the refused try and the one that went through
    expect(posts[1].channel).toBe("C0LEADS");
    expect(posts[1].text).toContain("email: ana@example.com");
  }, 240_000);
});
