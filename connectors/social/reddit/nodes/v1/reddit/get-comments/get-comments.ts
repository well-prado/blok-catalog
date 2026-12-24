// reddit/get-comments@1: Reads a post's comments, replies included, flattened in reading order.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  postId: string;
  sort?: "confidence" | "top" | "new" | "controversial" | "old" | "qa";
  limit?: number;
  depth?: number;
};
type Output = {
  comments: { id: string; parentId: string; author: string; text: string; score: number; depth: number; createdAt: number }[];
  more: number;
};

type Comment = Output["comments"][number];

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/comments/${encodeURIComponent(input.postId.replace(/^t3_/, ""))}`, {
    query: { sort: input.sort, limit: input.limit, depth: input.depth, raw_json: 1 },
  });
  const comments: Comment[] = [];
  let more = 0;
  const walk = (list: any, depth: number) => {
    for (const { kind, data: c } of list?.data?.children ?? []) {
      if (kind === "more") more += c.count;
      if (kind !== "t1") continue;
      comments.push({ id: c.name, parentId: c.parent_id, author: c.author, text: c.body, score: c.score, depth, createdAt: Math.trunc(c.created_utc) });
      walk(c.replies, depth + 1); // "" when there is none
    }
  };
  walk(data[1], 0);
  return { comments, more };
}
