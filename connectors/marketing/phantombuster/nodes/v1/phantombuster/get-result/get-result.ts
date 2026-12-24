// phantombuster/get-result@1: Reads a finished run's result object.
import { call, type Ctx } from "../lib/client.ts";

type Input = { containerId: string };
type Output = { result: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/containers/fetch-result-object", { query: { id: input.containerId } });
  if (!data?.resultObject) return { result: null };
  try {
    return { result: JSON.parse(data.resultObject) };
  } catch {
    return { result: data.resultObject }; // plain text
  }
}
