// focusnfe/get@1: a note at Focus NFe by its ref (GET /v2/nfse/:ref or /v2/nfe/:ref): status, number, verification
// code or access key, the PDF and XML URLs, the rejection messages. Changes nothing.
import { type Ctx, fail, focus, type Kind, read } from "../lib/client.ts";

export default async function execute(input: { id: string; kind?: Kind }, ctx: Ctx) {
  const api = focus(ctx);
  const note = await read(api, input.kind ?? "nfse", input.id);
  if (!note) throw fail("not_found", `Focus NFe has no ${input.kind ?? "nfse"} with this ref`);
  return note;
}
