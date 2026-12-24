// raindrop/save-bookmark@1: Saves a link.
// Raindrop.io takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, bookmarkOf } from "../lib/client.ts";

type Input = {
  url: string;
  title?: string;
  excerpt?: string;
  note?: string;
  tags?: string[];
  collectionId?: number;
  important?: boolean;
};
type Output = {
  status: "created" | "maybe_created";
  bookmark?: { id: string; url: string; title: string; excerpt: string; note: string; tags: string[]; type: string; collectionId: string; createdAt: string };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/raindrop", {
    json: {
      link: input.url, title: input.title, excerpt: input.excerpt, note: input.note, tags: input.tags, important: input.important,
      collection: input.collectionId === undefined ? undefined : { $id: input.collectionId }, pleaseParse: input.title === undefined ? {} : undefined,
    },
    write: true,
  });
  return { status: "created", bookmark: bookmarkOf(data.item) };
}
