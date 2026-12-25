# article-writer

Asks AI for a blog article and its cover, and leaves both in WordPress as a draft. Nothing is published: an e-mail
brings the link to read, change and publish it.

| Workflow | What it does |
|---|---|
| `POST /articles` `{"subject", "notes"}` | Keeps the request and queues it; answers 202 with its `id` |
| queue `article-writer` | Writes the article, takes out scripts and anything else unsafe, draws the cover and creates the WordPress draft |
| queue `article-writer-mail` | E-mails the draft's link |
| `GET /articles/:id` | `writing`, `draft` (with WordPress's `postId`) or `failed`, and why |

```bash
blokctl add recipe article-writer     # also adds the openai, wordpress and resend connectors
blokctl connection add wordpress --name wordpress --field siteUrl=https://<your site> --field user=<user> \
  --field appPassword=<application password>
blokctl connection add openai --name openai --field apiKey=<sk-...>
blokctl connection add resend --name resend --field apiKey=<re_...>
BLOK_PUBLIC_AI_MODEL=<model> BLOK_PUBLIC_WORDPRESS_URL=https://<your site> \
BLOK_PUBLIC_MAIL_FROM=blog@<your domain> BLOK_PUBLIC_MAIL_TO=<you> blokctl serve --workers
```

How your blog writes, its language and its length go in `templates/article-writer.txt`.

When a step fails for a moment only that step runs again: the article is not written, or paid for, twice. A write to
WordPress whose answer was lost is not repeated either: without the cover's answer the draft has no cover, and without
the draft's answer the article is `failed` with `maybe_created`, so look in WordPress before asking again.

Tested by `tests/article-writer.test.ts` against the three connectors' fakes: the draft and its e-mail, a busy
WordPress, lost answers and a refused key.
