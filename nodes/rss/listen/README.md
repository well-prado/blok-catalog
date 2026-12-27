# rss/listen@1

Runs a workflow for each new item of an RSS or Atom feed: the source of a stream trigger. request.body is an item as rss/read@1 answers it, {title, link, published, summary, id}, with the feed's {title, link} in feed. An item that changes is not new again. Refuses private and cloud metadata addresses. The first time it starts from now, and a crash loses and repeats none. Needs BLOK 3.0.0-beta.27.

- Input: `everySeconds` integer, `url` string (required)
- Output: `nextAt`, when it looks again (unix ms); the items go to the stream
- Errors: `invalid_input`, `forbidden`, `not_found`, `provider_rejected`, `rate_limited`, `upstream_unavailable`, `timeout`
- Effects: `stream.source`
- Connections: none
- Add: `blokctl node add rss/listen@1`

## Example

Run with `serve --workers` or `dev --workers`:

```json
{"trigger": {"stream": {"name": "news", "group": "app", "maxAttempts": 10, "source": {"node": "rss/listen@1", "inputs": {"url": "https://blog.example.com/feed"}}}}}
```

## Notes

- It looks every 15 minutes; `everySeconds` changes that, down to a minute. After a 429 it waits as long as the site asked.
- An item is known by its `guid` or Atom `id`, else its link, else its title and date. It remembers the last 2,000 and
  reads up to 1,000 of a feed. More new items than the feed shows between two looks are lost: look more often.
- Each look says when the next one is (`nextAt`), and from BLOK 3.0.0-beta.43 the app may sleep until then. An older BLOK keeps it running.
- `feed.ts` is `rss/read@1`'s own code, and `poll.ts` the catalog's `kit/poll.ts`: `bun run index` keeps them the same.
