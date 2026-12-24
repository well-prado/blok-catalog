// lambda/invoke@1: Calls a function and answers what it returned.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { function: string; payload?: unknown; qualifier?: string; background?: boolean; repeatable?: boolean };
type Output = { status: "done" | "queued" | "maybe_invoked"; result?: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.repeatable && (ctx.stepStarts ?? 1) > 1) return { status: "maybe_invoked" };
  const { data, headers } = await call(ctx, "POST", `/2015-03-31/functions/${encodeURIComponent(input.function)}/invocations`, {
    json: input.payload ?? {}, query: { Qualifier: input.qualifier }, headers: { "x-amz-invocation-type": input.background ? "Event" : "RequestResponse" }, write: !input.repeatable,
  });
  if (headers.get("x-amz-function-error")) throw fail("lambda_function_error", `${data?.errorType ?? "Error"}: ${data?.errorMessage ?? "the function failed"}`);
  return input.background ? { status: "queued" } : { status: "done", result: data };
}
