// securityscorecard/create-portfolio@1: Makes a portfolio.
// SecurityScorecard takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { name: string; description?: string; privacy?: "private" | "shared" };
type Output = { status: "created" | "maybe_created"; portfolioId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/portfolios", { json: { name: input.name, description: input.description, privacy: input.privacy }, write: true });
  return { status: "created", portfolioId: data.id };
}
