// The msgraph nodes against the fake Microsoft Graph: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/teams";
import replyMessage from "../nodes/v1/msgraph/reply-message/reply-message";
import replyMessageContract from "../nodes/v1/msgraph/reply-message/reply-message.contract.json";
import createDraft from "../nodes/v1/msgraph/create-draft/create-draft";
import createDraftContract from "../nodes/v1/msgraph/create-draft/create-draft.contract.json";
import updateMessage from "../nodes/v1/msgraph/update-message/update-message";
import updateMessageContract from "../nodes/v1/msgraph/update-message/update-message.contract.json";
import listEvents from "../nodes/v1/msgraph/list-events/list-events";
import listEventsContract from "../nodes/v1/msgraph/list-events/list-events.contract.json";
import updateEvent from "../nodes/v1/msgraph/update-event/update-event";
import updateEventContract from "../nodes/v1/msgraph/update-event/update-event.contract.json";
import deleteEvent from "../nodes/v1/msgraph/delete-event/delete-event";
import deleteEventContract from "../nodes/v1/msgraph/delete-event/delete-event.contract.json";
import listContacts from "../nodes/v1/msgraph/list-contacts/list-contacts";
import listContactsContract from "../nodes/v1/msgraph/list-contacts/list-contacts.contract.json";
import createContact from "../nodes/v1/msgraph/create-contact/create-contact";
import createContactContract from "../nodes/v1/msgraph/create-contact/create-contact.contract.json";
import listTeams from "../nodes/v1/msgraph/list-teams/list-teams";
import listTeamsContract from "../nodes/v1/msgraph/list-teams/list-teams.contract.json";
import listChannels from "../nodes/v1/msgraph/list-channels/list-channels";
import listChannelsContract from "../nodes/v1/msgraph/list-channels/list-channels.contract.json";
import sendChannelMessage from "../nodes/v1/msgraph/send-channel-message/send-channel-message";
import sendChannelMessageContract from "../nodes/v1/msgraph/send-channel-message/send-channel-message.contract.json";
import listChannelMessages from "../nodes/v1/msgraph/list-channel-messages/list-channel-messages";
import listChannelMessagesContract from "../nodes/v1/msgraph/list-channel-messages/list-channel-messages.contract.json";
import listChats from "../nodes/v1/msgraph/list-chats/list-chats";
import listChatsContract from "../nodes/v1/msgraph/list-chats/list-chats.contract.json";
import sendChatMessage from "../nodes/v1/msgraph/send-chat-message/send-chat-message";
import sendChatMessageContract from "../nodes/v1/msgraph/send-chat-message/send-chat-message.contract.json";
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

describe("msgraph/reply-message@1", () => {
  const input = { messageId: "m1", text: "Thanks", all: true };

  test("POST /v1.0/me/messages/m1/replyAll: what it sends and what it answers", async () => {
    const out = await replyMessage(input as any, ctx());
    expect(out).toEqual({ status: "sent" } as any);
    fits(out, replyMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1.0/me/messages/m1/replyAll");
    expect(req.body).toEqual({ message: { body: { contentType: "text", content: "Thanks" } } });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await replyMessage(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, replyMessageContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("msgraph/create-draft@1", () => {
  const input = { to: [ "ana@example.com" ], subject: "Offer", text: "<p>Hi</p>", html: true };

  test("POST /v1.0/me/messages: what it sends and what it answers", async () => {
    const out = await createDraft(input as any, ctx());
    expect(out).toEqual({ status: "created", messageId: "d1", url: "https://outlook/d1" } as any);
    fits(out, createDraftContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1.0/me/messages");
    expect(req.body).toEqual({ subject: "Offer", body: { contentType: "html", content: "<p>Hi</p>" }, toRecipients: [ { emailAddress: { address: "ana@example.com" } } ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createDraft(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createDraftContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("an answer", async () => {
    expect((await createDraft({ replyToMessageId: "m1", text: "Yes" }, ctx())).messageId).toBe("d2");
    expect(fake.requests[0]!.body).toEqual({ message: { body: { contentType: "text", content: "Yes" } } });
  });
});

describe("msgraph/update-message@1", () => {
  const input = { messageId: "m1", isRead: true, moveTo: "archive" };

  test("POST /v1.0/me/messages/m1/move: what it sends and what it answers", async () => {
    const out = await updateMessage(input as any, ctx());
    expect(out).toEqual({ messageId: "m1b" } as any);
    fits(out, updateMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1.0/me/messages/m1/move");
    expect(req.body).toEqual({ destinationId: "archive" });
  });

  test("the change goes before the move", async () => {
    await updateMessage(input, ctx());
    expect(fake.requests.map((r) => r.method)).toEqual(["PATCH", "POST"]);
    expect(fake.requests[0]!.body).toEqual({ isRead: true });
  });
});

describe("msgraph/list-events@1", () => {
  const input = { from: "2027-01-10T00:00:00Z", until: "2027-01-11T00:00:00Z" };

  test("GET /v1.0/me/calendarView: what it sends and what it answers", async () => {
    const out = await listEvents(input as any, ctx());
    expect(out).toEqual({ events: [ { id: "e1", subject: "Demo", start: { dateTime: "2027-01-10T10:00:00.0000000", timeZone: "UTC" }, end: { dateTime: "2027-01-10T11:00:00.0000000", timeZone: "UTC" }, allDay: false, location: "Room 1", organizer: "me@example.com", attendees: [ { email: "ana@example.com", response: "accepted" } ], cancelled: false, url: "https://outlook/e1", meetingUrl: "https://teams/x", preview: "Hi" } ], cursor: null } as any);
    fits(out, listEventsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1.0/me/calendarView");
    expect(Object.fromEntries(req.query)).toEqual({ startDateTime: "2027-01-10T00:00:00Z", endDateTime: "2027-01-11T00:00:00Z", $orderby: "start/dateTime", $top: "50" });
    expect(req.headers.get("prefer")).toBe("outlook.timezone=\"UTC\"");
  });
});

describe("msgraph/update-event@1", () => {
  const input = { eventId: "e1", location: "Room 2" };

  test("PATCH /v1.0/me/events/e1: what it sends and what it answers", async () => {
    const out = await updateEvent(input as any, ctx());
    expect(out).toEqual({ eventId: "e1" } as any);
    fits(out, updateEventContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/v1.0/me/events/e1");
    expect(req.body).toEqual({ location: { displayName: "Room 2" } });
  });
});

describe("msgraph/delete-event@1", () => {
  const input = { eventId: "e2" };

  test("DELETE /v1.0/me/events/e2: what it sends and what it answers", async () => {
    const out = await deleteEvent(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteEventContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/v1.0/me/events/e2");
  });

  test("with a message: cancelled; already gone: no error", async () => {
    expect(await deleteEvent({ eventId: "e2", message: "Sorry" }, ctx())).toEqual({ deleted: true });
    expect(fake.requests[0]!.body).toEqual({ comment: "Sorry" });
    expect(await deleteEvent({ eventId: "gone" }, ctx())).toEqual({ deleted: false });
  });
});

describe("msgraph/list-contacts@1", () => {
  const input = { search: "D'A" };

  test("GET /v1.0/me/contacts: what it sends and what it answers", async () => {
    const out = await listContacts(input as any, ctx());
    expect(out).toEqual({ contacts: [ { id: "c1", name: "D'Ana", emails: [ "ana@example.com" ], phones: [ "+5511", "+5512" ], company: "Blok", jobTitle: "" } ], cursor: null } as any);
    fits(out, listContactsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1.0/me/contacts");
    expect(Object.fromEntries(req.query)).toEqual({ $top: "50", $orderby: "displayName", $filter: "startswith(displayName,'D''A')" });
  });
});

describe("msgraph/create-contact@1", () => {
  const input = { firstName: "Ana", lastName: "Dias", emails: [ "ana@example.com" ] };

  test("POST /v1.0/me/contacts: what it sends and what it answers", async () => {
    const out = await createContact(input as any, ctx());
    expect(out).toEqual({ status: "created", contactId: "c9" } as any);
    fits(out, createContactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1.0/me/contacts");
    expect(req.body).toEqual({ givenName: "Ana", surname: "Dias", displayName: "Ana Dias", emailAddresses: [ { address: "ana@example.com" } ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createContact(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createContactContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("msgraph/list-teams@1", () => {
  const input = {};

  test("GET /v1.0/me/joinedTeams: what it sends and what it answers", async () => {
    const out = await listTeams(input as any, ctx());
    expect(out).toEqual({ teams: [ { id: "t1", name: "Sales", description: "" } ] } as any);
    fits(out, listTeamsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1.0/me/joinedTeams");
  });
});

describe("msgraph/list-channels@1", () => {
  const input = { teamId: "t1" };

  test("GET /v1.0/teams/t1/channels: what it sends and what it answers", async () => {
    const out = await listChannels(input as any, ctx());
    expect(out).toEqual({ channels: [ { id: "19:abc", name: "General", type: "standard", url: null } ] } as any);
    fits(out, listChannelsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1.0/teams/t1/channels");
  });
});

describe("msgraph/send-channel-message@1", () => {
  const input = { teamId: "t1", channelId: "19:abc", text: "Hi", replyTo: "1700" };

  test("POST /v1.0/teams/t1/channels/19%3Aabc/messages/1700/replies: what it sends and what it answers", async () => {
    const out = await sendChannelMessage(input as any, ctx());
    expect(out).toEqual({ status: "sent", messageId: "1700", url: "https://teams/m" } as any);
    fits(out, sendChannelMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1.0/teams/t1/channels/19%3Aabc/messages/1700/replies");
    expect(req.body).toEqual({ body: { contentType: "text", content: "Hi" } });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendChannelMessage(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendChannelMessageContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("msgraph/list-channel-messages@1", () => {
  const input = { teamId: "t1", channelId: "19:abc", limit: 5 };

  test("GET /v1.0/teams/t1/channels/19%3Aabc/messages: what it sends and what it answers", async () => {
    const out = await listChannelMessages(input as any, ctx());
    expect(out).toEqual({ messages: [ { id: "1700", from: "Ada", text: "Hi all", createdAt: "2026-12-01T00:00:00Z", url: "https://teams/m", replies: 1 } ], cursor: null } as any);
    fits(out, listChannelMessagesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1.0/teams/t1/channels/19%3Aabc/messages");
    expect(Object.fromEntries(req.query)).toEqual({ $top: "5", $expand: "replies" });
  });
});

describe("msgraph/list-chats@1", () => {
  const input = {};

  test("GET /v1.0/me/chats: what it sends and what it answers", async () => {
    const out = await listChats(input as any, ctx());
    expect(out).toEqual({ chats: [ { id: "19:x", type: "oneOnOne", topic: null, members: [ "Ada" ] } ], cursor: "/v1.0/me/chats?$skiptoken=2" } as any);
    fits(out, listChatsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1.0/me/chats");
    expect(Object.fromEntries(req.query)).toEqual({ $top: "20", $expand: "members" });
  });
});

describe("msgraph/send-chat-message@1", () => {
  const input = { to: "ana@example.com", text: "Hi" };

  test("POST /v1.0/chats/19%3Ax/messages: what it sends and what it answers", async () => {
    const out = await sendChatMessage(input as any, ctx());
    expect(out).toEqual({ status: "sent", chatId: "19:x", messageId: "1700" } as any);
    fits(out, sendChatMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1.0/chats/19%3Ax/messages");
    expect(req.body).toEqual({ body: { contentType: "text", content: "Hi" } });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendChatMessage(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendChatMessageContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("the chat is opened between the two", async () => {
    await sendChatMessage(input, ctx());
    expect(fake.requests[1]!.body.members.map((m: any) => m["user@odata.bind"].split("/users")[1])).toEqual(["('u0')", "('ana@example.com')"]);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [replyMessage, { messageId: "m1", text: "Thanks", all: true }, replyMessageContract, "/v1.0/me/messages/m1/replyAll"],
  [createDraft, { to: [ "ana@example.com" ], subject: "Offer", text: "<p>Hi</p>", html: true }, createDraftContract, "/v1.0/me/messages"],
  [updateMessage, { messageId: "m1", isRead: true, moveTo: "archive" }, updateMessageContract, "/v1.0/me/messages/m1"],
  [listEvents, { from: "2027-01-10T00:00:00Z", until: "2027-01-11T00:00:00Z" }, listEventsContract, "/v1.0/me/calendarView"],
  [updateEvent, { eventId: "e1", location: "Room 2" }, updateEventContract, "/v1.0/me/events/e1"],
  [deleteEvent, { eventId: "e2" }, deleteEventContract, "/v1.0/me/events/e2"],
  [listContacts, { search: "D'A" }, listContactsContract, "/v1.0/me/contacts"],
  [createContact, { firstName: "Ana", lastName: "Dias", emails: [ "ana@example.com" ] }, createContactContract, "/v1.0/me/contacts"],
  [listTeams, {}, listTeamsContract, "/v1.0/me/joinedTeams"],
  [listChannels, { teamId: "t1" }, listChannelsContract, "/v1.0/teams/t1/channels"],
  [sendChannelMessage, { teamId: "t1", channelId: "19:abc", text: "Hi", replyTo: "1700" }, sendChannelMessageContract, "/v1.0/teams/t1/channels/19%3Aabc/messages/1700/replies"],
  [listChannelMessages, { teamId: "t1", channelId: "19:abc", limit: 5 }, listChannelMessagesContract, "/v1.0/teams/t1/channels/19%3Aabc/messages"],
  [listChats, {}, listChatsContract, "/v1.0/me/chats"],
  [sendChatMessage, { to: "ana@example.com", text: "Hi" }, sendChatMessageContract, "/v1.0/chats/19%3Ax/messages"],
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
    if (status === 404 && ["msgraph/delete-event@1"].includes(contract.id)) return; // for these, a missing one is an answer
    fake.script({ path, status, body: refusal(status, "the reason given"), times: 2 });
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe(code);
    expect(e.message).toContain("the reason given");
  });

  test("a 429 that names a wait: BLOK gets it as retryAfterMs", async () => {
    fake.script({ path, status: 429, headers: { "retry-after": "30" }, body: refusal(429, "slow down") });
    expect(await failure(run(input, ctx()), contract, conn)).toMatchObject({ code: "rate_limited", retryAfterMs: 30_000 });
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
