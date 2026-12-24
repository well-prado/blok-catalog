// xero/upsert-contact@1: Creates a contact, or updates the one with the same name, number or id.
import { call, type Ctx, once } from "../lib/client.ts";

type Input = {
  name: string;
  contactId?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  accountNumber?: string;
};
type Output = { id: string; name: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/api.xro/2.0/Contacts", {
    headers: once(ctx),
    json: {
      Contacts: [{
        ContactID: input.contactId, Name: input.name, EmailAddress: input.email, FirstName: input.firstName, LastName: input.lastName,
        AccountNumber: input.accountNumber,
      }],
    },
  });
  return { id: data.Contacts[0].ContactID, name: data.Contacts[0].Name };
}
