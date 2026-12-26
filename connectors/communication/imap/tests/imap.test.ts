// The imap nodes against GreenMail, a real IMAP server, in Docker (fake/server.ts): one test per promised behaviour.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ImapFlow } from "imapflow";
import { PASSWORD, startImap } from "../fake/server";
import getContract from "../nodes/v1/imap/get-message/get-message.contract.json";
import listContract from "../nodes/v1/imap/list-messages/list-messages.contract.json";
import listenContract from "../nodes/v1/imap/listen/listen.contract.json";
import moveContract from "../nodes/v1/imap/move-message/move-message.contract.json";
import getMessage from "../nodes/v1/imap/get-message/get-message";
import listMessages from "../nodes/v1/imap/list-messages/list-messages";
import listen from "../nodes/v1/imap/listen/listen";
import moveMessage from "../nodes/v1/imap/move-message/move-message";
import setFlags from "../nodes/v1/imap/set-flags/set-flags";

let server: Awaited<ReturnType<typeof startImap>>;
let admin: ImapFlow;
beforeAll(async () => {
  server = await startImap();
  admin = await server.open();
}, 90_000);
afterAll(() => (admin?.close(), server?.stop()));

const ctx = (over: object = {}, conn: object = {}) => ({ stepKey: "run_1:mail", stepStarts: 1, connections: { imap: { ...server.conn, ...conn } }, ...over });
const mail = (n: number, extra = "", body = "hello") =>
  Buffer.from(`From: Ana Lima <ana@x.test>\r\nTo: bob@x.test\r\nSubject: =?UTF-8?Q?Ol=C3=A1_${n}?=\r\nMessage-ID: <m${n}@x.test>\r\nDate: Thu, 01 Jan 2026 10:00:0${n} +0000\r\n${extra}\r\n${body}\r\n`);
let boxes = 0;
async function box(...mails: Buffer[]) {
  const mailbox = `Box${++boxes}`;
  await admin.mailboxCreate(mailbox);
  for (const m of mails) await admin.append(mailbox, m);
  return mailbox;
}
async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(e.message).not.toContain(PASSWORD);
  return e as Error & { code: string };
}

describe("imap/list-messages@1", () => {
  test("lists headers, and afterUid gets only what is new", async () => {
    const mailbox = await box(mail(1), mail(2));
    const first = await listMessages({ mailbox }, ctx());
    expect(first).toMatchObject({ lastUid: 2, more: false });
    expect(first.messages[0]).toMatchObject({
      uid: 1, messageId: "<m1@x.test>", subject: "Olá 1", from: [{ name: "Ana Lima", address: "ana@x.test" }], to: [{ name: "", address: "bob@x.test" }],
      date: "2026-01-01T10:00:01.000Z", flags: [],
    });
    const none = await listMessages({ mailbox, afterUid: 2, uidValidity: first.uidValidity }, ctx());
    expect(none).toEqual({ messages: [], uidValidity: first.uidValidity, lastUid: 2, more: false });
    await admin.append(mailbox, mail(3));
    expect((await listMessages({ mailbox, afterUid: 2 }, ctx())).messages.map((m) => m.uid)).toEqual([3]);
  });

  test("limit takes the oldest, newest the last ones", async () => {
    const mailbox = await box(mail(1), mail(2), mail(3));
    expect(await listMessages({ mailbox, limit: 2 }, ctx())).toMatchObject({ messages: [{ uid: 1 }, { uid: 2 }], lastUid: 2, more: true });
    expect(await listMessages({ mailbox, limit: 2, newest: true }, ctx())).toMatchObject({ messages: [{ uid: 2 }, { uid: 3 }], more: true });
  });

  test("filters", async () => {
    const mailbox = await box(mail(1, "", "invoice 42"), mail(2));
    await admin.mailboxOpen(mailbox);
    await admin.messageFlagsAdd("2", ["\\Seen"], { uid: true });
    await admin.mailboxClose();
    const uids = async (filter: object) => (await listMessages({ mailbox, ...filter }, ctx())).messages.map((m) => m.uid);
    expect(await uids({ unseen: true })).toEqual([1]);
    expect(await uids({ text: "invoice" })).toEqual([1]);
    expect(await uids({ from: "ana@x.test" })).toEqual([1, 2]);
    expect(await uids({ from: "nobody@x.test" })).toEqual([]);
    expect(await uids({ since: "2100-01-01" })).toEqual([]);
  });

  test("an empty mailbox", async () => {
    expect(await listMessages({ mailbox: await box() }, ctx())).toMatchObject({ messages: [], lastUid: 0, more: false });
  });

  test("refusals: a missing mailbox, a renumbered one, a wrong password, no server", async () => {
    const code = async (input: object, conn = {}) => (await failure(listMessages(input, ctx({}, conn)), listContract)).code;
    expect(await code({ mailbox: "Nope" })).toBe("not_found");
    expect(await code({ uidValidity: "1" })).toBe("conflict");
    expect(await code({}, { password: "wrong-one" })).toBe("unauthorized");
    expect(await code({}, { port: 9 })).toBe("upstream_unavailable");
    const e: any = await listMessages({}, ctx({}, { security: "starttls" })).catch((e) => e);
    expect(e.code).toBeUndefined(); // a server that offers no STARTTLS never gets the password in the clear
    expect(e.message).toContain("STARTTLS");
  });
});

describe("imap/listen@1", () => {
  // The host's side: what is stored and the cursor go together, and an id it has is left out.
  function host(mailbox: string) {
    const h = { stored: [] as { id: string; value: any }[], cursor: null as any, warned: [] as string[], lose: false, call: (listenMs: number, conn: object = {}) =>
      listen({ mailbox }, {
        ...ctx({}, conn), listenMs, cursor: h.cursor, log: { warn: (m) => void h.warned.push(m) },
        deliver: async (messages, cursor) => {
          if (h.lose && messages.length) throw new Error("the database went away");
          h.stored.push(...messages.filter((m) => !h.stored.some((s) => s.id === m.id)));
          h.cursor = cursor ?? h.cursor;
          return messages.length;
        },
      }) };
    return h;
  }
  const until = async (check: () => boolean) => {
    for (let i = 0; i < 100 && !check(); i++) await Bun.sleep(50);
    expect(check()).toBe(true);
  };

  test("starts from now, brings each message at once, and what came while nobody listened", async () => {
    const mailbox = await box(mail(1));
    const h = host(mailbox);
    await h.call(0);
    expect(h.stored).toEqual([]);
    const listening = h.call(8_000);
    await Bun.sleep(1_000);
    await admin.append(mailbox, mail(2));
    await until(() => h.stored.length === 1);
    await admin.append(mailbox, mail(3));
    await until(() => h.stored.length === 2);
    await listening;
    expect(h.stored[0]).toMatchObject({ id: `${mailbox}:${h.cursor.uidValidity}:2`, value: { uid: 2, mailbox, subject: "Olá 2", messageId: "<m2@x.test>" } });
    await admin.append(mailbox, mail(4));
    await h.call(0);
    expect(h.stored.map((m) => m.value.uid)).toEqual([2, 3, 4]);
    expect((await listMessages({ mailbox, unseen: true }, ctx())).messages).toHaveLength(4);
  }, 30_000);

  test("what could not be stored comes again, and a renumbered mailbox starts from now", async () => {
    const mailbox = await box();
    const h = host(mailbox);
    await h.call(0);
    await admin.append(mailbox, mail(1));
    h.lose = true;
    expect(await h.call(0).catch((e) => e.message)).toBe("the database went away");
    h.lose = false;
    await h.call(0);
    expect(h.stored.map((m) => m.value.uid)).toEqual([1]);
    h.cursor = { ...h.cursor, uidValidity: "1", lastUid: 0 };
    await h.call(0);
    expect([h.stored.length, h.warned.length]).toEqual([1, 1]);
  });

  test("refusals: a missing mailbox, a wrong password, no server", async () => {
    const code = async (h: ReturnType<typeof host>, conn = {}) => (await failure(h.call(0, conn), listenContract)).code;
    expect(await code(host("Nope"))).toBe("not_found");
    expect(await code(host("INBOX"), { password: "wrong-one" })).toBe("unauthorized");
    expect(await code(host("INBOX"), { port: 9 })).toBe("upstream_unavailable");
  });
});

describe("imap/get-message@1", () => {
  const parts = 'Cc: "Caio" <c@x.test>\r\nIn-Reply-To: <m0@x.test>\r\nReferences: <a@x.test> <m0@x.test>\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=B\r\n';
  const body = (attachment: string) =>
    `--B\r\nContent-Type: multipart/alternative; boundary=C\r\n\r\n--C\r\nContent-Type: text/plain\r\n\r\nplain\r\n--C\r\nContent-Type: text/html\r\n\r\n<b>rich</b>\r\n--C--\r\n--B\r\nContent-Type: application/pdf; name=a.pdf\r\nContent-Disposition: attachment; filename=a.pdf\r\nContent-Transfer-Encoding: base64\r\n\r\n${attachment}\r\n--B--`;

  test("text, html, people and attachments; it stays unseen", async () => {
    const mailbox = await box(mail(1, parts, body("aGk=")));
    const out = await getMessage({ uid: 1, mailbox, attachments: true }, ctx());
    expect(out).toMatchObject({
      messageId: "<m1@x.test>", inReplyTo: "<m0@x.test>", references: ["<a@x.test>", "<m0@x.test>"], subject: "Olá 1", cc: [{ name: "Caio", address: "c@x.test" }],
      attachments: [{ filename: "a.pdf", contentType: "application/pdf", size: 2, contentId: null, contentBase64: "aGk=" }],
    });
    expect(out.text.trim()).toBe("plain");
    expect(out.html!.trim()).toBe("<b>rich</b>");
    expect((await getMessage({ uid: 1, mailbox }, ctx())).attachments[0]).not.toHaveProperty("contentBase64");
    expect((await listMessages({ mailbox, unseen: true }, ctx())).messages).toHaveLength(1);
  });

  test("no such message; attachments over 5 MB", async () => {
    const mailbox = await box(mail(1, parts, body(Buffer.alloc(6_000_000).toString("base64").replace(/.{76}/g, "$&\r\n"))));
    expect((await failure(getMessage({ uid: 99, mailbox }, ctx()), getContract)).code).toBe("not_found");
    expect((await failure(getMessage({ uid: 1, mailbox, attachments: true }, ctx()), getContract)).code).toBe("imap_too_large");
    expect((await getMessage({ uid: 1, mailbox }, ctx())).attachments[0]!.size).toBe(6_000_000);
  }, 20_000);
});

describe("imap/set-flags@1", () => {
  test("puts marks on and off, twice with the same result", async () => {
    const mailbox = await box(mail(1));
    const step = { uid: 1, mailbox, seen: true, flagged: true };
    expect((await setFlags(step, ctx())).flags.sort()).toEqual(["\\Flagged", "\\Seen"]);
    expect((await setFlags(step, ctx({ stepStarts: 2 }))).flags.sort()).toEqual(["\\Flagged", "\\Seen"]);
    expect((await setFlags({ uid: 1, mailbox, seen: false }, ctx())).flags).toEqual(["\\Flagged"]);
  });

  test("a message that is not there: not_found, though the server says OK", async () => {
    expect((await failure(setFlags({ uid: 9, mailbox: await box(), seen: true }, ctx()), moveContract)).code).toBe("not_found");
  });
});

describe("imap/move-message@1", () => {
  test("moves; a replay says maybe_moved; a first start with nothing there is not_found", async () => {
    const [mailbox, to] = [await box(mail(1)), await box()];
    expect((await moveMessage({ uid: 1, mailbox, to }, ctx())).status).toBe("moved");
    expect((await listMessages({ mailbox: to }, ctx())).messages).toHaveLength(1);
    expect(await moveMessage({ uid: 1, mailbox, to }, ctx({ stepStarts: 2 }))).toEqual({ status: "maybe_moved" });
    expect((await failure(moveMessage({ uid: 1, mailbox, to }, ctx()), moveContract)).code).toBe("not_found");
  });

  test("a mailbox that does not exist: not_found, and the message stays", async () => {
    const mailbox = await box(mail(1));
    expect((await failure(moveMessage({ uid: 1, mailbox, to: "Nowhere" }, ctx()), moveContract)).message).toContain("Nowhere");
    expect((await listMessages({ mailbox }, ctx())).messages).toHaveLength(1);
  });
});
