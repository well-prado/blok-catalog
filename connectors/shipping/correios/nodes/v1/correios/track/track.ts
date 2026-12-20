// correios/track@1: the events of a Correios object (GET /srorastro/v1/objetos/{codigo}?resultado=T), newest first,
// and whether it was delivered. A read.
import { correios, type Ctx, fail, statusError } from "../lib/client.ts";

type Input = { code: string };
type Event = { code: string; type: string; description: string; detail?: string; at: string; city?: string; state?: string; unit?: string };
type Output = { code: string; delivered: boolean; expectedDate?: string; service?: string; events: Event[] };

const DELIVERED = new Set(["BDE", "BDI", "BDR"]); // with type 01: delivered

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const api = correios(ctx);
  const code = String(input.code ?? "").trim().toUpperCase();
  if (!/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(code)) throw fail("invalid_input", "code must be a Correios object code, like AA123456789BR");

  const res = await api.get(`/srorastro/v1/objetos/${code}?resultado=T`);
  if (res.status >= 300) throw statusError(res, "the tracking");
  const obj = res.body?.objetos?.[0];
  if (!obj) throw fail("upstream_unavailable", "Correios answered without the object");
  if (obj.mensagem) throw fail(/SRO-0?20|não encontrado/i.test(obj.mensagem) ? "not_found" : "invalid_input", String(obj.mensagem));

  const events: Event[] = (Array.isArray(obj.eventos) ? obj.eventos : []).map((e: any) => {
    const ev: Event = { code: String(e.codigo ?? ""), type: String(e.tipo ?? ""), description: String(e.descricao ?? ""), at: String(e.dtHrCriado ?? "") };
    if (e.detalhe) ev.detail = String(e.detalhe);
    const place = e.unidade?.endereco;
    if (place?.cidade) ev.city = String(place.cidade);
    if (place?.uf) ev.state = String(place.uf);
    if (e.unidade?.nome ?? e.unidade?.tipo) ev.unit = String(e.unidade.nome ?? e.unidade.tipo);
    return ev;
  });
  const out: Output = { code, delivered: events.some((e) => DELIVERED.has(e.code) && e.type === "01"), events };
  if (obj.dtPrevista) out.expectedDate = String(obj.dtPrevista);
  if (obj.tipoPostal?.categoria ?? obj.tipoPostal?.descricao) out.service = String(obj.tipoPostal.categoria ?? obj.tipoPostal.descricao);
  return out;
}
