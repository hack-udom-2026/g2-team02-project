# Project rules

This is a small web app built by high school students in a hackathon camp. They direct you, do not write code, and read only a few key lines when something breaks, so keep everything simple and follow these rules exactly.

## Stack (do not change)

- Front-end: plain HTML, CSS and JavaScript in `webpage/`. No framework, no build step, no CDN libraries.
- Keep the page in three files: `webpage/index.html` (HTML), `webpage/style.css` (CSS), `webpage/script.js` (JavaScript). Do not put CSS or JavaScript inside the HTML.
- Back-end: Express 5 in `api/index.js`, running inside a Cloudflare Worker.
- Database: Cloudflare D1 (SQLite), binding name `DB`. SQL files, if any, go in `database/`.
- Tools: `wrangler` runs the app locally. Do not add any other npm package.
- User-facing text is in Thai.

## How the Worker runs Express

Use exactly this shape. Do not use `app.listen` alone, `export default app`, Hono, or `fetch` handlers.

```js
import express from "express";
import { createServer } from "node:http";
import { httpServerHandler } from "cloudflare:node";
import { env } from "cloudflare:workers";

const app = express();
app.use(express.json());

// routes here, all under /api/

createServer(app).listen(8080);
export default httpServerHandler({ port: 8080 });
```

`wrangler.jsonc`:

```jsonc
{
  "name": "my-app",
  "main": "api/index.js",
  "compatibility_date": "2026-11-01",
  "assets": { "directory": "./webpage/" },
  "d1_databases": [
    { "binding": "DB" }
  ]
}
```

`package.json` has `"type": "module"`, dependency `express` ^5, devDependency `wrangler` ^4, and script `"dev": "wrangler dev"`.

## Database

- Read and write with `env.DB.prepare(sql).bind(...).all()`, `.first()` or `.run()`.
- Never add `database_id` or `database_name` to `wrangler.jsonc`. `wrangler dev` makes the local database, and the teacher's deploy makes the online one.
- Create tables in the Worker itself with `CREATE TABLE IF NOT EXISTS`, once, before the first query. Do not create a `migrations/` folder: SQL files go in `database/`.
- When the API starts using D1, it must run `CREATE TABLE IF NOT EXISTS` itself before the first query, even if `database/*.sql` already creates the table. Deploy does not run SQL files, so the online database has no table unless the Worker creates it.
- Use `RETURNING *` to send back the row you just inserted or updated.

## API shape

For a list of things called `items` (rename to fit the project):

| Method and path | Body | Reply |
|---|---|---|
| `GET /api/items` | | 200, array of items |
| `POST /api/items` | `{ "title": "..." }` | 201, the new item. 400 if `title` is empty |
| `PUT /api/items/:id` | `{ "title"?, "done"? }` | 200, the updated item. 404 if not found |
| `DELETE /api/items/:id` | | 204. 404 if not found |

## Working rules

- Build one layer at a time, as the student asks. Do not jump ahead to a layer they did not ask for.
- Do not use `localStorage` or `sessionStorage` until the student asks for the API layer. Until then, items added on the page must be gone after a refresh.
- Do not use env.DB, D1 or SQL until the student asks for the database layer. Until then, keep the items in a plain list inside api/index.js and do not add d1_databases to wrangler.jsonc.
- After a change, tell the student in Thai, in 2 or 3 short lines, what changed and how to check it: which page to open, which URL to visit, or what to look for in the database. Do not explain code unless the student asks where something happens. Then show only the line that calls the API, receives the request, or saves to the database, with one short Thai sentence.
- After a change to the database, end your reply with the Local Explorer link the student can click to see the table. Build it from the environment: `https://${CODESPACE_NAME}-8787.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}/cdn-cgi/local/explorer/`, with the real values filled in. Outside a codespace, use `http://localhost:8787/cdn-cgi/local/explorer/`.
- Never run `wrangler deploy`, `wrangler login` or anything that touches the internet besides `npm install`. The teacher handles deploy.
- Do not start a long-running server yourself. Tell the student to run `npm run dev`.
