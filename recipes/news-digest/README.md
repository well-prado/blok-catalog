# news-digest

Reads your RSS and Atom feeds every hour and, once a day, e-mails what matters in them, written by AI.

| Workflow | What it does |
|---|---|
| `POST /digest/feeds` `{"url"}` | Adds a feed after reading it once: 422 when the address is not a feed |
| `GET /digest/feeds`, `DELETE /digest/feeds/:id` | The feeds it reads; takes one off |
| cron, every hour | Queues one job per feed, so a feed that is down holds no other |
| queue `news-digest` | Reads one feed and keeps the items it has not seen, by their link |
| cron, every day at 10:00 UTC | Gives the model what no digest covered yet, e-mails what it writes and marks those items covered. A day with nothing new sends nothing |

```bash
blokctl add recipe news-digest     # also adds the openai and resend connectors
blokctl node add rss/read@1        # a single node of the catalog, which a recipe does not add
blokctl connection add openai --name openai --field apiKey=<sk-...>
blokctl connection add resend --name resend --field apiKey=<re_...>
BLOK_PUBLIC_AI_MODEL=<model> BLOK_PUBLIC_DIGEST_FROM=news@<your domain> BLOK_PUBLIC_DIGEST_TO=<you> blokctl serve --workers
curl -X POST https://<your app>/digest/feeds -H 'authorization: Bearer <token>' -H 'content-type: application/json' \
  -d '{"url": "https://blog.rust-lang.org/feed.xml"}'
```

Say what interests you in `templates/news-digest.txt`; the hour of the e-mail is the cron of
`workflows/v1/news-digest/send`, in UTC. The feeds are the app's, not one person's: any signed-in user can change them.

Tested by `tests/news-digest.test.ts` against the connectors' fakes and a server of feeds: a page that is no feed, a feed
that is down, each story in one digest only, and a day without news.
