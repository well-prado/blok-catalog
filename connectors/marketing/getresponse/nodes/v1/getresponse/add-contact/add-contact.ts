// getresponse/add-contact@1: A list has an address once: a repeat is refused with conflict and adds nobody.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  email: string;
  campaignId: string;
  name?: string;
  dayOfCycle?: number;
  tagIds?: string[];
  customFields?: { id: string; values: string[] }[];
  ip?: string;
};
type Output = { queued: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", "/contacts", {
    json: {
      email: input.email, campaign: { campaignId: input.campaignId }, name: input.name, dayOfCycle: input.dayOfCycle === undefined ? undefined : String(input.dayOfCycle), ipAddress: input.ip,
      tags: input.tagIds?.map((tagId) => ({ tagId })), customFieldValues: input.customFields?.map((f) => ({ customFieldId: f.id, value: f.values })),
    },
  });
  return { queued: true };
}
