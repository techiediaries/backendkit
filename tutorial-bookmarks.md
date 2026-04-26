# Build a Bookmarks App with BackendKit — Junior-First Tutorial

By the end of this tutorial you will have a working read-later bookmarks app. You paste a URL, it gets saved. You open the page later, your bookmarks are there. It runs entirely on your laptop today. When you are ready for production you will swap in a Supabase account and nothing else changes.

---

## What is BackendKit?

BackendKit is a JavaScript library that handles the plumbing between your app and whatever database you are using.

Without BackendKit you write code like this:

```js
// talks directly to one specific database
const res = await fetch('https://proj.supabase.co/rest/v1/bookmarks?limit=20', {
  headers: { 'apikey': '...', 'Authorization': 'Bearer ...' }
})
```

That works — until you want to use a different database, or fall back to a local one when the real one is down, or rotate across multiple providers when you hit free-tier limits.

With BackendKit you write this instead:

```js
const res = await dataRouter.query({
  collection: 'bookmarks',
  action: 'list',
  page: 1,
  perPage: 20
})
```

BackendKit figures out which database to call, handles auth headers, retries on rate limits, and falls back to another provider if the first one is down. Your app code is exactly the same whether the database is on your laptop or in the cloud.

---

## What you will build

```
Your Browser (HTML + JS)
       ↓  fetch('/api/bookmarks')
Node.js server (server.js)
       ↓  dataRouter.query(...)
BackendKit
       ↓  HTTP
PocketBase (your local database today)
       ↓  (later, just add env vars)
Supabase (production database)
```

Five API routes:

| Method | URL | What it does |
|--------|-----|--------------|
| GET | `/api/bookmarks` | List your saved bookmarks (paginated) |
| POST | `/api/bookmarks` | Save a new bookmark |
| GET | `/api/bookmarks/:id` | Get one bookmark by ID |
| PATCH | `/api/bookmarks/:id` | Update title, description, or tags |
| DELETE | `/api/bookmarks/:id` | Remove a bookmark |

A browser page that calls these routes to let you add, browse, and delete bookmarks.

---

## Prerequisites

- **Node.js 18 or newer.** Check with `node --version`.
- **Basic JavaScript.** You know what a function is, what `async/await` means, and what `fetch()` does.
- **A terminal.** You will type commands in it.

You do not need to know anything about databases, BackendKit internals, or cloud providers. This tutorial explains everything.

---

## Part 1 — Get PocketBase (your local database)

PocketBase is a single binary that runs a database on your laptop. No Docker, no PostgreSQL installation, no account required. Download it, run it, done.

**Step 1 — Download PocketBase**

Go to https://pocketbase.io/docs/ and download the version for your OS (Linux, macOS, or Windows). Unzip it. You will get a single file called `pocketbase` (or `pocketbase.exe` on Windows).

Move it somewhere convenient, for example your home directory:

```bash
mv ~/Downloads/pocketbase ~/pocketbase
chmod +x ~/pocketbase   # Mac/Linux only
```

**Step 2 — Start PocketBase**

```bash
~/pocketbase serve
```

You should see:

```
Server started at http://127.0.0.1:8090
├─ REST API: http://127.0.0.1:8090/api/
└─ Admin UI: http://127.0.0.1:8090/_/
```

Leave this terminal open. PocketBase needs to keep running.

**Step 3 — Create the admin account**

Open http://127.0.0.1:8090/_ in your browser. PocketBase will ask you to create an admin account. Use:

- Email: `admin@local.dev`
- Password: `adminpassword`

These are the defaults BackendKit expects. You can change them later — just update `POCKETBASE_EMAIL` and `POCKETBASE_PASSWORD` environment variables.

**Step 4 — Create the bookmarks collection**

In the PocketBase Admin UI, click **Collections → Import collections**. Paste this JSON and click **Import**:

```json
{
  "name": "bookmarks",
  "type": "base",
  "schema": [
    { "name": "instance_id", "type": "text",  "required": true },
    { "name": "url",         "type": "url",   "required": true },
    { "name": "title",       "type": "text",  "required": true },
    { "name": "description", "type": "text",  "required": false },
    { "name": "tags",        "type": "json",  "required": false }
  ],
  "listRule": "",
  "viewRule": "",
  "createRule": "",
  "updateRule": "",
  "deleteRule": ""
}
```

Empty string rules mean "allow all" — fine for local development. You will add rules when you deploy.

PocketBase is ready.

---

## Part 2 — Get BackendKit

In a new terminal (keep PocketBase running in the first one), clone BackendKit:

```bash
git clone https://github.com/your-username/backendkit.git
cd backendkit
npm install
```

You now have the full BackendKit library plus the demo files we will build on.

**Quick orientation:**

```
backendkit/
  src/                   ← the library itself (you won't edit this)
    config-loader.js     ← loadConfig() — the main entry point
    data-router.js       ← routes queries to the right database
    schema-registry.js   ← maps collections to providers
  adapters/data/
    pocketbase.js        ← knows how to talk to PocketBase
    supabase.js          ← knows how to talk to Supabase
  demo/
    bookmarks.js         ← the five CRUD functions we will use
    backendkit.config.js ← picks PocketBase or Supabase based on env vars
    db/
      pb-schema.json     ← the PocketBase collection definition (already used)
      schema.sql         ← the Supabase SQL schema (for later)
```

---

## Part 3 — Understand the config

Open `demo/backendkit.config.js`. It looks like this:

```js
export function buildConfig() {
  const pbOpts = {
    url: process.env.POCKETBASE_URL ?? 'http://localhost:8090',
    email: process.env.POCKETBASE_EMAIL ?? 'admin@local.dev',
    password: process.env.POCKETBASE_PASSWORD ?? 'adminpassword'
  }

  const supabaseConfigured = Boolean(process.env.SUPABASE_URL)

  const providers = []

  if (supabaseConfigured) {
    providers.push({
      type: 'supabase',
      id: 'sb',
      options: {
        projectUrl: process.env.SUPABASE_URL,
        anonKey: process.env.SUPABASE_ANON_KEY,
        serviceKey: process.env.SUPABASE_SERVICE_KEY
      }
    })
  }

  providers.push({ type: 'pocketbase', id: 'pb-local', options: pbOpts })

  return {
    compute: { mode: 'data-only' },
    data: {
      strategy: supabaseConfigured ? 'read-fallback' : 'primary',
      providers,
      schema: { default: supabaseConfigured ? 'sb' : 'pb-local', collections: {} }
    }
  }
}
```

There are three things to understand here:

**`compute: { mode: 'data-only' }`**
BackendKit has two layers: a compute layer (for routing requests to Cloudflare Workers, Vercel, etc.) and a data layer (for talking to databases). We are building the data layer only for now. `data-only` mode means "skip the compute router, I will call `dataRouter.query()` directly."

**`strategy: 'primary'` vs `'read-fallback'`**
When only PocketBase is in the providers list, `primary` means "always use this one provider." When Supabase is added, `read-fallback` means "try Supabase first; if it fails, try PocketBase." Your app never knows which one responded.

**The `??` operator**
`process.env.POCKETBASE_URL ?? 'http://localhost:8090'` means: "use the environment variable if it is set, otherwise use the default." This is how you configure BackendKit without editing source files — you set env vars.

Right now, no env vars are set, so everything uses the defaults (PocketBase at localhost). Later you will set `SUPABASE_URL` to switch to production.

---

## Part 4 — Understand the bookmarks module

Open `demo/bookmarks.js`. Here is the list function:

```js
export async function listBookmarks({ instanceId, page = 1, limit = 20, sort = '-created_at' }) {
  const router = await dr()
  const res = await router.query({
    collection: 'bookmarks',
    action: 'list',
    filters: { instance_id: instanceId },
    page,
    perPage: limit,
    sort
  })
  const total = res.meta?.total ?? (Array.isArray(res.data) ? res.data.length : 0)
  const pages = Math.ceil(total / limit) || 1
  return {
    data: res.data ?? [],
    meta: { total, page, limit, pages }
  }
}
```

Walk through it:

- `dr()` returns the `dataRouter`. It is lazy — the first call loads the config and connects to the database; later calls reuse the same connection.
- `router.query(...)` is the only database call. It takes a plain object describing what you want.
- `collection: 'bookmarks'` — the table/collection name.
- `action: 'list'` — BackendKit supports `list`, `get`, `create`, `update`, `delete`.
- `filters: { instance_id: instanceId }` — only return bookmarks that belong to this user's instance. (More on `instanceId` in the server section.)
- `page` and `perPage` — pagination. BackendKit translates these into `LIMIT`/`OFFSET` for SQL databases and `page`/`perPage` params for PocketBase.
- The response has `data` (the array of bookmarks) and `meta` (total count and page info).

The other four functions (`getBookmark`, `createBookmark`, `updateBookmark`, `deleteBookmark`) follow the same pattern with different `action` values and `body` fields.

**Key insight:** there is no PocketBase code or Supabase code here. `dataRouter.query()` is the only call. That is the entire value of BackendKit — you write this once and it works with any configured provider.

---

## Part 5 — Build the server

Create a new file `demo/server.js`:

```js
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import {
  listBookmarks,
  getBookmark,
  createBookmark,
  updateBookmark,
  deleteBookmark
} from './bookmarks.js'

const PORT = 3001

// Read the full request body as a string, then parse it as JSON.
async function readBody(req) {
  return new Promise((resolve) => {
    let body = ''
    req.on('data', chunk => { body += chunk })
    req.on('end', () => {
      try { resolve(JSON.parse(body)) }
      catch { resolve({}) }
    })
  })
}

// Send a JSON response.
function send(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',        // allow browser requests from any origin
    'Access-Control-Allow-Headers': 'Content-Type, X-Bk-Instance',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS'
  })
  res.end(JSON.stringify(data))
}

// The instance ID identifies which user's bookmarks to show.
// We read it from the X-Bk-Instance request header.
// If no header is sent, we generate a new random ID (the browser should save it).
function getInstanceId(req) {
  return req.headers['x-bk-instance'] ?? randomUUID()
}

const server = createServer(async (req, res) => {
  // Handle CORS preflight requests sent by browsers before POST/PATCH
  if (req.method === 'OPTIONS') return send(res, 204, {})

  const url = new URL(req.url, `http://localhost:${PORT}`)
  const instanceId = getInstanceId(req)

  try {
    // GET /api/bookmarks?page=1&limit=20
    if (req.method === 'GET' && url.pathname === '/api/bookmarks') {
      const page  = parseInt(url.searchParams.get('page')  ?? '1')
      const limit = parseInt(url.searchParams.get('limit') ?? '20')
      const result = await listBookmarks({ instanceId, page, limit })
      return send(res, 200, result)
    }

    // POST /api/bookmarks
    if (req.method === 'POST' && url.pathname === '/api/bookmarks') {
      const body = await readBody(req)
      if (!body.url || !body.title) {
        return send(res, 400, { error: 'url and title are required' })
      }
      const result = await createBookmark({ instanceId, ...body })
      return send(res, result.status, result)
    }

    // GET /api/bookmarks/:id
    const getMatch = url.pathname.match(/^\/api\/bookmarks\/([^/]+)$/)
    if (req.method === 'GET' && getMatch) {
      const result = await getBookmark({ instanceId, id: getMatch[1] })
      return send(res, result.status, result)
    }

    // PATCH /api/bookmarks/:id
    const patchMatch = url.pathname.match(/^\/api\/bookmarks\/([^/]+)$/)
    if (req.method === 'PATCH' && patchMatch) {
      const body = await readBody(req)
      const result = await updateBookmark({ instanceId, id: patchMatch[1], ...body })
      return send(res, result.status, result)
    }

    // DELETE /api/bookmarks/:id
    const deleteMatch = url.pathname.match(/^\/api\/bookmarks\/([^/]+)$/)
    if (req.method === 'DELETE' && deleteMatch) {
      const result = await deleteBookmark({ instanceId, id: deleteMatch[1] })
      return send(res, result.status, result)
    }

    // Anything else is a 404
    send(res, 404, { error: 'Not found' })

  } catch (err) {
    console.error(err)
    send(res, 500, { error: 'Internal server error' })
  }
})

server.listen(PORT, () => {
  console.log(`Bookmarks server running at http://localhost:${PORT}`)
  console.log(`API: http://localhost:${PORT}/api/bookmarks`)
})
```

**What is `instanceId`?**
This app has no login system. Instead, each browser gets a random UUID when it first visits. That UUID is stored in `localStorage` and sent with every request as the `X-Bk-Instance` header. Bookmarks are filtered by this ID, so each browser only sees its own bookmarks. It is not secure (anyone who knows your UUID can see your bookmarks), but it works perfectly for a personal read-later tool and requires zero auth infrastructure.

**Start the server** in a new terminal:

```bash
cd backendkit
node demo/server.js
```

You should see:

```
Bookmarks server running at http://localhost:3001
API: http://localhost:3001/api/bookmarks
```

**Test it manually** with curl:

```bash
# Save a bookmark
curl -X POST http://localhost:3001/api/bookmarks \
  -H 'Content-Type: application/json' \
  -H 'X-Bk-Instance: test-instance-123' \
  -d '{"url": "https://example.com", "title": "Example Site"}'

# List bookmarks
curl http://localhost:3001/api/bookmarks \
  -H 'X-Bk-Instance: test-instance-123'
```

You should get back JSON with your bookmark. BackendKit routed that query to PocketBase and returned the result. Check the PocketBase Admin UI at http://127.0.0.1:8090/_ — you will see the record there.

---

## Part 6 — Build the frontend

Create `demo/index.html`:

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>My Bookmarks</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      font-family: system-ui, sans-serif;
      background: #f5f5f5;
      padding: 2rem;
      max-width: 700px;
      margin: 0 auto;
    }

    h1 { font-size: 1.5rem; margin-bottom: 1.5rem; color: #111; }

    /* Add bookmark form */
    .add-form {
      background: white;
      padding: 1.25rem;
      border-radius: 8px;
      margin-bottom: 1.5rem;
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
      box-shadow: 0 1px 3px rgba(0,0,0,0.08);
    }

    .add-form input {
      padding: 0.6rem 0.75rem;
      border: 1px solid #ddd;
      border-radius: 6px;
      font-size: 0.95rem;
      width: 100%;
    }

    .add-form input:focus { outline: none; border-color: #4f46e5; }

    .add-form button {
      padding: 0.6rem 1rem;
      background: #4f46e5;
      color: white;
      border: none;
      border-radius: 6px;
      font-size: 0.95rem;
      cursor: pointer;
      align-self: flex-start;
    }

    .add-form button:hover { background: #4338ca; }
    .add-form button:disabled { opacity: 0.5; cursor: not-allowed; }

    /* Pagination */
    .pagination {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      margin-bottom: 1rem;
      color: #666;
      font-size: 0.9rem;
    }

    .pagination button {
      padding: 0.35rem 0.75rem;
      border: 1px solid #ddd;
      border-radius: 5px;
      background: white;
      cursor: pointer;
      font-size: 0.9rem;
    }

    .pagination button:disabled { opacity: 0.4; cursor: not-allowed; }

    /* Bookmark cards */
    .bookmarks { display: flex; flex-direction: column; gap: 0.75rem; }

    .card {
      background: white;
      padding: 1rem 1.25rem;
      border-radius: 8px;
      box-shadow: 0 1px 3px rgba(0,0,0,0.08);
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 1rem;
    }

    .card-content { flex: 1; min-width: 0; }

    .card-title {
      font-weight: 600;
      color: #111;
      font-size: 0.95rem;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .card-url {
      display: block;
      color: #4f46e5;
      font-size: 0.82rem;
      text-decoration: none;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      margin-top: 0.2rem;
    }

    .card-url:hover { text-decoration: underline; }

    .card-description {
      font-size: 0.85rem;
      color: #555;
      margin-top: 0.3rem;
    }

    .card-delete {
      background: none;
      border: none;
      color: #bbb;
      cursor: pointer;
      font-size: 1.1rem;
      padding: 0.1rem;
      flex-shrink: 0;
    }

    .card-delete:hover { color: #ef4444; }

    .empty {
      text-align: center;
      color: #999;
      padding: 3rem 0;
      font-size: 0.95rem;
    }

    .status {
      font-size: 0.82rem;
      color: #888;
      margin-top: 1.5rem;
    }
  </style>
</head>
<body>

<h1>My Bookmarks</h1>

<div class="add-form">
  <input id="url-input"   type="url"  placeholder="https://example.com" required>
  <input id="title-input" type="text" placeholder="Title (optional — auto-fetched from URL)">
  <input id="desc-input"  type="text" placeholder="Description (optional)">
  <button id="add-btn">Save bookmark</button>
</div>

<div class="pagination">
  <button id="prev-btn" disabled>← Prev</button>
  <span id="page-info">Page 1</span>
  <button id="next-btn" disabled>Next →</button>
  <span id="count-info"></span>
</div>

<div id="bookmarks" class="bookmarks"></div>
<div id="empty" class="empty" style="display:none">No bookmarks yet. Save one above.</div>

<p class="status" id="status"></p>

<script>
// ── Instance ID ────────────────────────────────────────────────────────────────
// Each browser has a random UUID stored in localStorage.
// It is sent with every request so the server knows whose bookmarks to return.

const INSTANCE_ID = (() => {
  let id = localStorage.getItem('bk-instance-id')
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem('bk-instance-id', id)
  }
  return id
})()

const API = 'http://localhost:3001/api'

// ── API helpers ────────────────────────────────────────────────────────────────

async function apiFetch(method, path, body) {
  const opts = {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Bk-Instance': INSTANCE_ID
    }
  }
  if (body) opts.body = JSON.stringify(body)
  const res = await fetch(`${API}${path}`, opts)
  return res.json()
}

// ── State ──────────────────────────────────────────────────────────────────────

let currentPage = 1
const LIMIT = 10

// ── Render ─────────────────────────────────────────────────────────────────────

function renderBookmarks(bookmarks, meta) {
  const container = document.getElementById('bookmarks')
  const empty     = document.getElementById('empty')
  const pageInfo  = document.getElementById('page-info')
  const countInfo = document.getElementById('count-info')
  const prevBtn   = document.getElementById('prev-btn')
  const nextBtn   = document.getElementById('next-btn')

  container.innerHTML = ''

  if (bookmarks.length === 0) {
    empty.style.display = 'block'
  } else {
    empty.style.display = 'none'
    bookmarks.forEach(b => {
      const card = document.createElement('div')
      card.className = 'card'
      card.innerHTML = `
        <div class="card-content">
          <div class="card-title">${escHtml(b.title)}</div>
          <a class="card-url" href="${escHtml(b.url)}" target="_blank" rel="noopener">
            ${escHtml(b.url)}
          </a>
          ${b.description ? `<div class="card-description">${escHtml(b.description)}</div>` : ''}
        </div>
        <button class="card-delete" title="Delete bookmark" data-id="${b.id}">✕</button>
      `
      container.appendChild(card)
    })
  }

  pageInfo.textContent  = `Page ${meta.page} of ${meta.pages}`
  countInfo.textContent = `${meta.total} bookmark${meta.total !== 1 ? 's' : ''}`
  prevBtn.disabled = meta.page <= 1
  nextBtn.disabled = meta.page >= meta.pages
}

// Escape HTML to prevent XSS — never inject user content without this.
function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function setStatus(msg, isError = false) {
  const el = document.getElementById('status')
  el.textContent = msg
  el.style.color = isError ? '#ef4444' : '#888'
  if (msg) setTimeout(() => { if (el.textContent === msg) el.textContent = '' }, 3000)
}

// ── Load bookmarks ─────────────────────────────────────────────────────────────

async function loadPage(page) {
  currentPage = page
  try {
    const result = await apiFetch('GET', `/bookmarks?page=${page}&limit=${LIMIT}`)
    renderBookmarks(result.data, result.meta)
  } catch (err) {
    setStatus('Failed to load bookmarks', true)
    console.error(err)
  }
}

// ── Add bookmark ───────────────────────────────────────────────────────────────

document.getElementById('add-btn').addEventListener('click', async () => {
  const urlInput   = document.getElementById('url-input')
  const titleInput = document.getElementById('title-input')
  const descInput  = document.getElementById('desc-input')
  const btn        = document.getElementById('add-btn')

  const url = urlInput.value.trim()
  if (!url) { setStatus('Please enter a URL', true); return }

  // Use the URL hostname as a fallback title if none provided
  const title = titleInput.value.trim() || new URL(url).hostname

  btn.disabled = true
  btn.textContent = 'Saving…'

  try {
    const result = await apiFetch('POST', '/bookmarks', {
      url,
      title,
      description: descInput.value.trim() || undefined
    })

    if (result.status >= 400) {
      setStatus(result.error ?? 'Failed to save', true)
    } else {
      urlInput.value   = ''
      titleInput.value = ''
      descInput.value  = ''
      setStatus('Bookmark saved!')
      await loadPage(1)    // go back to page 1 to see the new bookmark
    }
  } catch (err) {
    setStatus('Could not connect to server', true)
    console.error(err)
  } finally {
    btn.disabled = false
    btn.textContent = 'Save bookmark'
  }
})

// Press Enter in the URL field to submit
document.getElementById('url-input').addEventListener('keydown', e => {
  if (e.key === 'Enter') document.getElementById('add-btn').click()
})

// ── Delete ─────────────────────────────────────────────────────────────────────

document.getElementById('bookmarks').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-id]')
  if (!btn) return

  if (!confirm('Delete this bookmark?')) return

  const id = btn.dataset.id
  btn.disabled = true

  try {
    await apiFetch('DELETE', `/bookmarks/${id}`)
    await loadPage(currentPage)
  } catch (err) {
    setStatus('Failed to delete', true)
    console.error(err)
  }
})

// ── Pagination ─────────────────────────────────────────────────────────────────

document.getElementById('prev-btn').addEventListener('click', () => loadPage(currentPage - 1))
document.getElementById('next-btn').addEventListener('click', () => loadPage(currentPage + 1))

// ── Boot ───────────────────────────────────────────────────────────────────────

loadPage(1)
</script>
</body>
</html>
```

Open `demo/index.html` directly in your browser (or serve it). You can open it with:

```bash
# macOS
open demo/index.html

# Linux
xdg-open demo/index.html

# Or serve it with Node.js (avoids CORS issues in some browsers)
node -e "
  const http = require('http');
  const fs = require('fs');
  http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    fs.createReadStream('demo/index.html').pipe(res);
  }).listen(3002, () => console.log('http://localhost:3002'));
"
```

---

## Part 7 — Try it end to end

Make sure both processes are running:

1. **Terminal 1:** `~/pocketbase serve`
2. **Terminal 2:** `node demo/server.js`

Open the HTML page. Paste a URL, add a title, click Save. The bookmark appears. Add a few more. Click Next to see pagination. Click ✕ to delete one.

What is happening behind the scenes:

1. Browser reads `instanceId` from `localStorage` (creates one if missing).
2. Browser calls `POST /api/bookmarks` with `X-Bk-Instance` header.
3. `server.js` calls `createBookmark({ instanceId, url, title })`.
4. `bookmarks.js` calls `dataRouter.query({ collection: 'bookmarks', action: 'create', body: {...} })`.
5. BackendKit calls PocketBase's REST API: `POST http://localhost:8090/api/collections/bookmarks/records`.
6. PocketBase saves the record and returns it.
7. The response bubbles back: PocketBase → BackendKit → bookmarks.js → server.js → browser.

Open PocketBase Admin UI (http://127.0.0.1:8090/_). Go to your `bookmarks` collection. You can see all the records stored there.

---

## Part 8 — Add tags

The data model already supports tags (a JSON array). Here is how to use them.

Save a bookmark with tags from the browser console:

```js
await fetch('http://localhost:3001/api/bookmarks', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-Bk-Instance': localStorage.getItem('bk-instance-id')
  },
  body: JSON.stringify({
    url: 'https://news.ycombinator.com',
    title: 'Hacker News',
    tags: ['dev', 'news']
  })
})
```

To filter bookmarks by tag later, pass a filter:

```js
// In your server, add a query parameter: GET /api/bookmarks?tag=dev
const tag = url.searchParams.get('tag')
const filters = tag ? { instance_id: instanceId, tags: tag } : { instance_id: instanceId }
const result = await listBookmarks({ instanceId, page, limit, filters })
```

> **Note:** PocketBase's JSON field doesn't support native array filtering with BackendKit's current filter syntax. For tag filtering you would query all bookmarks and filter in JavaScript, or switch to a text field with comma-separated tags. Full array filtering is a Supabase/PostgreSQL feature (`@>` operator on `TEXT[]`).

---

## Part 9 — Go to production with Supabase

When you are ready to deploy, create a Supabase account at https://supabase.com. Create a new project. Then:

**Step 1 — Run the SQL schema**

Go to Supabase Dashboard → SQL Editor → New Query. Paste the contents of `demo/db/schema.sql` and run it. This creates the `bookmarks` table with the same columns as your PocketBase collection.

**Step 2 — Get your credentials**

Go to Project Settings → API. You need:
- **Project URL** — looks like `https://abcdefgh.supabase.co`
- **anon key** — a long JWT starting with `eyJ`
- **service_role key** — another long JWT (keep this secret)

**Step 3 — Set environment variables**

```bash
export SUPABASE_URL=https://abcdefgh.supabase.co
export SUPABASE_ANON_KEY=eyJ...
export SUPABASE_SERVICE_KEY=eyJ...
```

**Step 4 — Restart the server**

```bash
node demo/server.js
```

That is it. No code changes. `buildConfig()` detects `SUPABASE_URL` is set and switches to:

- Supabase as the **primary** data provider
- PocketBase as the **read-fallback** (if Supabase is down or rate-limited, PocketBase answers instead)

Your bookmarks page works exactly the same. The only difference is where the data is stored.

---

## What you just learned

| Concept | Where it appeared |
|---------|-------------------|
| `dataRouter.query()` | `bookmarks.js` — the only database call you write |
| `action: 'list'` with pagination | `listBookmarks()` — page + perPage + meta |
| `filters` | filtering bookmarks by `instance_id` |
| `mode: 'data-only'` | skip compute routing, use data layer directly |
| `strategy: 'primary'` | one provider, no fallback |
| `strategy: 'read-fallback'` | try first provider, fall back to second |
| Dynamic config | `buildConfig()` switches providers via env vars |
| Instance ID pattern | no-auth multi-user via UUID header |
| `Content-Range` / pagination meta | `res.meta.total`, `res.meta.pages` |

---

## Next steps

- **Add a Supabase Edge Function** so the API runs in the cloud instead of on your laptop.
- **Add JWT auth** — swap the UUID instance ID for a real login. BackendKit has a built-in `createJwtAuthAdapter` that integrates with `dataRouter`.
- **Add a Cloudflare Worker** as the compute provider so requests rotate between CF and Supabase Edge automatically.
- **Export bookmarks** — add a `GET /api/bookmarks/export` route that calls `listBookmarks` with `limit: 1000` and streams JSON.
