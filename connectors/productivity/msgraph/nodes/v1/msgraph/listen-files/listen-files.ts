// msgraph/listen-files@1: the source of a stream that runs a workflow for each new file in OneDrive or SharePoint, or each
// change of one, from the drive's delta. When Graph no longer keeps the place it was at, it goes through the drive once
// and takes what is newer than the last look.
import { drive, fail, graph, item, type GraphCtx, type Where } from "../lib/client.ts";
import { nowWindow, poll, unseen, type PollCtx, type Window } from "../lib/poll.ts";

type Input = Where & { folder?: string; on?: "created" | "changed"; everySeconds?: number };
type State = Window & { path: string; parent: string | null; again?: true }; // again: going through the whole drive

const LATE_MS = 60 * 60_000; // how late the change of a new file may come after its creation

const pathOf = (link: string) => {
  const url = new URL(link);
  return url.pathname + url.search;
};

export default async function execute(input: Input, ctx: GraphCtx & PollCtx): Promise<{ nextAt: number }> {
  const on = input.on ?? "created";
  const root = `${drive(ctx, input)}/root/delta`;
  const get = async (path: string) => (await graph(ctx, "GET", path)).body;
  return poll<State>(ctx, {
    of: ["msgraph-files", input.user ?? "", input.siteId ?? "", input.driveId ?? "", input.folder ?? "", on],
    everySeconds: input.everySeconds ?? 60,
    start: async () => {
      const window = nowWindow();
      const folder = input.folder === undefined ? null : await get(item(ctx, input, input.folder));
      if (folder && !folder.folder && !folder.root) throw fail("invalid_input", `${input.folder} is not a folder`);
      return { ...window, parent: folder && String(folder.id), path: pathOf((await get(`${root}?token=latest`))["@odata.deltaLink"]) };
    },
    restart: async (last) => ({ ...last, path: root, again: true }),
    look: async ({ path, parent, again, ...window }) => {
      const now = Date.now();
      const got = await get(path);
      const next = got["@odata.nextLink"];
      const files: any[] = got.value.filter((f: any) => f.file && !f.deleted && (!parent || f.parentReference?.id === parent));
      const made = unseen(window, files, (f) => ({ id: f.id, at: Date.parse(f.createdDateTime) }), next ? window.at : now, LATE_MS);
      const changed = again ? files.filter((f) => Date.parse(f.lastModifiedDateTime) >= window.at) : files;
      const messages = (on === "created" ? made.fresh : changed).map((f) => ({
        id: on === "created" ? String(f.id) : `${f.id}:${f.eTag ?? f.lastModifiedDateTime}`,
        value: {
          id: f.id, driveId: f.parentReference?.driveId ?? "", name: f.name ?? "", size: f.size ?? 0, mimeType: f.file.mimeType ?? "",
          url: f.webUrl ?? "", createdAt: f.createdDateTime ?? "", modifiedAt: f.lastModifiedDateTime ?? "",
        },
      }));
      const state = { ...(on === "created" ? made.window : { at: next ? window.at : now, seen: {} }), parent, path: pathOf(next ?? got["@odata.deltaLink"]) };
      return { messages, more: Boolean(next), state: again && next ? { ...state, again } : state };
    },
  });
}
