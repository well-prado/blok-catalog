// A fake ZapSign API v1 (create a document from base64_pdf, read it) on the shared fake-http kit.
// Run alone: bun fake/server.ts   (prints its URL and token: bind them as the zapsign connection's apiBase and apiToken)
// Answers follow ZapSign's documented shapes: the document {token, open_id, status, name, signers: [{token, sign_url,
// status, name, email}], ...} and errors as {detail} or a field's list ({"signers": ["..."]}).
import { startFakeHttp } from "../../../../kit/fake-http";

export const FAKE_TOKEN = "fake-zapsign-api-token";

export function startFakeZapsign() {
  const docs = new Map<string, any>();
  let n = 0;
  const id = () => `5a1b2c3d-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  const fake = startFakeHttp((req) => {
    if (req.headers.get("authorization") !== `Bearer ${FAKE_TOKEN}`) return Response.json({ detail: "Token inválido" }, { status: 401 });
    if (req.method === "POST" && req.path === "/api/v1/docs/") {
      const b = req.body ?? {};
      if (!b.signers?.length || b.signers.some((s: any) => !s.name)) return Response.json({ signers: ["Este campo é obrigatório."] }, { status: 400 });
      if (!Buffer.from(String(b.base64_pdf ?? ""), "base64").toString("latin1").startsWith("%PDF")) {
        return Response.json({ detail: "Não foi possível ler o PDF enviado." }, { status: 400 });
      }
      const token = id();
      const doc = {
        sandbox: true,
        external_id: b.external_id ?? "",
        open_id: n,
        token,
        name: b.name,
        folder_path: "/",
        status: "pending",
        lang: b.lang ?? "pt-br",
        original_file: `https://zapsign.s3.amazonaws.com/fake/${token}.pdf`,
        signed_file: null,
        deleted: false,
        date_limit_to_sign: b.date_limit_to_sign ?? null,
        created_at: "2026-12-20T13:00:00.000000Z",
        last_update_at: "2026-12-20T13:00:00.000000Z",
        signers: b.signers.map((s: any) => {
          const t = id();
          return {
            external_id: "",
            token: t,
            sign_url: `https://app.zapsign.com.br/verificar/${t}`,
            status: "new",
            name: s.name,
            email: s.email ?? "",
            phone_country: s.phone_country ?? "55",
            phone_number: s.phone_number ?? "",
            times_viewed: 0,
            signed_at: null,
          };
        }),
      };
      docs.set(token, doc);
      return Response.json(doc);
    }
    const m = /^\/api\/v1\/docs\/([^/]+)\/$/.exec(req.path);
    if (req.method === "GET" && m) {
      const doc = docs.get(decodeURIComponent(m[1]!));
      return doc ? Response.json(doc) : Response.json({ detail: "Não encontrado." }, { status: 404 });
    }
    return Response.json({ detail: "Não encontrado." }, { status: 404 });
  });
  return { ...fake, docs };
}

if (import.meta.main) {
  const fake = startFakeZapsign();
  console.log(`fake ZapSign on ${fake.url}  (apiToken: ${FAKE_TOKEN})`);
}
