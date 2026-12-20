// clicksign/status@1 (implements esign/status@1): GET /api/v3/envelopes/{id}, its status mapped to the common set.
import { clicksign, STATUS, token, type ClicksignCtx, type Status } from "../lib/client.ts";

type Output = { envelopeId: string; status: Status; providerStatus: string; name?: string; deadline?: string };

export default async function execute(input: { envelopeId: string }, ctx: ClicksignCtx): Promise<Output> {
  token(ctx);
  const got = await clicksign(ctx, "GET", `/api/v3/envelopes/${encodeURIComponent(input.envelopeId)}`);
  const a = got?.data?.attributes ?? {};
  const providerStatus = String(a.status ?? "");
  return {
    envelopeId: String(got?.data?.id ?? input.envelopeId),
    status: STATUS[providerStatus] ?? "sent",
    providerStatus,
    ...(typeof a.name === "string" ? { name: a.name } : {}),
    ...(typeof a.deadline_at === "string" ? { deadline: a.deadline_at } : {}),
  };
}
