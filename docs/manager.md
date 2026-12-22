# Secretary Manager

A small web app for a family with several Nuvio accounts: one dashboard for every account and profile, a login for each
person, and a nightly backup. In French and English. It runs on your own server and talks to Nuvio Cloud, or to a
self-hosted Nuvio server.

**What it does today is read and back up.** It changes nothing on Nuvio. Shared rules, avatars, collections, Simkl and
MDBList sync, and recommendations come in later phases.

## Hosting it

You need a Linux server with Docker, and a domain that points at it. Ports 80 and 443 must be free.

```bash
git clone https://github.com/Loukass23/secretary-tv && cd secretary-tv
cp .env.manager.example deploy/manager/.env    # MANAGER_SECRET and MANAGER_DOMAIN
cd deploy/manager
docker compose up -d --build
docker compose logs manager                     # the link that makes the first admin
```

- **Keep a copy of `MANAGER_SECRET` elsewhere.** It encrypts the linked accounts and the backups. The manager refuses
  to start with another one.
- The setup link is new at every start until it is used once.
- To update: `git pull`, then `docker compose up -d --build`.
- Everything is in the `data` volume, in one SQLite file. Back up the volume with the manager stopped, and never next
  to the secret.

To look at it without an account, with a make-believe Nuvio:

```bash
pnpm --filter @secretary/manager-web build
pnpm --filter @secretary/manager demo
```

## People

- **Admins** see every account, link and unlink them, make backups and invite people.
- **Members** see only the profiles an admin gave them. The server checks this on every request.
- An invite is a link that works once, for 7 days. A forgotten password is replaced with the same kind of link, which
  also signs the person out everywhere.
- Passwords are hashed with scrypt. Eight wrong tries for a name from one address stop that address for 15 minutes.
- Passkeys are not supported yet.

## Accounts

- An account is linked by approving a sign-in on Nuvio, as a TV is. The manager never sees the password. Its owner can
  approve from anywhere with the link.
- Each account has a session of its own, encrypted in the database and renewed by one client only: Nuvio's refresh
  tokens change at each use, and two users of one would sign each other out.
- **Needs linking again** means Nuvio ended the session. Linking again keeps the account's people and backups, and
  refuses a different Nuvio account.
- Unlinking ends only the manager's session. The other devices stay signed in.
- Addon and plugin addresses often hold a personal key, so the dashboard shows their name and server only. Of the
  service keys it shows which exist.
- The dashboard is read again when it is over a minute old, or with Refresh.

## Backups

Nuvio's own backup document (`sync_export_account_backup`), compressed and encrypted. One is made for each linked
account every day and kept 14 days; the ones made by hand stay. A failure is in the activity log and tried again after
6 hours.

- The download is the plain JSON that Nuvio's account dashboard and `import-account` read. It holds addon addresses
  with their keys: keep it private.
- PINs, tracker sign-ins and service keys are not in it: Nuvio leaves them out.
- The manager cannot restore one yet.

## Code

- `packages/manager`: the server (Hono, `node:sqlite`; Node 24, no build). `app.ts` has the routes, `members.ts` the
  logins, `links.ts` the accounts, `backups.ts`, `vault.ts` the encryption, `db.ts` the migrations.
- `packages/manager-web`: the web app (Preact, Vite). `i18n.ts` holds both languages; a test keeps them complete.
- `packages/manager/test/fake-nuvio.ts`: the Nuvio server the tests and the demo use.
