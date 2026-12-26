// google-sheets/listen@1 against a tab whose rows are typed, edited and deleted.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { startFakeHttp } from "../../../../kit/fake-http";
import { promises, startHost } from "../../../../kit/listen";
import contract from "../nodes/v1/google-sheets/listen/listen.contract.json";
import listNewRows from "../nodes/v1/google-sheets/list-new-rows/list-new-rows";
import listen from "../nodes/v1/google-sheets/listen/listen";

let rows: string[][] = [];
let grid = 1000;
const fake = startFakeHttp((req) => {
  const range = decodeURIComponent(req.path.split("/values/")[1]!);
  const row = /^'Leads'(?:!A(\d+):ZZZ)?$/.exec(range);
  if (range === "'Leads'!1:1") return Response.json({ values: rows.slice(0, 1) });
  if (!row) return Response.json({ error: { code: 400, message: `Unable to parse range: ${range}` } }, { status: 400 });
  const first = Number(row[1] ?? 1);
  if (first > grid) return Response.json({ error: { code: 400, message: `Range (Leads!A${first}:ZZZ) exceeds grid limits. Max rows: ${grid}, max columns: 26` } }, { status: 400 });
  const values = rows.slice(first - 1);
  return Response.json(values.length ? { range, values } : { range });
});
afterAll(() => fake.stop());
beforeEach(() => ((rows = [["Name", "Email"]]), (grid = 1000), fake.reset()));

let n = 0;
const type = (name = `n${++n}`) => void rows.push([name, `${name}@x.test`]);
const host = () => startHost(listen, { spreadsheetId: "abc", sheet: "Leads" }, { sheets: { accessToken: "fake-token", apiBase: fake.url } });
const names = (got: { value: any }[]) => got.map((m) => m.value.values.Name);

let h: ReturnType<typeof host>;
promises("google-sheets/listen", () => {
  h = host();
  // The ids count the rows it brought: the next one's.
  let next = 0;
  let from: string | undefined;
  return { fake, host: h, add: () => {
    type();
    const state = h.cursor?.state;
    if (state?.from !== from) [from, next] = [state.from, 0];
    return `${from}-${next++}`;
  } };
}, "/v4/spreadsheets/abc/values/*", contract);

test("the body: the row's number and its cells by column; blank rows are left out", async () => {
  const h = host();
  await h.look();
  rows.push(["ana", "a@x.test"], [], ["bob"]);
  expect((await h.look()).map((m) => m.value)).toEqual([
    { row: 2, values: { Name: "ana", Email: "a@x.test" } }, { row: 4, values: { Name: "bob", Email: "" } },
  ]);
});

test("rows deleted above: it goes on after the last one it saw, also in a row number it had before", async () => {
  const h = host();
  ["a", "b", "c"].forEach(type);
  await h.look();
  type("d");
  await h.look();
  rows.splice(1, 2); // a and b
  type("e");
  type("f");
  expect(names(await h.look())).toEqual(["e", "f"]);
  type("g");
  expect(names(await h.look())).toEqual(["g"]);
});

test("the last row edited is not new, and the last row deleted loses nothing after it", async () => {
  const h = host();
  ["a", "b"].forEach(type);
  await h.look();
  rows[2] = ["b2", "x"];
  type("c");
  expect(names(await h.look())).toEqual(["c"]);
  rows.pop();
  expect(await h.look()).toEqual([]);
  type("d");
  expect(names(await h.look())).toEqual(["d"]);
});

test("a tab cut shorter than the last row, and an empty tab", async () => {
  const h = host();
  ["a", "b", "c"].forEach(type);
  await h.look();
  rows.length = grid = 2;
  expect(await h.look()).toEqual([]);
  rows = [];
  expect(await h.look()).toEqual([]);
  rows = [["Name", "Email"]];
  type("z");
  expect(names(await h.look())).toEqual(["z"]);
});

test("list-new-rows@1: a tab with no room below the last row has no new row", async () => {
  type("a");
  grid = 2;
  const ctx = { connections: { sheets: { accessToken: "fake-token", apiBase: fake.url } } };
  expect(await listNewRows({ spreadsheetId: "abc", sheet: "Leads", lastRow: 2 }, ctx)).toEqual({ rows: [], lastRow: 2 });
});
