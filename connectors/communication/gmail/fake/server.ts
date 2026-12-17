// A fake Gmail API v1 (users.messages.send and users.messages.list) on the shared fake-http kit.
// Run alone: bun fake/server.ts   (prints its URL and token: bind them as the gmail connection's apiBase and accessToken)
// Answers follow the documented shapes: a Message {id, threadId, labelIds}, a ListMessagesResponse, and Google's
// {error: {code, message, errors: [{reason}], status}} on failure. The mailbox is the token's: users/me.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "ya29.fake-gmail-token";
export const NO_SCOPE_TOKEN = "ya29.fake-gmail-no-scope"; // a valid token without the gmail.send scope: 403

type Part = { type: string; text: string };
type Stored = { id: string; threadId: string; labelIds: string[]; headers: Record<string, string>; parts: Part[] };

const googleError = (code: number, status: string, reason: string, message: string) =>
  Response.json({ error: { code, message, errors: [{ message, domain: "global", reason }], status } }, { status: code });

const decodeWords = (v: string) =>
  v.replace(/=\?UTF-8\?B\?([^?]*)\?=/gi, (_, b64: string) => Buffer.from(b64, "base64").toString("utf8"));

function readEntity(entity: string): { headers: Record<string, string>; parts: Part[] } {
  const cut = entity.indexOf("\r\n\r\n");
  const head = cut < 0 ? entity : entity.slice(0, cut);
  const body = cut < 0 ? "" : entity.slice(cut + 4);
  const headers: Record<string, string> = {};
  for (const line of head.replace(/\r\n[ \t]+/g, " ").split("\r\n")) {
    const i = line.indexOf(":");
    if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = decodeWords(line.slice(i + 1).trim());
  }
  const type = headers["content-type"] ?? "text/plain";
  const boundary = /^multipart\/[^;]+;.*boundary="?([^";]+)"?/i.exec(type)?.[1];
  if (boundary)
    return { headers, parts: body.split(`--${boundary}`).slice(1, -1).flatMap((p) => readEntity(p.replace(/^\r\n/, "").replace(/\r\n$/, "")).parts) };
  const text = /base64/i.test(headers["content-transfer-encoding"] ?? "") ? Buffer.from(body, "base64").toString("utf8") : body;
  return { headers, parts: [{ type: type.split(";")[0]!.trim().toLowerCase(), text }] };
}

// An RFC 2822 message from the base64url `raw` the send call carries: its headers (lower-case names, encoded words
// decoded) and its text parts.
export const readMessage = (raw: string) => readEntity(Buffer.from(raw, "base64url").toString("utf8"));

const seed = (): Stored[] =>
  [
    { from: "ana@example.com", subject: "Invoice 42", text: "Your invoice is ready." },
    { from: "bruno@example.com", subject: "Lunch?", text: "Friday at noon." },
    { from: "ana@example.com", subject: "Welcome", text: "Glad to have you." },
  ].map((m, i) => ({
    id: `msg-${i + 1}`,
    threadId: `thread-${i + 1}`,
    labelIds: ["INBOX"],
    headers: { from: m.from, to: "me@example.com", subject: m.subject },
    parts: [{ type: "text/plain", text: m.text }],
  }));

// Gmail's search, cut down: from:, to: and subject: match a header; any other word matches headers or text.
function matches(m: Stored, q: string) {
  return q.split(/\s+/).filter(Boolean).every((term) => {
    const [, field, value] = /^(from|to|subject):(.+)$/i.exec(term) ?? [];
    const hay = field ? (m.headers[field.toLowerCase()] ?? "") : [...Object.values(m.headers), ...m.parts.map((p) => p.text)].join("\n");
    return hay.toLowerCase().includes((value ?? term).toLowerCase());
  });
}

const ADDRESS = /^(?:[^<>,]*<)?[^@\s<>,]+@[^@\s<>,]+\.[^@\s<>,]+>?$/;

export function startFakeGmail() {
  let mailbox = seed(); // newest first
  let nextId = 1;
  const http = startFakeHttp((req) => {
    const auth = req.headers.get("authorization");
    if (auth === `Bearer ${NO_SCOPE_TOKEN}`)
      return googleError(403, "PERMISSION_DENIED", "insufficientPermissions", "Request had insufficient authentication scopes.");
    if (auth !== `Bearer ${FAKE_TOKEN}`)
      return googleError(401, "UNAUTHENTICATED", "authError", "Request had invalid authentication credentials. Expected OAuth 2 access token, login cookie or other valid authentication credential.");

    if (req.method === "POST" && req.path === "/gmail/v1/users/me/messages/send") {
      const raw = req.body?.raw;
      if (typeof raw !== "string" || !raw) return googleError(400, "INVALID_ARGUMENT", "invalidArgument", "'raw' RFC822 payload message string or uploading message via /upload/* URL required");
      const { headers, parts } = readMessage(raw);
      const to = (headers.to ?? "").split(",").map((a) => a.trim());
      if (!to.every((a) => ADDRESS.test(a))) return googleError(400, "INVALID_ARGUMENT", "invalidArgument", "Invalid To header");
      const n = nextId++;
      const sent: Stored = { id: `sent-${n}`, threadId: `sent-thread-${n}`, labelIds: ["SENT"], headers: { from: "me@example.com", ...headers }, parts };
      mailbox.unshift(sent);
      return Response.json({ id: sent.id, threadId: sent.threadId, labelIds: sent.labelIds });
    }

    if (req.method === "GET" && req.path === "/gmail/v1/users/me/messages") {
      const size = Math.min(Number(req.query.get("maxResults") ?? 100), 500);
      const from = Number(req.query.get("pageToken") ?? 0);
      const found = mailbox.filter((m) => matches(m, req.query.get("q") ?? ""));
      const page = found.slice(from, from + size).map((m) => ({ id: m.id, threadId: m.threadId }));
      return Response.json({
        ...(page.length ? { messages: page } : {}),
        ...(from + size < found.length ? { nextPageToken: String(from + size) } : {}),
        resultSizeEstimate: found.length,
      });
    }
    return googleError(404, "NOT_FOUND", "notFound", "Not Found");
  });
  return {
    ...http,
    mailbox: () => mailbox,
    reset: () => {
      http.reset();
      mailbox = seed();
      nextId = 1;
    },
  };
}

if (import.meta.main) {
  const fake = startFakeGmail();
  console.log(`fake Gmail on ${fake.url}  (accessToken: ${FAKE_TOKEN})`);
}
