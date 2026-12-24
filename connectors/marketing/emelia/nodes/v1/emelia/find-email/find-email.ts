// emelia/find-email@1: Starts a search for somebody's work e-mail: a credit, given back when nothing is found.
// Emelia takes no idempotency key, so a step that has started before does nothing and answers maybe_started.
import { call, type Ctx } from "../lib/client.ts";

type Input = { name: string; company: string; country: string; website?: string };
type Output = { status: "started" | "maybe_started"; jobId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_started" };
  const { data } = await call(ctx, "POST", "/tools/find/email", { json: { fullname: input.name, companyName: input.company, companyWebsite: input.website, country: input.country }, write: true });
  return { status: "started", jobId: data.jobId };
}
