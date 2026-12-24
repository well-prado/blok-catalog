// convertapi/start-conversion@1: Starts a long conversion and does not wait; get-conversion answers its files.
import { call, type Ctx, formOf, addFile } from "../lib/client.ts";
import { createHash, randomUUID } from "node:crypto";

type Input = {
  from: string;
  to: string;
  url?: string;
  filename?: string;
  contentBase64?: string;
  options?: Record<string, unknown>;
  webhookUrl?: string;
};
type Output = { status: "started" | "maybe_started"; jobId: string };

// 32 lowercase letters and digits, the same for the same step.
const jobIdOf = (ctx: Ctx) => createHash("sha256").update(ctx.stepKey ?? randomUUID()).digest("hex").slice(0, 32);

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_started", jobId: jobIdOf(ctx) };
  const form = addFile(formOf(input), input.from, input);
  form.append("StoreFile", "true");
  const { data } = await call(ctx, "POST", `/async/convert/${input.from}/to/${input.to}`, { query: { JobId: jobIdOf(ctx), WebHook: input.webhookUrl }, body: form, write: true });
  return { status: "started", jobId: data.JobId };
}
