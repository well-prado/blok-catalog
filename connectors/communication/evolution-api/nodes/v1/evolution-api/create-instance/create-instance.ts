// evolution-api/create-instance@1: Creates an instance, for one more WhatsApp number; get-qr-code connects its
// phone.
import { call, type Ctx } from "../lib/client.ts";

type Input = { instance: string; ignoreGroups?: boolean; alwaysOnline?: boolean };
type Output = { instance: string; instanceId: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/instance/create", {
    json: { instanceName: input.instance, integration: "WHATSAPP-BAILEYS", qrcode: false, groupsIgnore: input.ignoreGroups, alwaysOnline: input.alwaysOnline },
  });
  return { instance: data.instance.instanceName, instanceId: data.instance.instanceId }; // its own token stays on the server
}
