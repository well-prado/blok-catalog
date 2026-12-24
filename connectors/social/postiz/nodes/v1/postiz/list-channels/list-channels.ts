// postiz/list-channels@1: Lists the connected channels, whose ids create-post takes.
import { call, type Ctx } from "../lib/client.ts";

type Input = {  };
type Output = {
  channels: { channelId: string; provider: string; name: string; handle: string; disabled: boolean }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/integrations");
  return {
    channels: (Array.isArray(data) ? data : []).map((x: any) => ({
      channelId: x.id, provider: x.identifier, name: x.name ?? "", handle: x.profile ?? "", disabled: x.disabled === true,
    })),
  };
}
