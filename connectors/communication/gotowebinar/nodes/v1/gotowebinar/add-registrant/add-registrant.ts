// gotowebinar/add-registrant@1: Signs somebody up for a webinar; GoTo e-mails them the link. An e-mail that is
// already in it is a conflict, so a repeat never signs up twice.
import { call, type Ctx, exact, path } from "../lib/client.ts";

type Input = {
  webinarKey: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  organization?: string;
  jobTitle?: string;
  source?: string;
};
type Output = { registrantKey: string; joinUrl: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { webinarKey, ...person } = input;
  const data = exact((await call(ctx, "POST", `${path(ctx, webinarKey)}/registrants`, { json: person, write: true })).bytes);
  return { registrantKey: String(data.registrantKey), joinUrl: data.joinUrl };
}
