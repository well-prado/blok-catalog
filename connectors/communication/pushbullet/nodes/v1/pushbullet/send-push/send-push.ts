// pushbullet/send-push@1: Pushbullet calls the guid mostly idempotent: a repeat answers the push it already has.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  body: string;
  title?: string;
  url?: string;
  email?: string;
  deviceId?: string;
  channelTag?: string;
  guid?: string;
};
type Output = { id: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/v2/pushes", {
    json: {
      type: input.url ? "link" : "note", title: input.title, body: input.body, url: input.url, email: input.email, device_iden: input.deviceId, channel_tag: input.channelTag,
      guid: input.guid ?? ctx.stepKey ?? undefined,
    },
  });
  return { id: data.iden };
}
