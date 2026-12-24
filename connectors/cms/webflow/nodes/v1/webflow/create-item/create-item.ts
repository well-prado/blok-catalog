// webflow/create-item@1: Creates an item, staged for the site's next publish or live at once.
// Webflow takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, itemsPath } from "../lib/client.ts";

type Input = {
  collectionId: string;
  fields: Record<string, unknown>;
  live?: boolean;
  draft?: boolean;
  localeId?: string;
};
type Output = { status: "created" | "maybe_created"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `${itemsPath(input.collectionId)}${input.live ? "/live" : ""}`, {
    json: { fieldData: input.fields, isDraft: input.draft ?? false, isArchived: false, cmsLocaleId: input.localeId },
    write: true,
  });
  return { status: "created", id: data.id };
}
