# Eden Custom News Server

A small local server that feeds Eden's built-in News applet (the BCAT news services in
`src/core/hle/service/bcat/news/`) and gives you a dashboard to manage the posts.

Eden fetches the feed, converts each entry into the applet's MessagePack payload, and caches it.
This server produces the JSON that Eden's parser (`Common::Net::GetReleasesFromJson`) expects.

## Quick start

```bash
cd custom-news-server
npm install && npm start
```

Then open <http://localhost:8080/> for the dashboard. The feed Eden reads is
<http://localhost:8080/api/news>.

Requires Node.js 18 or newer. Posts are stored in `news.json` next to `server.js`.

## How Eden finds the feed

`src/common/net/net.cpp` → `Common::Net::GetNewsFeedUrl()`:

| Setting | Default |
| --- | --- |
| `EDEN_NEWS_URL` environment variable | `http://localhost:8080/api/news` |

The news feed no longer uses `Common::Net::GetReleasesBody()`, so the update checker keeps talking
to the Forgejo releases API and is unaffected by this server. Point Eden at a different feed without
recompiling by setting `EDEN_NEWS_URL` in the environment that launches the emulator:

```bash
EDEN_NEWS_URL="http://192.168.1.20:8080/api/news" ./eden
```

## Feed schema (`GET /api/news`)

`/api/news` returns a JSON array of release-shaped objects. Eden's parser (`jacinth`) fails the
**entire document** if a non-optional field is missing, so all required fields are always emitted.

| Field | Required | Eden's use |
| --- | --- | --- |
| `tag_name` | yes | Not used by the news code. Emitted as the post id. |
| `name` | yes | Post title. Also hashed into the news ID, so titles must be unique. |
| `body` | yes | Markdown. Eden strips formatting, cuts everything after a `# Packages` heading, truncates at 4000 characters. Empty body falls back to the title. |
| `html_url` | yes | Target of the "Read more" button. Its host is also written into `allow_domains` so the applet may open it. |
| `published_at` | no | `YYYY-MM-DDTHH:MM:SSZ`. Eden sorts newest-first by this value; unparseable/missing becomes the Unix epoch. |
| `author` | no | Publisher name (`topic_name`). Defaults to `Eden`. |
| `image_url` | no | Banner and list thumbnail. Absolute, or relative to this server (e.g. `/images/banner.jpg`). Use PNG or JPEG. Without it Eden falls back to the bundled Eden logo. |
| `assets` | yes | Must be an array (empty is fine); Forgejo uses it for downloads, news posts do not. |

Example:

```json
[
  {
    "tag_name": "1",
    "name": "Eden 1.2 released",
    "body": "## What's new\n- Faster shader compilation",
    "html_url": "http://localhost:8080/posts/1",
    "published_at": "2026-11-27T10:15:30Z",
    "author": "Eden Team",
    "image_url": "/images/banner.png",
    "assets": []
  }
]
```

## Admin API

The dashboard uses these endpoints; they are plain JSON so you can script them too.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/posts` | List posts in stored order. |
| `POST` | `/api/posts` | Create a post. |
| `PUT` | `/api/posts/:id` | Update a post; omitted fields keep their current values. |
| `DELETE` | `/api/posts/:id` | Delete a post. |
| `POST` | `/api/posts/reorder` | Reorder with `{"ids": ["3", "1", "2"]}` listing every post once. |

## Notes and gotchas

- **Ordering in the applet is by date, not by array order.** Eden sorts the news list by
  `published_at` (newest first). The dashboard's ↑/↓ buttons change the stored/JSON order, but to
  move a post up in the applet, change its date.
- **Renaming a post creates a new entry.** Eden derives the news ID from a hash of the title, so a
  rename looks like a brand-new unread post (the previous one disappears on next launch).
- **HTTP is fine.** Eden's HTTP client (Hydrocarbon) supports both `http://` and `https://`; the
  bundled-certificate and TLS verification options only apply to HTTPS connections, so no TLS
  settings need changing for localhost. It sends `User-Agent: Hydrocarbon/0.1.0` and
  `Connection: close`, and no `Accept` header — do not gate the feed on headers. This server always
  replies with `Content-Type: application/json` and a `Content-Length`.
- **IPv4 only.** Hydrocarbon resolves with `AF_INET`; if `localhost` does not resolve to
  `127.0.0.1` on your machine, use `http://127.0.0.1:8080/api/news` in `EDEN_NEWS_URL`.
- **Cached feed.** Eden stores the last successful response in `<cache>/news/github_releases.json`
  (Linux `~/.cache/eden`, Windows `%APPDATA%\eden\cache`, portable `<exe>/user/cache`). It is loaded
  at startup and then replaced by a fresh fetch, which clears previously cached entries. Delete that
  file if you want to start from an empty list.
- **Images are cached too**, under `<cache>/news/images/<news-id>_{small,large}.jpg`. Delete that
  directory after changing a banner URL for a post whose title stayed the same.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8080` | Listen port. |
| `HOST` | `0.0.0.0` | Listen address. |
| `NEWS_DATA_FILE` | `./news.json` | Path to the JSON post store. |
