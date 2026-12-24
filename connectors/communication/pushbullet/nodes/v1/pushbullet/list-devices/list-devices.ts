// pushbullet/list-devices@1: Lists the devices a push can go to.
import { call, type Ctx } from "../lib/client.ts";

type Input = {  };
type Output = { devices: { id: string; name: string; icon: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/v2/devices", { query: { active: true } });
  return { devices: data.devices.filter((d: any) => d.active).map((d: any) => ({ id: d.iden, name: d.nickname ?? "", icon: d.icon ?? "" })) };
}
