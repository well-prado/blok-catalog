// nfeio/cancel@1: asks NFE.io to cancel an issued NFS-e (DELETE /v1/companies/:companyId/serviceinvoices/:id). NFE.io
// queues it: the answer is cancelling (poll nfeio/get@1) or cancelled. NFE.io v1 takes no justificativa, so `reason`
// is not sent. A step that has started before reads the invoice first and sends nothing when it is already cancelling
// or cancelled; a DELETE NFE.io refuses is answered by reading the invoice too.
import { type Ctx, fail, message, nfeio, ok, raise, statusOf } from "../lib/client.ts";

const answer = (inv: any) => {
  const status = statusOf(inv);
  return status === "cancelled" || status === "cancelling"
    ? { id: String(inv.id), status, providerStatus: inv.flowStatus ?? inv.status ?? null, xmlUrl: null, messages: [] as string[] }
    : null;
};

export default async function execute(input: { id: string; reason?: string }, ctx: Ctx) {
  const api = nfeio(ctx);
  let id = input.id;
  if (id.startsWith("external:") || (ctx.stepStarts ?? 1) > 1) {
    const inv = await api.read(id);
    if (!inv) throw fail("not_found", "NFE.io has no service invoice with this id");
    const done = answer(inv);
    if (done) return done;
    id = String(inv.id);
  }
  const r = await api.call("DELETE", `/${encodeURIComponent(id)}`);
  // Accepted: NFE.io queues the cancellation (202), answering the invoice or only a Location header.
  if (ok(r)) return answer({ ...r.body, id }) ?? { id, status: "cancelling" as const, providerStatus: r.body?.flowStatus ?? null, xmlUrl: null, messages: [] as string[] };
  if (r.status === 400 || r.status === 409 || r.status === 422) {
    const inv = await api.read(id);
    const done = inv && answer(inv);
    if (done) return done;
    throw fail("conflict", `NFE.io cannot cancel it now${inv ? ` (it is ${inv.flowStatus ?? inv.status})` : ""}: ${message(r)}`);
  }
  raise(r);
}
