// wise/create-quote@1: Locks a rate for 30 minutes and says the fee.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  profileId: string;
  source: string;
  target: string;
  sourceAmount?: number;
  targetAmount?: number;
  recipientId?: number;
};
type Output = {
  id: string;
  rate: number;
  sourceAmount: number | null;
  targetAmount: number | null;
  fee: number | null;
  expiresAt: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((input.sourceAmount === undefined) === (input.targetAmount === undefined)) throw fail("invalid_input", "give either sourceAmount or targetAmount");
  const { data } = await call(ctx, "POST", `/profiles/${encodeURIComponent(input.profileId)}/quotes`, {
    json: { sourceCurrency: input.source, targetCurrency: input.target, sourceAmount: input.sourceAmount, targetAmount: input.targetAmount, targetAccount: input.recipientId },
  });
  const option = (data.paymentOptions ?? []).find((p: any) => !p.disabled);
  return {
    id: data.id, rate: data.rate, sourceAmount: data.sourceAmount ?? option?.sourceAmount ?? null, targetAmount: data.targetAmount ?? option?.targetAmount ?? null,
    fee: option?.fee?.total ?? null, expiresAt: data.expirationTime ?? data.rateExpirationTime ?? null,
  };
}
