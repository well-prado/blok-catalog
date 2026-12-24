// activecampaign/set-list-status@1: Subscribes a contact to a list, or unsubscribes it.
import { call, type Ctx } from "../lib/client.ts";

type Input = { contactId: string; listId: string; subscribed: boolean };
type Output = { updated: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", "/api/3/contactLists", { json: { contactList: { list: input.listId, contact: input.contactId, status: input.subscribed ? 1 : 2 } } });
  return { updated: true };
}
