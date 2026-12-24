// gotowebinar/list-registrants@1: Lists who signed up for a webinar.
import { call, type Ctx, exact, path } from "../lib/client.ts";

type Input = { webinarKey: string };
type Output = {
  registrants: { registrantKey: string; firstName: string; lastName: string; email: string; registrantStatus: string; registeredAt: string; joinUrl: string }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const data = exact((await call(ctx, "GET", `${path(ctx, input.webinarKey)}/registrants`)).bytes);
  const registrants = (Array.isArray(data) ? data : data.data).map((x: any) => ({
    registrantKey: String(x.registrantKey), firstName: x.firstName ?? "", lastName: x.lastName ?? "", email: x.email, registrantStatus: x.status, registeredAt: x.registrationDate, joinUrl: x.joinUrl ?? "",
  }));
  return { registrants };
}
