// google-drive/listen@1: the source of a stream that runs a workflow for each new file, or each change of one, from
// Drive's list of changes.
import { fileCall, fileOf, FIELDS, type DriveCtx } from "../lib/drive.ts";
import { nowWindow, poll, unseen, type PollCtx, type Window } from "../lib/poll.ts";

type Input = { folderId?: string; on?: "created" | "changed"; everySeconds?: number };
type State = Window & { page: string };

const FOLDER = "application/vnd.google-apps.folder";
const LATE_MS = 60 * 60_000; // how late the change of a new file may come after its creation

export default async function execute(input: Input, ctx: DriveCtx & PollCtx): Promise<{ nextAt: number }> {
  const on = input.on ?? "created";
  const changes = (path: string, query: Record<string, string>) => fileCall(ctx, "GET", path, query, undefined, "", "/drive/v3/changes");
  return poll<State>(ctx, {
    of: ["google-drive", input.folderId ?? "", on],
    everySeconds: input.everySeconds ?? 60,
    start: async () => ({ ...nowWindow(), page: String((await changes("/startPageToken", {})).startPageToken) }),
    look: async ({ page, ...window }) => {
      const now = Date.now();
      const fields = `nextPageToken,newStartPageToken,changes(removed,file(${FIELDS},createdTime,version))`;
      const got = await changes("", { pageToken: page, pageSize: "200", fields, includeItemsFromAllDrives: "true" });
      const files = (got.changes ?? []).filter((c: any) => !c.removed && c.file && !c.file.trashed).map((c: any) => c.file)
        .filter((f: any) => f.mimeType !== FOLDER && (!input.folderId || (f.parents ?? []).includes(input.folderId)));
      const more = Boolean(got.nextPageToken);
      const made = unseen(window, files, (f: any) => ({ id: f.id, at: Date.parse(f.createdTime) }), more ? window.at : now, LATE_MS);
      const messages = (on === "created" ? made.fresh : files).map((f: any) => ({
        id: on === "created" ? String(f.id) : `${f.id}:${f.version}`,
        value: { ...fileOf(f), createdTime: f.createdTime ?? "" },
      }));
      return { messages, more, state: { ...(on === "created" ? made.window : { at: now, seen: {} }), page: String(got.nextPageToken ?? got.newStartPageToken ?? page) } };
    },
  });
}
