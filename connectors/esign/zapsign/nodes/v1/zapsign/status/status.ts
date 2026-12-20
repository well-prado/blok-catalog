// zapsign/status@1 (implements esign/status@1): GET /api/v1/docs/{token}/, its status mapped to the common set:
// pending to sent (expired once date_limit_to_sign has passed), signed to signed, refused to declined, a deleted
// document to canceled.
import { STATUS, signersOf, token, zapsign, type SignerOut, type Status, type ZapsignCtx } from "../lib/client.ts";

type Output = { envelopeId: string; status: Status; providerStatus: string; signers: SignerOut[]; signedFileUrl?: string };

export default async function execute(input: { envelopeId: string }, ctx: ZapsignCtx): Promise<Output> {
  token(ctx);
  const doc = await zapsign(ctx, "GET", `/api/v1/docs/${encodeURIComponent(input.envelopeId)}/`);
  const providerStatus = String(doc?.status ?? "");
  let status: Status = STATUS[providerStatus] ?? "sent";
  const limit = Date.parse(doc?.date_limit_to_sign ?? "");
  if (status === "sent" && limit < Date.now()) status = "expired";
  if (doc?.deleted === true) status = "canceled";
  return {
    envelopeId: String(doc?.token ?? input.envelopeId),
    status,
    providerStatus,
    signers: signersOf(doc),
    ...(typeof doc?.signed_file === "string" && doc.signed_file ? { signedFileUrl: doc.signed_file } : {}),
  };
}
