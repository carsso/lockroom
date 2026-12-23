![Lockroom](docs/brand/lockroom-banner.png)

# Lockroom

A Discord bot that gives members a role when they type the right code. Lockroom never touches channel permissions: give the role access to a channel in Discord if you want one.

## Use it

**Go to [lockroom.app](https://lockroom.app).** Nothing to install:

1. Sign in with Discord.
2. Add Lockroom to your server.
3. Create a panel from the dashboard (or type `/lockroom panel` in a channel), then add its buttons and codes.

In the server settings, Lockroom's role must sit above the roles it hands out.

![Server overview with stats](docs/images/server.png)

## How it works

- A **panel** is a message posted in a channel: a title, some text and buttons.
- A **button** opens a small form where the member types a code.
- A **code** assigns a role. Typing it again removes the role.

A button usually has one code. Give it several codes and the code typed decides which role the member gets, so one "Join a club" button can serve every club.

![Panel editor with live preview](docs/images/editor.png)

## Features

- Web dashboard with Discord login. Build the panel, then its buttons, and watch the Discord message update as you type.
- Manage everything from Discord too: right-click a panel, then **Apps › Manage this panel**.
- Stats per server, panel and button, on the dashboard and with `/lockroom stats`.
- Codes are encrypted, and server admins can read them back.
- Case, accents and extra spaces are ignored by default. Too many incorrect codes trigger a short lockout.
- Arrivals can be announced in a channel of your choice. Editing or deleting a code leaves the role in place: members keep it.
- English and French. Each member gets replies in their Discord language.
- Custom bot name per server, and per panel.

![Button with two codes](docs/images/button.png)

## Discord commands

| Command | What it does |
| --- | --- |
| `/lockroom panel` | Posts an empty panel in the current channel |
| `/lockroom settings` | Log channel, language, bot name and avatar for the server |
| `/lockroom stats` | Stats for the server |
| `/lockroom dashboard` | Link to the web dashboard |
| Right-click › Apps › Manage this panel | Edit the panel, its buttons and codes, see stats |

All of them need the Manage Server permission. French clients see French command names.

## Self-host

To run your own instance instead of lockroom.app, you need a server with Docker, a domain with HTTPS, and a Discord application from the [Developer Portal](https://discord.com/developers/applications).

1. In the Developer Portal:
   - **General Information**: copy the Application ID and Public Key. Set **Interactions Endpoint URL** to `https://<your-domain>/interactions`.
   - **OAuth2**: copy the Client Secret and add the redirect `https://<your-domain>/auth/callback`.
   - **Bot**: copy the token. No privileged intent is needed.
   - **Installation**: keep "Guild Install" only.
2. Download the compose file and the configuration. No need to clone the repository: the image holds the app and its migrations.

   ```bash
   mkdir -p /opt/lockroom && cd /opt/lockroom
   base=https://raw.githubusercontent.com/carsso/lockroom/main
   curl -fsSLo docker-compose.prod.yml $base/docker-compose.prod.yml
   curl -fsSLo .env $base/.env.example && chmod 600 .env
   ```

3. Fill in `.env`:
   - the Discord values from step 1, and `PUBLIC_URL=https://<your-domain>`;
   - `ENCRYPTION_KEY` (`openssl rand -base64 32`) and `POSTGRES_PASSWORD` (`openssl rand -hex 24`). Compose refuses to start without `POSTGRES_PASSWORD`;
   - the `LEGAL_*` variables. They feed the legal notice and privacy page at `/legal` and the terms of use at `/terms`: give Discord these two pages as the app's privacy policy and terms of service URLs.

   Back up `ENCRYPTION_KEY` with the rest of your configuration. Without it, stored codes can't be read.

4. Start it:

   ```bash
   docker compose -f docker-compose.prod.yml up -d
   ```

   This runs the image that CI publishes to GHCR (`ghcr.io/carsso/lockroom`, or `LOCKROOM_IMAGE` in `.env`) on the host network, with the app on `127.0.0.1:8083` and Postgres on `127.0.0.1:55433`. The host network keeps working when a firewall rewrites iptables (CSF, for example) and wipes Docker's rules. Daily stats on the dashboard follow each viewer's time zone; the host's (or `TZ` in `.env`) is the fallback.

5. Put an HTTPS reverse proxy in front of `127.0.0.1:8083`, then open `https://<your-domain>` and add Lockroom to a server.

To start it at boot, fetch the systemd unit: `curl -fsSLo lockroom.service $base/lockroom.service && systemctl enable --now /opt/lockroom/lockroom.service`. Each restart pulls the latest image first, so `systemctl restart lockroom` updates Lockroom. Without the unit: `docker compose -f docker-compose.prod.yml pull && docker compose -f docker-compose.prod.yml up -d`. Download `docker-compose.prod.yml` again only when it changes in the repository.

## Development

Clone the repository, then `npm install`. `npm run dev` starts the API and the bot, `npm run dev:web` the dashboard. Discord must reach `/interactions`, so use an HTTPS tunnel locally. To run your build in Docker: `docker compose -f docker-compose.dev.yml up -d --build`.

`npm run test:web` runs the dashboard tests. `npm test` runs the server tests against a fake Discord API. Tests that touch the database need a throwaway Postgres; they are skipped without one:

```bash
docker run -d --rm --name lockroom-test-pg -e POSTGRES_PASSWORD=test -p 127.0.0.1:55432:5432 --tmpfs /var/lib/postgresql/data postgres:17-alpine
TEST_DATABASE_URL=postgres://postgres:test@127.0.0.1:55432/postgres npm test
```

The tests empty that database. Never point `TEST_DATABASE_URL` at real data.

`npm run typecheck` checks the server, the tests and the dashboard. `main` only takes pull requests: CI runs all of it on each one, plus a Docker build and a check for vulnerable dependencies, and must pass before the merge. On `main`, once the tests pass, it publishes the image to GHCR (`latest` and the commit SHA).

## License

[MIT](LICENSE)

Lockroom is not affiliated with, endorsed by or sponsored by Discord Inc.
