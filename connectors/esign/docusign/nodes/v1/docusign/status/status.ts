// docusign/status@1 (implements esign/status@1): GET /envelopes/{envelopeId}, its status mapped to the common set.
import { account, common, docusign, type DocusignCtx, type Status } from "../lib/client.ts";

type Output = { envelopeId: string; status: Status; providerStatus: string; statusChangedAt?: string; completedAt?: string; voidedReason?: string };

export default async function execute(input: { envelopeId: string }, ctx: DocusignCtx): Promise<Output> {
  account(ctx);
  const e = await docusign(ctx, "GET", `/envelopes/${encodeURIComponent(input.envelopeId)}`);
  const providerStatus = String(e?.status ?? "");
  return {
    envelopeId: String(e?.envelopeId ?? input.envelopeId),
    status: common(providerStatus, e?.voidedReason),
    providerStatus,
    ...(typeof e?.statusChangedDateTime === "string" ? { statusChangedAt: e.statusChangedDateTime } : {}),
    ...(typeof e?.completedDateTime === "string" ? { completedAt: e.completedDateTime } : {}),
    ...(typeof e?.voidedReason === "string" ? { voidedReason: e.voidedReason } : {}),
  };
}
