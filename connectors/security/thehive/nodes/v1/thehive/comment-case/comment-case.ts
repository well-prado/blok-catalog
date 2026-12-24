// thehive/comment-case@1: Comments on a case.
// TheHive takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { caseId: string; message: string };
type Output = { status: "created" | "maybe_created"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `/api/v1/case/${encodeURIComponent(input.caseId)}/comment`, { json: { message: input.message }, write: true });
  return { status: "created", id: data._id };
}
