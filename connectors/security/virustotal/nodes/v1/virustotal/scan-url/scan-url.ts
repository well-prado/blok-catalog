// virustotal/scan-url@1: Has an address scanned; get-analysis answers the engines' verdicts. The address becomes
// public.
import { call, type Ctx } from "../lib/client.ts";

type Input = { url: string };
type Output = { analysisId: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/urls", { form: { url: input.url } });
  return { analysisId: data.data.id };
}
