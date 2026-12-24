// mailchimp/send-campaign@1: Sends a campaign. Mailchimp refuses to send one twice, so a step that starts again
// sends nothing more; a test may repeat.
import { call, type Ctx } from "../lib/client.ts";

type Input = { campaignId: string; at?: string; testTo?: string[] };
type Output = { status: "sent" | "scheduled" | "test_sent" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const actions = `/3.0/campaigns/${encodeURIComponent(input.campaignId)}/actions`;
  if (input.testTo) {
    await call(ctx, "POST", `${actions}/test`, { json: { test_emails: input.testTo, send_type: "html" } });
    return { status: "test_sent" };
  }
  if (input.at) {
    await call(ctx, "POST", `${actions}/schedule`, { json: { schedule_time: input.at } });
    return { status: "scheduled" };
  }
  await call(ctx, "POST", `${actions}/send`);
  return { status: "sent" };
}
