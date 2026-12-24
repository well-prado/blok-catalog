// mautic/add-to-segment@1: Puts a contact in a segment; one that is in it stays in it.
import { call, type Ctx } from "../lib/client.ts";

type Input = { segmentId: number; contactId: number };
type Output = { added: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/api/segments/${input.segmentId}/contact/${input.contactId}/add`);
  return { added: Boolean(data?.success) };
}
