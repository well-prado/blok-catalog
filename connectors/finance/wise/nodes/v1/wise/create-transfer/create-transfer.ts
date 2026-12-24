// wise/create-transfer@1: Sets up a transfer from a quote to a recipient: no money moves until somebody pays it. A
// retry answers the same transfer.
import { call, type Ctx, transactionId, transferOf } from "../lib/client.ts";

type Input = {
  quoteId: string;
  recipientId: number;
  reference?: string;
  details?: Record<string, unknown>;
  transactionId?: string;
};
type Output = {
  id: string;
  status: string;
  sourceCurrency: string;
  sourceAmount: number | null;
  targetCurrency: string;
  targetAmount: number | null;
  rate: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/transfers", {
    json: {
      targetAccount: input.recipientId, quoteUuid: input.quoteId, customerTransactionId: input.transactionId ?? transactionId(ctx), details: { ...input.details, reference: input.reference },
    },
  });
  return transferOf(data);
}
