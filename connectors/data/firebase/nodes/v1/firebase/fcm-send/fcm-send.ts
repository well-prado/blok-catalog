// firebase/fcm-send@1: sends a push notification through Firebase Cloud Messaging (HTTP v1 messages:send) to one
// device token or a topic. The project and access token come only from the step's `firebase` connection. FCM takes
// no idempotency key, so a step that has started before (ctx.stepStarts > 1: a crash or timeout after it began) sends
// nothing and answers maybe_sent.

type Input = {
  token?: string;
  topic?: string;
  notification?: { title?: string; body?: string; image?: string };
  data?: Record<string, string>;
};
type Ctx = {
  stepStarts?: number | null;
  connections?: { firebase?: { projectId?: string; accessToken?: string; apiBase?: string } };
};
type Output = { status: "sent" | "maybe_sent"; messageId?: string };

const TIMEOUT_MS = 10_000;

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.firebase;
  if (!conn?.projectId || !conn.accessToken) throw new Error("the firebase connection needs its projectId and accessToken fields");
  if (!input.token === !input.topic) throw fail("firebase_refused", "give exactly one of token or topic; nothing was sent");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };

  const base = (conn.apiBase ?? "https://fcm.googleapis.com").replace(/\/+$/, "");
  const { token, topic, notification, data } = input;
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${base}/v1/projects/${encodeURIComponent(conn.projectId)}/messages:send`, {
      method: "POST",
      headers: { authorization: `Bearer ${conn.accessToken}`, "content-type": "application/json" },
      body: JSON.stringify({ message: { token, topic, notification, data } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await res.text();
  } catch (e: any) {
    throw fail("firebase_unreachable", `FCM did not answer (${e?.code ?? e?.name}); the message may have been sent`);
  }
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (res.status === 200 && typeof body?.name === "string") return { status: "sent", messageId: body.name };

  const fcmCode = body?.error?.details?.find((d: any) => d?.errorCode)?.errorCode;
  const said = `${body?.error ? `${body.error.status}: ${body.error.message}` : `HTTP ${res.status}`}${fcmCode ? ` (${fcmCode})` : ""}`;
  if (res.status === 404) throw fail("firebase_not_found", said); // UNREGISTERED: the app should forget this token
  if (res.status === 429) throw fail("firebase_rate_limited", `${said} (retry after ${res.headers.get("retry-after") ?? "?"} s)`);
  if (res.status >= 400 && res.status < 500) throw fail("firebase_refused", said);
  throw fail("firebase_unreachable", `${said}; the message may have been sent`);
}
