// msgraph/create-contact@1: Adds a person to an Outlook address book.
// Microsoft Graph takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { graph, mailbox, type GraphCtx as Ctx } from "../lib/client.ts";

type Input = {
  user?: string;
  firstName: string;
  lastName?: string;
  emails?: string[];
  mobilePhone?: string;
  company?: string;
  jobTitle?: string;
  notes?: string;
};
type Output = { status: "created" | "maybe_created"; contactId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { body } = await graph(ctx, "POST", `${mailbox(ctx, input.user)}/contacts`, {
    body: {
      givenName: input.firstName, surname: input.lastName, displayName: [input.firstName, input.lastName].filter(Boolean).join(" "),
      emailAddresses: input.emails?.map((address) => ({ address })), mobilePhone: input.mobilePhone, companyName: input.company, jobTitle: input.jobTitle,
      personalNotes: input.notes,
    },
    maybe: "; the contact may have been created",
  });
  return { status: "created", contactId: body.id };
}
