// A fake Brevo API v3 (create/update contact, send transactional e-mail) on the shared fake-http kit, for this
// connector's tests. Run alone: bun fake/server.ts   (prints its URL and key: bind them as apiBase and apiKey)
// Answers follow Brevo's documented shapes: 201 {id}, 204, 201 {messageId}; errors {code, message}. The e-mail
// endpoint honours headers.idempotencyKey: the same key answers the first messageId and sends nothing more.
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_KEY = "fake-brevo-api-key";
export const LISTS = [2, 3];

const refuse = (status: number, code: string, message: string) => Response.json({ code, message }, { status });

export function startFakeBrevo() {
  const contacts = new Map<string, { id: number; listIds: number[]; attributes: Record<string, unknown> }>();
  const sent: any[] = [];
  const byKey = new Map<string, string>();
  let n = 0;
  const fake = startFakeHttp((req) => {
    if (req.headers.get("api-key") !== FAKE_KEY) return refuse(401, "unauthorized", "Key not found");
    const b = req.body ?? {};
    if (req.method === "POST" && req.path === "/v3/contacts") {
      if (!b.email) return refuse(400, "invalid_parameter", "email is missing");
      const unknown = (b.listIds ?? []).find((l: number) => !LISTS.includes(l));
      if (unknown !== undefined) return refuse(404, "document_not_found", `List ID ${unknown} does not exist`);
      const c = contacts.get(b.email);
      if (c) {
        if (!b.updateEnabled) return refuse(400, "duplicate_parameter", "Contact already exist");
        c.listIds = [...new Set([...c.listIds, ...(b.listIds ?? [])])];
        Object.assign(c.attributes, b.attributes ?? {});
        return new Response(null, { status: 204 });
      }
      const id = ++n;
      contacts.set(b.email, { id, listIds: b.listIds ?? [], attributes: b.attributes ?? {} });
      return Response.json({ id }, { status: 201 });
    }
    if (req.method === "POST" && req.path === "/v3/smtp/email") {
      if (!b.sender?.email) return refuse(400, "missing_parameter", "sender is missing");
      if (!b.to?.length) return refuse(400, "missing_parameter", "to is missing");
      if (!b.htmlContent && !b.textContent) return refuse(400, "missing_parameter", "htmlContent or textContent is missing");
      if (b.sender.email.endsWith("@unverified.example")) return refuse(400, "invalid_parameter", "Sender is not valid");
      const key = b.headers?.idempotencyKey;
      if (key && byKey.has(key)) return Response.json({ messageId: byKey.get(key) }, { status: 201 });
      const messageId = `<20261220120000.${String(++n).padStart(12, "0")}@smtp-relay.mailin.fr>`;
      sent.push(b);
      if (key) byKey.set(key, messageId);
      return Response.json({ messageId }, { status: 201 });
    }
    return refuse(404, "document_not_found", "Not found");
  });
  return {
    ...fake,
    contacts,
    sent,
    clear: () => {
      contacts.clear();
      sent.length = 0;
      byKey.clear();
      n = 0;
    },
  };
}

if (import.meta.main) {
  const fake = startFakeBrevo();
  console.log(`fake Brevo on ${fake.url}  (apiKey: ${FAKE_KEY})`);
}
