# ShelfRadar

Reading radar for favorite authors, unread backlist, and upcoming releases.

## Public access

The published app stays locked until a visitor enters an unlock code or opens a `?code=` link. Unlocked visitors keep a private shelf on their own device. Barry’s server shelf stays owner-only.

Owner access uses Grok Bot sign-in on a private or team URL, or the admin secret from the app’s Secrets card. The Admin: Unlock Codes panel can create, copy, and revoke codes.

## Local development

```bash
npm install
env -u DATABASE_URL npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). Local data lives in `.pglite/`. The published app uses Postgres.

Local fallbacks, used only when the app is unpublished:

- Admin secret: `local-admin`
- Starter unlock code: `LOCAL-FRIENDS`

## Tests

```bash
npm test
npm run lint
npm run build
```
