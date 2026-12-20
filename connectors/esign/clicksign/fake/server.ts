// A fake Clicksign API v3 (envelopes, documents, signers, requirements) on the shared fake-http kit, plus a signer for
// Clicksign webhooks. Run alone: bun fake/server.ts   (prints its URL and token: bind them as apiBase and accessToken)
// Answers follow Clicksign's JSON:API shapes: {data: {id, type, attributes, relationships?}} and
// {errors: [{status, title, detail, source?: {pointer}}]}.
import { createHmac } from "node:crypto";
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "fake-clicksign-access-token";
export const WEBHOOK_SECRET = "fake-clicksign-hmac-secret";
export const sign = (body: string, secret = WEBHOOK_SECRET) => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

type Envelope = { id: string; attributes: any; documents: any[]; signers: any[]; requirements: any[] };

const refuse = (status: number, title: string, detail: string, pointer?: string) =>
  Response.json({ errors: [{ status: String(status), title, detail, ...(pointer ? { source: { pointer } } : {}) }] }, { status });
const resource = (type: string, id: string, attributes: unknown) => ({ data: { id, type, links: { self: `/api/v3/${type}/${id}` }, attributes } });

export function startFakeClicksign() {
  const envelopes = new Map<string, Envelope>();
  let n = 0;
  const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  const fake = startFakeHttp((req) => {
    if (req.headers.get("authorization") !== FAKE_TOKEN) return refuse(401, "Unauthorized", "Access Token inválido");
    const parts = req.path.split("/"); // ["", "api", "v3", "envelopes", id?, sub?]
    if (parts[1] !== "api" || parts[2] !== "v3" || parts[3] !== "envelopes") return refuse(404, "Not Found", "Recurso não encontrado");
    const attrs = req.body?.data?.attributes ?? {};

    if (parts.length === 4 && req.method === "GET") {
      const name = req.query.get("filter[name]");
      const list = [...envelopes.values()].filter((e) => !name || e.attributes.name === name).reverse();
      return Response.json({ data: list.map((e) => resource("envelopes", e.id, e.attributes).data), meta: { record_count: list.length } });
    }
    if (parts.length === 4 && req.method === "POST") {
      if (!attrs.name) return refuse(422, "Unprocessable Entity", "Nome não pode ficar em branco", "/data/attributes/name");
      const e: Envelope = {
        id: uuid(),
        attributes: { name: attrs.name, status: "draft", locale: attrs.locale ?? "pt-BR", auto_close: attrs.auto_close ?? true, deadline_at: attrs.deadline_at ?? "2027-01-19T00:00:00.000-03:00", metadata: attrs.metadata ?? {}, created: "2026-12-20T10:00:00.000-03:00" },
        documents: [],
        signers: [],
        requirements: [],
      };
      envelopes.set(e.id, e);
      return Response.json(resource("envelopes", e.id, e.attributes), { status: 201 });
    }
    const e = envelopes.get(parts[4] ?? "");
    if (!e) return refuse(404, "Not Found", "Envelope não encontrado");
    if (parts.length === 5) {
      if (req.method === "GET") return Response.json(resource("envelopes", e.id, e.attributes));
      if (req.method === "DELETE") {
        if (e.attributes.status !== "draft") return refuse(422, "Unprocessable Entity", "Apenas envelopes em rascunho podem ser excluídos");
        envelopes.delete(e.id);
        return new Response(null, { status: 204 });
      }
      if (req.method === "PATCH") {
        if (attrs.status === "running") {
          if (!e.documents.length) return refuse(422, "Unprocessable Entity", "Envelope sem documentos");
          if (!e.signers.length || e.signers.some((s) => !e.requirements.some((r) => r.signer === s.id && r.attributes.action === "provide_evidence"))) {
            return refuse(422, "Unprocessable Entity", "Todo signatário precisa de um requisito de autenticação");
          }
        }
        Object.assign(e.attributes, attrs);
        return Response.json(resource("envelopes", e.id, e.attributes));
      }
    }
    if (req.method !== "POST" || parts.length !== 6) return refuse(404, "Not Found", "Recurso não encontrado");
    if (e.attributes.status !== "draft") return refuse(422, "Unprocessable Entity", "O envelope não está em rascunho");
    if (parts[5] === "documents") {
      if (!/^data:[^;]+;base64,.+/.test(attrs.content_base64 ?? "")) return refuse(422, "Unprocessable Entity", "content_base64 inválido", "/data/attributes/content_base64");
      const d = { id: uuid(), attributes: { filename: attrs.filename, status: "draft" } };
      e.documents.push(d);
      return Response.json(resource("documents", d.id, d.attributes), { status: 201 });
    }
    if (parts[5] === "signers") {
      if (!/^[^@\s]+@[^@\s]+$/.test(attrs.email ?? "")) return refuse(422, "Unprocessable Entity", "Email não é válido", "/data/attributes/email");
      const s = { id: uuid(), attributes: { ...attrs } };
      e.signers.push(s);
      return Response.json(resource("signers", s.id, s.attributes), { status: 201 });
    }
    if (parts[5] === "requirements") {
      const rel = req.body?.data?.relationships ?? {};
      const r = { id: uuid(), attributes: attrs, document: rel.document?.data?.id, signer: rel.signer?.data?.id };
      if (!e.documents.some((d) => d.id === r.document) || !e.signers.some((s) => s.id === r.signer)) return refuse(422, "Unprocessable Entity", "Documento ou signatário inválido");
      e.requirements.push(r);
      return Response.json(resource("requirements", r.id, r.attributes), { status: 201 });
    }
    return refuse(404, "Not Found", "Recurso não encontrado");
  });
  return { ...fake, envelopes };
}

if (import.meta.main) {
  const fake = startFakeClicksign();
  console.log(`fake Clicksign on ${fake.url}  (accessToken: ${FAKE_TOKEN}, webhook secret: ${WEBHOOK_SECRET})`);
}
