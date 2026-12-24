// github/get-repo@1: Reads a repository: its main branch, stars, open issues and visibility.
import { call, type Ctx, at } from "../lib/client.ts";

type Input = { owner: string; repo: string };
type Output = {
  fullName: string;
  description: string | null;
  private: boolean;
  archived: boolean;
  defaultBranch: string;
  language: string | null;
  topics: string[];
  stars: number;
  forks: number;
  openIssues: number;
  url: string;
  pushedAt: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", at(input));
  return {
    fullName: data.full_name, description: data.description ?? null, private: Boolean(data.private), archived: Boolean(data.archived),
    defaultBranch: data.default_branch, language: data.language ?? null, topics: data.topics ?? [], stars: data.stargazers_count, forks: data.forks_count,
    openIssues: data.open_issues_count, url: data.html_url, pushedAt: data.pushed_at ?? null,
  };
}
