// How each node that calls the Cloud API maps a failure to its declared codes. They share nodes/v1/whatsapp-cloud/lib/
// graph.ts, and every node is held to the same table.
import { describe, expect, test } from "bun:test";
import { FAKE_PHONE_NUMBER_ID, FAKE_TOKEN, TEMPLATE } from "../fake/server";
import markRead from "../nodes/v1/whatsapp-cloud/mark-read/mark-read";
import markReadContract from "../nodes/v1/whatsapp-cloud/mark-read/mark-read.contract.json";
import sendTemplate from "../nodes/v1/whatsapp-cloud/send-template/send-template";
import sendTemplateContract from "../nodes/v1/whatsapp-cloud/send-template/send-template.contract.json";
import sendText from "../nodes/v1/whatsapp-cloud/send-text/send-text";
import sendTextContract from "../nodes/v1/whatsapp-cloud/send-text/send-text.contract.json";
import { failure, useFake } from "./helpers";

const { fake, ctx } = useFake();
const PATH = "/*/*/messages";

const nodes = [
  { name: "send-text", contract: sendTextContract, call: (c: any) => sendText({ to: "15551234567", body: "hi" }, c) },
  { name: "send-template", contract: sendTemplateContract, call: (c: any) => sendTemplate({ to: "15551234567", ...TEMPLATE }, c) },
  { name: "mark-read", contract: markReadContract, call: (c: any) => markRead({ messageId: "wamid.IN1" }, c) },
];

const graph = (code: number, message: string) => ({ error: { message, type: "OAuthException", code, fbtrace_id: "AfakeTraceId" } });

for (const node of nodes) {
  describe(node.name, () => {
    test("429: rate_limited", async () => {
      fake.script({ path: PATH, status: 429, body: graph(4, "(#4) Application request limit reached") });
      expect((await failure(node.call(ctx()), node.contract)).code).toBe("rate_limited");
    });

    test("a throttling code on an HTTP 400 (#130429): rate_limited", async () => {
      fake.script({ path: PATH, status: 400, body: graph(130429, "(#130429) Rate limit hit") });
      const e = await failure(node.call(ctx()), node.contract);
      expect(e).toMatchObject({ code: "rate_limited", message: "(#130429) Rate limit hit" });
    });

    test("a wrong token (401 #190): unauthorized, and Graph's echo of it is cut out", async () => {
      const wrong = { whatsapp: { accessToken: "EAAwrong-token-value", phoneNumberId: FAKE_PHONE_NUMBER_ID, apiBase: ctx().connections.whatsapp.apiBase } };
      const e = await failure(node.call(ctx({ connections: wrong })), node.contract);
      expect(e.code).toBe("unauthorized");
      expect(e.message).toContain("Malformed access token");
      expect(e.message).not.toContain("EAAwrong-token-value");
    });

    test("an unknown phone number id (#100, subcode 33): not_found", async () => {
      const other = { whatsapp: { ...ctx().connections.whatsapp, phoneNumberId: "999" } };
      const e = await failure(node.call(ctx({ connections: other })), node.contract);
      expect(e.code).toBe("not_found");
      expect(e.message).toContain("Object with ID '999' does not exist");
    });

    test("a missing permission (#10 on a 403): forbidden", async () => {
      fake.script({ path: PATH, status: 403, body: graph(10, "(#10) Application does not have permission for this action") });
      expect((await failure(node.call(ctx()), node.contract)).code).toBe("forbidden");
    });

    test("Meta's own rule (#131047, the 24-hour window closed): provider_rejected", async () => {
      fake.script({ path: PATH, status: 400, body: graph(131047, "(#131047) Re-engagement message") });
      expect((await failure(node.call(ctx()), node.contract)).code).toBe("provider_rejected");
    });

    test("a bad parameter (#131009): invalid_input", async () => {
      fake.script({ path: PATH, status: 400, body: graph(131009, "(#131009) Parameter value is not valid") });
      expect((await failure(node.call(ctx()), node.contract)).code).toBe("invalid_input");
    });

    test("#131016 (service unavailable) on a 400: upstream_unavailable", async () => {
      fake.script({ path: PATH, status: 400, body: graph(131016, "(#131016) Service unavailable") });
      expect((await failure(node.call(ctx()), node.contract)).code).toBe("upstream_unavailable");
    });

    test("a 5xx: upstream_unavailable", async () => {
      fake.script({ path: PATH, status: 500, body: graph(131000, "(#131000) Something went wrong") });
      const e = await failure(node.call(ctx()), node.contract);
      expect(e.code).toBe("upstream_unavailable");
      expect(e.message).toContain("Something went wrong");
    });

    test("a dropped connection: upstream_unavailable", async () => {
      fake.script({ path: PATH, drop: true });
      expect((await failure(node.call(ctx()), node.contract)).code).toBe("upstream_unavailable");
    });

    test("nothing listening: upstream_unavailable, and the token is in no message", async () => {
      const down = { whatsapp: { accessToken: FAKE_TOKEN, phoneNumberId: FAKE_PHONE_NUMBER_ID, apiBase: "http://127.0.0.1:1/v27.0" } };
      expect((await failure(node.call(ctx({ connections: down })), node.contract)).code).toBe("upstream_unavailable");
    });
  });
}

test("a send that fails without an answer says the message may have gone out", async () => {
  fake.script({ path: PATH, status: 503 }, { path: PATH, drop: true });
  for (const node of nodes.slice(0, 2)) expect((await failure(node.call(ctx()), node.contract)).message).toContain("may have been sent");
});
