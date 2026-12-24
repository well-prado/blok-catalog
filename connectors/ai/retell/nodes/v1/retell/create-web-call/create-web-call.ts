// retell/create-web-call@1: Opens a call for a browser, and answers the token its SDK joins with.
import { call, type Ctx } from "../lib/client.ts";

type Input = { agentId: string; variables?: Record<string, unknown>; metadata?: Record<string, unknown> };
type Output = { callId: string; accessToken: string; expiresAt: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/v3/create-web-call", {
    json: { agent_id: input.agentId, retell_llm_dynamic_variables: input.variables, metadata: input.metadata }, write: true,
  });
  return { callId: data.call_id, accessToken: data.access_token, expiresAt: data.expires_at ? new Date(data.expires_at).toISOString() : null };
}
