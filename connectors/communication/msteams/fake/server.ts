// A fake Microsoft Teams channel webhook on the shared fake-http kit, for this connector's tests. Two kinds of URL:
//   /workflows/<id>/triggers/manual/paths/invoke?sig=<sig>   a Teams Workflows webhook: 202 with no body
//   /webhookb2/<id>                                          a legacy incoming webhook (Office 365 connector): 200 "1"
// Both want the message shape {type: "message", attachments: [{contentType: "application/vnd.microsoft.card.adaptive",
// content: <AdaptiveCard>}]}; a wrong sig is 401, an unknown flow 404, a payload without a card 400.
// Run alone: bun fake/server.ts   (prints both webhook URLs to bind as webhookUrl)
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_SIG = "fake-teams-webhook-sig";
export const WORKFLOW_PATH = "/workflows/0a1b2c/triggers/manual/paths/invoke";
export const LEGACY_PATH = "/webhookb2/0a1b2c@tenant/IncomingWebhook/abc/def";

const cardOf = (body: any) => {
  const a = Array.isArray(body?.attachments) ? body.attachments[0] : undefined;
  return body?.type === "message" && a?.contentType === "application/vnd.microsoft.card.adaptive" && a.content?.type === "AdaptiveCard"
    ? a.content
    : undefined;
};

export function startFakeTeams() {
  const posted: any[] = []; // the Adaptive Cards the channel received
  const fake = startFakeHttp((req) => {
    if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
    if (req.path === WORKFLOW_PATH) {
      if (req.query.get("sig") !== FAKE_SIG)
        return Response.json({ error: { code: "DirectApiAuthorizationRequired", message: "The request must be authenticated." } }, { status: 401 });
      const card = cardOf(req.body);
      if (!card) return Response.json({ error: { code: "InvalidRequestContent", message: "The request content is not valid: attachments are required." } }, { status: 400 });
      posted.push(card);
      return new Response(null, { status: 202 });
    }
    if (req.path === LEGACY_PATH) {
      const card = cardOf(req.body);
      if (!card && !req.body?.text) return new Response("Summary or Text is required.", { status: 400 });
      posted.push(card ?? req.body);
      return new Response("1", { status: 200 });
    }
    return Response.json({ error: { code: "WorkflowNotFound", message: "The workflow could not be found." } }, { status: 404 });
  });
  return Object.assign(fake, {
    posted,
    workflowUrl: `${fake.url}${WORKFLOW_PATH}?api-version=2016-06-01&sp=%2Ftriggers%2Fmanual%2Frun&sv=1.0&sig=${FAKE_SIG}`,
    legacyUrl: `${fake.url}${LEGACY_PATH}`,
  });
}

if (import.meta.main) {
  const fake = startFakeTeams();
  console.log(`fake Teams webhooks:\n  workflows: ${fake.workflowUrl}\n  legacy:    ${fake.legacyUrl}`);
}
