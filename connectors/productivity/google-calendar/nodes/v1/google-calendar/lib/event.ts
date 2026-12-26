// An event as the nodes that list changes answer it.
export const eventOf = (e: any) => ({
  id: String(e.id), status: e.status ?? "", summary: e.summary ?? "", description: e.description ?? "", location: e.location ?? "",
  start: e.start?.dateTime ?? e.start?.date ?? "", end: e.end?.dateTime ?? e.end?.date ?? "", allDay: Boolean(e.start?.date),
  attendees: (e.attendees ?? []).map((x: any) => ({ email: x.email ?? "", response: x.responseStatus ?? "" })),
  url: e.htmlLink ?? "", meetUrl: e.hangoutLink ?? null, updated: e.updated ?? "",
});
