// phantombuster/launch-agent@1: Puts an agent in the launch queue. Every launch spends the plan's execution time.
// PhantomBuster takes no idempotency key, so a step that has started before does nothing and answers maybe_launched.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  agentId: string;
  argument?: Record<string, unknown>;
  bonusArgument?: Record<string, unknown>;
  maxRunning?: number;
};
type Output = { status: "launched" | "maybe_launched"; containerId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_launched" };
  const { data } = await call(ctx, "POST", "/agents/launch", {
    json: { id: input.agentId, argument: input.argument, bonusArgument: input.bonusArgument, maxInstanceCount: input.maxRunning },
    write: true,
  });
  return { status: "launched", containerId: String(data.containerId) };
}
