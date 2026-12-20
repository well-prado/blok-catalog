// A fake Postmark POST /email on the shared fake-http kit, for this connector's tests.
// Run alone: bun fake/server.ts   (prints its URL and token: bind them as the postmark connection's apiBase and serverToken)
// Answers follow Postmark's shape: 200 {To, SubmittedAt, MessageID, ErrorCode: 0, Message: "OK"}, errors
// {ErrorCode, Message} with 401 (code 10) or 422.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "fake-postmark-server-token";
export const UNSIGNED_FROM = "nobody@unsigned.example"; // no sender signature: ErrorCode 400
export const INACTIVE_TO = "bounced@example.com"; // hard-bounced before: ErrorCode 406
export const STREAMS = ["outbound", "broadcast"];

const refuse = (status: number, ErrorCode: number, Message: string) => Response.json({ ErrorCode, Message }, { status });

export function startFakePostmark() {
  let next = 1;
  return startFakeHttp((req) => {
    if (req.method !== "POST" || req.path !== "/email") return refuse(404, 404, "Not Found");
    const token = req.headers.get("x-postmark-server-token");
    if (!token) return refuse(401, 10, "No Account or Server API tokens were supplied in the HTTP headers. Please add a header for either X-Postmark-Server-Token or X-Postmark-Account-Token.");
    if (token !== FAKE_TOKEN) return refuse(401, 10, "The Server API token you provided is not valid.");
    const b = req.body ?? {};
    if (!b.From || !b.To) return refuse(422, 300, "Invalid email request. Error parsing 'To'.");
    if (!b.HtmlBody && !b.TextBody) return refuse(422, 300, "Provide either email TextBody or HtmlBody or both.");
    if (String(b.From).includes(UNSIGNED_FROM))
      return refuse(422, 400, "The 'From' address you supplied is not a Sender Signature on your account or domain. Please add and confirm this address in order to be able to use it in the 'From' field of your messages.");
    if (b.MessageStream !== undefined && !STREAMS.includes(b.MessageStream))
      return refuse(422, 1235, `The message stream for the provided 'ID' was not found.`);
    if (String(b.To).includes(INACTIVE_TO))
      return refuse(422, 406, "You tried to send to recipient(s) that have been marked as inactive. Found inactive addresses: bounced@example.com. Inactive recipients are ones that have generated a hard bounce, a spam complaint, or a manual suppression.");
    return Response.json({
      To: b.To,
      SubmittedAt: "2026-12-20T10:00:00.0000000-05:00",
      MessageID: `b7bc2f4a-e38e-4336-af7d-${String(next++).padStart(12, "0")}`,
      ErrorCode: 0,
      Message: "OK",
    });
  });
}

if (import.meta.main) {
  const fake = startFakePostmark();
  console.log(`fake Postmark on ${fake.url}  (serverToken: ${FAKE_TOKEN})`);
}
