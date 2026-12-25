// opsgenie/close-alert@1: Closes an alert.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  alias?: string;
  id?: string;
  user?: string;
  source?: string;
  note?: string;
};
type Output = {
  requestId: string;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.alias === !input.id) throw fail("invalid_input", "give the alert's alias or its id, one of the two");
  const { data } = await call(ctx, "POST", `/v2/alerts/${encodeURIComponent((input.alias ?? input.id)!)}/close`, {
    query: { identifierType: input.alias ? "alias" : "id" },
    json: { user: input.user, source: input.source, note: input.note },
  });
  return { requestId: data?.requestId ?? "" };
}
