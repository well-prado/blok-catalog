// hacker-news/get-comments@1: Reads a story's discussion, replies included, flattened in reading order.
import { call, type Ctx } from "../lib/client.ts";

type Input = { storyId: string; maxDepth?: number };
type Output = {
  title: string;
  comments: { id: string; author: string; html: string; depth: number; createdAt: number }[];
};

type Comment = Output["comments"][number];

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/items/${encodeURIComponent(input.storyId)}`);
  const comments: Comment[] = [];
  const walk = (list: any[], depth: number) => {
    if (depth > (input.maxDepth ?? Infinity)) return;
    for (const c of list) {
      if (c.text) comments.push({ id: String(c.id), author: c.author ?? "", html: c.text, depth, createdAt: c.created_at_i }); // a deleted one has no text
      walk(c.children ?? [], depth + 1);
    }
  };
  walk(data.children ?? [], 0);
  return { title: data.title ?? "", comments };
}
