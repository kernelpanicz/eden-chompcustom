// SPDX-FileCopyrightText: Copyright 2026 Eden Emulator Project
// SPDX-License-Identifier: GPL-3.0-or-later

'use strict';

const express = require('express');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_FILE = path.resolve(process.env.NEWS_DATA_FILE || path.join(__dirname, 'news.json'));

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

let posts = loadPosts();

// Eden's jacinth parser rejects the whole document if a non-optional field is
// missing, so always emit the full Release shape. `assets` may be an empty
// array; Forgejo uses it for download links, news posts do not.
function toEdenPost(post) {
  return {
    tag_name: post.id,
    name: post.name,
    body: post.body,
    html_url: post.html_url,
    published_at: post.published_at,
    author: post.author,
    image_url: post.image_url,
    assets: [],
  };
}

// Eden parses timestamps with "%Y-%m-%dT%H:%M:%S" (optional trailing Z).
// Fractional seconds are ignored by that parser, but whole seconds are
// unambiguous, so always strip the milliseconds.
function normalizeDate(value) {
  const date = value ? new Date(value) : new Date();
  const safe = Number.isNaN(date.getTime()) ? new Date() : date;
  return safe.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function normalizePost(input = {}, id) {
  const name = String(input.name ?? '').trim();
  if (!name) return null;

  return {
    id: String(id ?? input.id ?? ''),
    name,
    body: String(input.body ?? ''),
    html_url: String(input.html_url ?? '').trim(),
    published_at: normalizeDate(input.published_at),
    author: String(input.author ?? '').trim() || 'Eden',
    image_url: String(input.image_url ?? '').trim(),
  };
}

function loadPosts() {
  let raw;
  try {
    raw = fs.readFileSync(DATA_FILE, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error(`[news] cannot read ${DATA_FILE}: ${error.message}`);
    }
    return [];
  }

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('expected a JSON array');

    const loaded = [];
    for (const item of parsed) {
      const post = normalizePost(item);
      if (!post) continue;
      post.id = String(item.id ?? loaded.length + 1);
      loaded.push(post);
    }
    return loaded;
  } catch (error) {
    console.error(`[news] cannot parse ${DATA_FILE}: ${error.message}`);
    return [];
  }
}

function savePosts() {
  const tmp = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(posts, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, DATA_FILE);
}

function nextId() {
  const highest = posts.reduce((max, post) => Math.max(max, Number.parseInt(post.id, 10) || 0), 0);
  return String(highest + 1);
}

function findIndex(id) {
  return posts.findIndex(post => post.id === String(id));
}

// --- Feed consumed by Eden -------------------------------------------------

app.get('/api/news', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(posts.map(toEdenPost));
});

// --- Admin API -------------------------------------------------------------

app.get('/api/posts', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(posts);
});

app.post('/api/posts', (req, res) => {
  const id = nextId();
  const post = normalizePost(req.body, id);
  if (!post) {
    return res.status(400).json({ error: 'A title is required.' });
  }

  posts.push(post);
  savePosts();
  res.status(201).json(posts);
});

app.post('/api/posts/reorder', (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : null;
  if (!ids || ids.length !== posts.length || new Set(ids).size !== ids.length) {
    return res.status(400).json({ error: 'ids must list every post exactly once.' });
  }

  const byId = new Map(posts.map(post => [post.id, post]));
  const reordered = ids.map(id => byId.get(id));
  if (reordered.some(post => !post)) {
    return res.status(400).json({ error: 'ids contains an unknown post.' });
  }

  posts = reordered;
  savePosts();
  res.json(posts);
});

app.put('/api/posts/:id', (req, res) => {
  const index = findIndex(req.params.id);
  if (index < 0) {
    return res.status(404).json({ error: 'Post not found.' });
  }

  const post = normalizePost({ ...posts[index], ...req.body }, posts[index].id);
  if (!post) {
    return res.status(400).json({ error: 'A title is required.' });
  }

  posts[index] = post;
  savePosts();
  res.json(posts);
});

app.delete('/api/posts/:id', (req, res) => {
  const index = findIndex(req.params.id);
  if (index < 0) {
    return res.status(404).json({ error: 'Post not found.' });
  }

  posts.splice(index, 1);
  savePosts();
  res.json(posts);
});

// Keep malformed JSON bodies as JSON errors instead of Express' HTML page.
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  res.status(error.status || 500).json({ error: error.message });
});

app.listen(PORT, HOST, () => {
  console.log(`[news] feed:  http://localhost:${PORT}/api/news`);
  console.log(`[news] admin: http://localhost:${PORT}/`);
  console.log(`[news] data:  ${DATA_FILE}`);
});
