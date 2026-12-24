// resend/upsert-contact@1: Creates a contact, or changes the one with this email. Only what is given changes.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  email: string;
  firstName?: string;
  lastName?: string;
  unsubscribed?: boolean;
  properties?: Record<string, unknown>;
  segmentIds?: string[];
};
type Output = { contactId: string; created: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const contact = { first_name: input.firstName, last_name: input.lastName, unsubscribed: input.unsubscribed, properties: input.properties };
  try {
    const { data } = await call(ctx, "PATCH", `/contacts/${encodeURIComponent(input.email)}`, { json: contact });
    return { contactId: data.id, created: false };
  } catch (e: any) {
    if (e?.code !== "not_found") throw e;
  }
  const { data } = await call(ctx, "POST", "/contacts", { json: { email: input.email, ...contact, segments: input.segmentIds?.map((id) => ({ id })) } });
  return { contactId: data.id, created: true };
}
