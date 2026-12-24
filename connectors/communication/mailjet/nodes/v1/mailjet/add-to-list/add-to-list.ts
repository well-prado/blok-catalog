// mailjet/add-to-list@1: Action addnoforce: a contact who unsubscribed from the list stays unsubscribed.
import { call, type Ctx } from "../lib/client.ts";

type Input = { listId: string; email: string; name?: string; properties?: Record<string, unknown> };
type Output = { contactId: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/v3/REST/contactslist/${encodeURIComponent(input.listId)}/managecontact`, {
    json: { Email: input.email, Name: input.name, Action: "addnoforce", Properties: input.properties },
  });
  return { contactId: String(data.Data[0].ContactID) };
}
