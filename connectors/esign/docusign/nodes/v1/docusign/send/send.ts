// docusign/send@1 (implements esign/send@1): POST /envelopes with the document in documentBase64, the signers, and
// status "sent", in one call; DocuSign emails the signers. DocuSign takes no idempotency key, so the envelope carries
// ctx.stepKey in a hidden text custom field (blokStepKey). A step that has started before (ctx.stepStarts > 1) first
// lists the account's envelopes of the last 30 days with that custom field: one found is answered as it is, nothing
// sent twice; none found, it sends.
import { account, common, docusign, fail, type DocusignCtx, type Status } from "../lib/client.ts";

type Input = {
  document: { filename: string; contentBase64: string };
  signers: { name: string; email: string; phone?: string }[];
  name?: string;
  message?: string;
  expireAfterDays?: number;
};
type Output = { envelopeId: string; status: Status; providerStatus: string };

export const FIELD = "blokStepKey";
const LOOKBACK_MS = 30 * 24 * 3600 * 1000;

async function previous(ctx: DocusignCtx): Promise<Output | null> {
  const q = new URLSearchParams({ from_date: new Date(Date.now() - LOOKBACK_MS).toISOString(), custom_field: `${FIELD}=${ctx.stepKey}` });
  const list = await docusign(ctx, "GET", `/envelopes?${q}`);
  const e = (list?.envelopes ?? [])[0];
  return e?.envelopeId ? { envelopeId: e.envelopeId, status: common(String(e.status), e.voidedReason), providerStatus: String(e.status) } : null;
}

export default async function execute(input: Input, ctx: DocusignCtx): Promise<Output> {
  account(ctx);
  if (!input.signers?.length) throw fail("invalid_input", "signers needs at least one signer");
  const dot = input.document.filename.lastIndexOf(".");
  if (dot < 1) throw fail("invalid_input", "the filename needs an extension (contrato.pdf): DocuSign reads the type from it");
  if ((ctx.stepStarts ?? 1) > 1 && ctx.stepKey) {
    const found = await previous(ctx);
    if (found) return found;
  }

  const days = input.expireAfterDays;
  const made = await docusign(ctx, "POST", "/envelopes", {
    body: {
      emailSubject: input.name ?? `Please sign: ${input.document.filename}`.slice(0, 100),
      ...(input.message ? { emailBlurb: input.message } : {}),
      documents: [
        {
          documentId: "1",
          name: input.document.filename,
          fileExtension: input.document.filename.slice(dot + 1).toLowerCase(),
          documentBase64: input.document.contentBase64,
        },
      ],
      recipients: {
        signers: input.signers.map((s, i) => ({ recipientId: String(i + 1), routingOrder: "1", name: s.name, email: s.email })),
      },
      ...(ctx.stepKey ? { customFields: { textCustomFields: [{ name: FIELD, value: ctx.stepKey, show: "false", required: "false" }] } } : {}),
      ...(days ? { notification: { useAccountDefaults: "false", expirations: { expireEnabled: "true", expireAfter: String(days), expireWarn: "0" } } } : {}),
      status: "sent",
    },
    maybe: "; the envelope may have been sent: retry the step, it finds it by its step key",
  });
  if (typeof made?.envelopeId !== "string") throw fail("upstream_unavailable", "DocuSign answered without an envelopeId; retry the step");
  const providerStatus = String(made.status ?? "sent");
  return { envelopeId: made.envelopeId, status: common(providerStatus), providerStatus };
}
