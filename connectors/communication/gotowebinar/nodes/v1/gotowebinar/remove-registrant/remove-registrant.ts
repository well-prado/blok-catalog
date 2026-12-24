// gotowebinar/remove-registrant@1: Takes somebody off a webinar's list.
import { call, type Ctx, path } from "../lib/client.ts";

type Input = { webinarKey: string; registrantKey: string };
type Output = { status: "removed" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "DELETE", `${path(ctx, input.webinarKey)}/registrants/${encodeURIComponent(input.registrantKey)}`, { write: true });
  return { status: "removed" };
}
