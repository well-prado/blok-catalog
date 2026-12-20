// focusnfe/cancel@1: cancels an authorized note at Focus NFe (DELETE /v2/nfse/:ref or /v2/nfe/:ref with the
// justificativa, 15 to 255 characters). Focus answers at once. A note already cancelled answers cancelled, so a retried
// step is safe; a step that has started before reads the note first.
import { cancelNote, type Ctx, type Kind } from "../lib/client.ts";

export default async function execute(input: { id: string; kind?: Kind; reason: string }, ctx: Ctx) {
  return cancelNote(ctx, input.kind ?? "nfse", input.id, input.reason);
}
