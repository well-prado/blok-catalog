// evolution-api/get-instance@1: Tells whether an instance is connected to its phone.
import { call, type Ctx } from "../lib/client.ts";

type Input = { instance: string };
type Output = { instance: string; connected: boolean; state: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/instance/connectionState/${encodeURIComponent(input.instance)}`);
  return { instance: data.instance.instanceName, connected: data.instance.state === "open", state: data.instance.state };
}
