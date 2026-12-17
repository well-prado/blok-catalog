// whatsapp-cloud/send-template@1: sends an approved message template through the WhatsApp Business Cloud API.
// The token comes only from the step's `whatsapp` connection. The Cloud API takes no idempotency key, so a step that has
// started before (ctx.stepStarts > 1: a crash or timeout after it began) sends nothing and answers maybe_sent.

type Input = { to: string; name: string; language: string; components?: object[] };
type Conn = { accessToken?: string; phoneNumberId?: string; apiBase?: string };
type Ctx = { stepStarts?: number | null; connections?: { whatsapp?: Conn } };
type Output = { status: "sent" | "maybe_sent"; to: string; waId?: string; messageId?: string };

const TIMEOUT_MS = 10_000;
// Graph codes Meta documents as throttling; they come with HTTP 400 as often as with 429.
const THROTTLED = new Set([4, 80007, 130429, 131048, 131056]);

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.whatsapp;
  if (!conn?.accessToken || !conn.phoneNumberId) throw new Error("the whatsapp connection needs accessToken and phoneNumberId");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", to: input.to };

  const out = await post(conn as Required<Conn>, {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: input.to,
    type: "template",
    template: { name: input.name, language: { code: input.language }, components: input.components },
  });
  return { status: "sent", to: input.to, waId: out.contacts?.[0]?.wa_id, messageId: out.messages?.[0]?.id };
}

async function post(conn: Required<Conn>, payload: object): Promise<any> {
  const base = (conn.apiBase ?? "https://graph.facebook.com/v27.0").replace(/\/+$/, "");
  let status: number;
  let text: string;
  try {
    const res = await fetch(`${base}/${encodeURIComponent(conn.phoneNumberId)}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${conn.accessToken}`, "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = res.status;
    text = await res.text();
  } catch (e: any) {
    throw fail("whatsapp_unreachable", `WhatsApp did not answer (${e?.code ?? e?.name}); the message may have been sent`);
  }
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {}
  if (status >= 200 && status < 300 && body && !body.error) return body;
  const err = body?.error;
  // Graph can quote a token it could not parse back ("Malformed access token ..."): never pass it on.
  const said = ([err?.message, err?.error_data?.details].filter((s) => typeof s === "string").join(": ") || `HTTP ${status}`)
    .split(conn.accessToken)
    .join("[token]");
  if (status === 429 || THROTTLED.has(err?.code)) throw fail("whatsapp_rate_limited", said);
  if (status >= 400 && status < 500) throw fail("whatsapp_refused", said);
  throw fail("whatsapp_unreachable", `${said}; the message may have been sent`);
}
