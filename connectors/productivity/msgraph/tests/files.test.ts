// The msgraph nodes against the fake Microsoft Graph: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/files";
import listMessages from "../nodes/v1/msgraph/list-messages/list-messages";
import listMessagesContract from "../nodes/v1/msgraph/list-messages/list-messages.contract.json";
import getMessage from "../nodes/v1/msgraph/get-message/get-message";
import getMessageContract from "../nodes/v1/msgraph/get-message/get-message.contract.json";
import listFiles from "../nodes/v1/msgraph/list-files/list-files";
import listFilesContract from "../nodes/v1/msgraph/list-files/list-files.contract.json";
import downloadFile from "../nodes/v1/msgraph/download-file/download-file";
import downloadFileContract from "../nodes/v1/msgraph/download-file/download-file.contract.json";
import uploadFile from "../nodes/v1/msgraph/upload-file/upload-file";
import uploadFileContract from "../nodes/v1/msgraph/upload-file/upload-file.contract.json";
import readSheet from "../nodes/v1/msgraph/read-sheet/read-sheet";
import readSheetContract from "../nodes/v1/msgraph/read-sheet/read-sheet.contract.json";
import appendTableRows from "../nodes/v1/msgraph/append-table-rows/append-table-rows";
import appendTableRowsContract from "../nodes/v1/msgraph/append-table-rows/append-table-rows.contract.json";
import listItems from "../nodes/v1/msgraph/list-items/list-items";
import listItemsContract from "../nodes/v1/msgraph/list-items/list-items.contract.json";
import createListItem from "../nodes/v1/msgraph/create-list-item/create-list-item";
import createListItemContract from "../nodes/v1/msgraph/create-list-item/create-list-item.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-msgraph-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { msgraph: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("msgraph/list-messages@1", () => {
  const input = { user: "ana@contoso.com", unreadOnly: true };

  test("GET /v1.0/users/ana%40contoso.com/mailFolders/inbox/messages: what it sends and what it answers", async () => {
    const out = await listMessages(input as any, ctx());
    expect(out).toEqual({ messages: [ { id: "m1", subject: "Hi", from: "bob@example.com", receivedAt: "2026-12-01T00:00:00Z", preview: "Hello", read: false, hasAttachments: true } ], cursor: "/v1.0/users/ana%40contoso.com/mailFolders/inbox/messages?$skip=25" } as any);
    fits(out, listMessagesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1.0/users/ana%40contoso.com/mailFolders/inbox/messages");
    expect(Object.fromEntries(req.query)).toEqual({ $top: "25", $select: "id,subject,from,receivedDateTime,bodyPreview,isRead,hasAttachments", $orderby: "receivedDateTime desc", $filter: "receivedDateTime ge 1900-01-01T00:00:00Z and isRead eq false" });
  });

  test("the cursor brings the next page; one that is not Graph's is refused", async () => {
    const { cursor } = await listMessages(input, ctx());
    expect((await listMessages({ cursor: cursor! }, ctx())).cursor).toBeNull();
    expect((await failure(listMessages({ cursor: "@evil.example/" }, ctx()), listMessagesContract, conn)).code).toBe("invalid_input");
  });
});

describe("msgraph/get-message@1", () => {
  const input = { messageId: "m1", withFiles: true };

  test("GET /v1.0/me/messages/m1: what it sends and what it answers", async () => {
    const out = await getMessage(input as any, ctx());
    expect(out).toEqual({ id: "m1", subject: "Hi", from: "bob@example.com", to: [ "ana@contoso.com" ], cc: [], receivedAt: "2026-12-01T00:00:00Z", body: "<p>Hi</p>", bodyType: "html", attachments: [ { id: "a1", filename: "a.txt", contentType: "text/plain", size: 2, contentBase64: "aGk=" } ] } as any);
    fits(out, getMessageContract.output);
    const req = fake.requests[0]!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1.0/me/messages/m1");
  });
});

describe("msgraph/list-files@1", () => {
  const input = { folder: "/Relatórios 2026" };

  test("GET /v1.0/me/drive/root:/Relat%C3%B3rios%202026:/children: what it sends and what it answers", async () => {
    const out = await listFiles(input as any, ctx());
    expect(out).toEqual({ files: [ { id: "f1", name: "a.txt", type: "file", size: 2, url: "https://files/a.txt", modifiedAt: "2026-12-01T00:00:00Z" } ], cursor: null } as any);
    fits(out, listFilesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1.0/me/drive/root:/Relat%C3%B3rios%202026:/children");
    expect(Object.fromEntries(req.query)).toEqual({ $top: "100" });
  });

  test("a SharePoint site's library, from its root", async () => {
    expect((await listFiles({ siteId: "site1" }, ctx())).files[0]!.type).toBe("folder");
  });
});

describe("msgraph/download-file@1", () => {
  const input = { driveId: "d1", path: "/docs/a.txt" };

  test("GET /v1.0/drives/d1/root:/docs/a.txt:/content: what it sends and what it answers", async () => {
    const out = await downloadFile(input as any, ctx());
    expect(out).toEqual({ filename: "a.txt", contentType: "text/plain", size: 2, contentBase64: "aGk=" } as any);
    fits(out, downloadFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1.0/drives/d1/root:/docs/a.txt:/content");
  });
});

describe("msgraph/upload-file@1", () => {
  const input = { path: "docs/a.txt", contentBase64: "aGk=", contentType: "text/plain" };

  test("PUT /v1.0/me/drive/root:/docs/a.txt:/content: what it sends and what it answers", async () => {
    const out = await uploadFile(input as any, ctx());
    expect(out).toEqual({ id: "f1", name: "a.txt", size: 2, url: "https://files/a.txt" } as any);
    fits(out, uploadFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/v1.0/me/drive/root:/docs/a.txt:/content");
    expect(req.headers.get("content-type")).toBe("text/plain");
  });

  test("the bytes are the body", async () => {
    await uploadFile(input, ctx());
    expect(fake.requests[0]!.body).toBe("hi");
  });
});

describe("msgraph/read-sheet@1", () => {
  const input = { path: "crm.xlsx", sheet: "Leads", headers: true };

  test("GET /v1.0/me/drive/root:/crm.xlsx:/workbook/worksheets/Leads/usedRange(valuesOnly=true): what it sends and what it answers", async () => {
    const out = await readSheet(input as any, ctx());
    expect(out).toEqual({ address: "Leads!A1:B2", rows: [ [ "email", "score" ], [ "ana@example.com", 9 ] ], records: [ { email: "ana@example.com", score: 9 } ] } as any);
    fits(out, readSheetContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1.0/me/drive/root:/crm.xlsx:/workbook/worksheets/Leads/usedRange(valuesOnly=true)");
  });

  test("a range by its address", async () => {
    await readSheet({ ...input, range: "A1:B2" }, ctx());
    expect(decodeURIComponent(fake.requests[0]!.path)).toEndWith("/range(address='A1:B2')");
  });
});

describe("msgraph/append-table-rows@1", () => {
  const input = { path: "crm.xlsx", table: "Leads", rows: [ [ "bob@example.com", 5 ] ] };

  test("POST /v1.0/me/drive/root:/crm.xlsx:/workbook/tables/Leads/rows: what it sends and what it answers", async () => {
    const out = await appendTableRows(input as any, ctx());
    expect(out).toEqual({ status: "appended", added: 1 } as any);
    fits(out, appendTableRowsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1.0/me/drive/root:/crm.xlsx:/workbook/tables/Leads/rows");
    expect(req.body).toEqual({ values: [ [ "bob@example.com", 5 ] ] });
  });

  test("a step that has started before sends nothing: maybe_appended", async () => {
    const out = await appendTableRows(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_appended");
    fits(out, appendTableRowsContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("msgraph/list-items@1", () => {
  const input = { siteId: "site1", listId: "Tickets" };

  test("GET /v1.0/sites/site1/lists/Tickets/items: what it sends and what it answers", async () => {
    const out = await listItems(input as any, ctx());
    expect(out).toEqual({ items: [ { id: "1", url: "https://sp/1", fields: { Title: "Broken" } } ], cursor: null } as any);
    fits(out, listItemsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1.0/sites/site1/lists/Tickets/items");
    expect(Object.fromEntries(req.query)).toEqual({ $expand: "fields", $top: "100" });
  });
});

describe("msgraph/create-list-item@1", () => {
  const input = { siteId: "site1", listId: "Tickets", fields: { Title: "Broken" } };

  test("POST /v1.0/sites/site1/lists/Tickets/items: what it sends and what it answers", async () => {
    const out = await createListItem(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "2", url: "https://sp/2" } as any);
    fits(out, createListItemContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1.0/sites/site1/lists/Tickets/items");
    expect(req.body).toEqual({ fields: { Title: "Broken" } });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createListItem(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createListItemContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listMessages, { user: "ana@contoso.com", unreadOnly: true }, listMessagesContract, "/v1.0/users/ana%40contoso.com/mailFolders/inbox/messages"],
  [getMessage, { messageId: "m1", withFiles: true }, getMessageContract, "/v1.0/me/messages/m1"],
  [listFiles, { folder: "/Relatórios 2026" }, listFilesContract, "/v1.0/me/drive/root:/Relat%C3%B3rios%202026:/children"],
  [downloadFile, { driveId: "d1", path: "/docs/a.txt" }, downloadFileContract, "/v1.0/drives/d1/root:/docs/a.txt:/content"],
  [uploadFile, { path: "docs/a.txt", contentBase64: "aGk=", contentType: "text/plain" }, uploadFileContract, "/v1.0/me/drive/root:/docs/a.txt:/content"],
  [readSheet, { path: "crm.xlsx", sheet: "Leads", headers: true }, readSheetContract, "/v1.0/me/drive/root:/crm.xlsx:/workbook/worksheets/Leads/usedRange(valuesOnly=true)"],
  [appendTableRows, { path: "crm.xlsx", table: "Leads", rows: [ [ "bob@example.com", 5 ] ] }, appendTableRowsContract, "/v1.0/me/drive/root:/crm.xlsx:/workbook/tables/Leads/rows"],
  [listItems, { siteId: "site1", listId: "Tickets" }, listItemsContract, "/v1.0/sites/site1/lists/Tickets/items"],
  [createListItem, { siteId: "site1", listId: "Tickets", fields: { Title: "Broken" } }, createListItemContract, "/v1.0/sites/site1/lists/Tickets/items"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [409, "conflict"],
    [429, "rate_limited"],
    [503, "upstream_unavailable"],
  ])("HTTP %d: %s, in the service's words", async (status, code) => {
    fake.script({ path, status, body: refusal(status, "the reason given"), times: 2 });
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe(code);
    expect(e.message).toContain("the reason given");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { msgraph: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
