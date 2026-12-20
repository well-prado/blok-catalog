// nfeio/get@1: an NFS-e at NFE.io by its id, or by external:<externalId> (what a maybe_sent issue answers): status,
// number, check code and, once issued, the PDF and XML addresses NFE.io redirects to. Changes nothing.
import { type Ctx, fail, nfeio, statusOf, toInvoice } from "../lib/client.ts";

export default async function execute(input: { id: string }, ctx: Ctx) {
  const api = nfeio(ctx);
  const inv = await api.read(input.id);
  if (!inv) throw fail("not_found", "NFE.io has no service invoice with this id");
  const status = statusOf(inv);
  if (status !== "authorized" && status !== "cancelled" && status !== "cancelling") return toInvoice(inv);
  const [pdfUrl, xmlUrl] = await Promise.all([api.document(String(inv.id), "pdf"), api.document(String(inv.id), "xml")]);
  return toInvoice(inv, { pdfUrl, xmlUrl });
}
