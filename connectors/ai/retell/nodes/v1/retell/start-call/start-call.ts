// retell/start-call@1: Has an agent call a phone. A repeated step calls once.
import { call, type Ctx, onceKey } from "../lib/client.ts";

type Input = {
  from: string;
  to: string;
  agentId?: string;
  variables?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
};
type Output = { status: "started"; callId: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/v2/create-phone-call", {
    json: {
      idempotency_key: onceKey(ctx), from_number: input.from, to_number: input.to, override_agent_id: input.agentId, retell_llm_dynamic_variables: input.variables,
      metadata: input.metadata,
    },
  });
  return { status: "started", callId: data.call_id };
}
