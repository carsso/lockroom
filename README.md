![Lockroom](docs/brand/lockroom-banner.png)

# Lockroom

A Discord bot that gives members a role when they type the right code. Lockroom never touches channel permissions: give the role access to a channel in Discord if you want one.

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

## Run it

You need Docker and a Discord application from the [Developer Portal](https://discord.com/developers/applications).

1. In the Developer Portal:
   - **General Information**: copy the Application ID and Public Key. Set **Interactions Endpoint URL** to `https://<your-domain>/interactions`.
   - **OAuth2**: copy the Client Secret and add the redirect `https://<your-domain>/auth/callback`.
   - **Bot**: copy the token. No privileged intent is needed.
   - **Installation**: keep "Guild Install" only.
2. Configure and start:

   ```bash
   cp .env.example .env    # fill it in
   docker compose up -d --build
   ```

   Two secrets must be generated before the first start: `ENCRYPTION_KEY` (`openssl rand -base64 32`) and `POSTGRES_PASSWORD` (`openssl rand -hex 24`). Compose refuses to start without `POSTGRES_PASSWORD`.

   Fill the `LEGAL_*` variables too: they feed the legal notice and privacy page at `/legal` and the terms of use at `/terms`. Give Discord these two pages as the app's privacy policy and terms of service URLs.

3. Put an HTTPS reverse proxy in front of `127.0.0.1:8083`, then open `https://<your-domain>` and add Lockroom to a server.

In the server settings, Lockroom's role must sit above the roles it hands out.

Back up `ENCRYPTION_KEY` with the rest of your configuration. Without it, stored codes can't be read.

If a host firewall rewrites iptables (CSF, for example), it can wipe Docker's rules: the container then loses outgoing traffic, and Docker can't create the compose network. Use the host network instead, with a `docker-compose.override.yml` next to the compose file:

```yaml
services:
  app:
    network_mode: host
    ports: !reset []
    environment:
      HOST: 127.0.0.1
      PORT: "8083"
      DATABASE_URL: postgres://lockroom:${POSTGRES_PASSWORD}@127.0.0.1:55433/lockroom
  postgres:
    network_mode: host
    command: ["postgres", "-c", "listen_addresses=127.0.0.1", "-c", "port=55433"]
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -h 127.0.0.1 -p 55433 -U lockroom"]
```

## Discord commands

| Command | What it does |
| --- | --- |
| `/lockroom panel` | Posts an empty panel in the current channel |
| `/lockroom settings` | Log channel, language, bot name and avatar for the server |
| `/lockroom stats` | Stats for the server |
| `/lockroom dashboard` | Link to the web dashboard |
| Right-click › Apps › Manage this panel | Edit the panel, its buttons and codes, see stats |

All of them need the Manage Server permission. French clients see French command names.

## More

- [Migrate from easy-roles](docs/migrate-from-easy-roles.md)
- Development: `npm install`, then `npm run dev` (API and bot) and `npm run dev:web` (dashboard). Discord must reach `/interactions`, so use an HTTPS tunnel locally.

## Tests

`npm run test:web` runs the dashboard tests. `npm test` runs the server tests against a fake Discord API. Tests that touch the database need a throwaway Postgres; they are skipped without one:

```bash
docker run -d --rm --name lockroom-test-pg -e POSTGRES_PASSWORD=test -p 127.0.0.1:55432:5432 --tmpfs /var/lib/postgresql/data postgres:17-alpine
TEST_DATABASE_URL=postgres://postgres:test@127.0.0.1:55432/postgres npm test
```

The tests empty that database. Never point `TEST_DATABASE_URL` at real data.

`npm run typecheck` checks the server, the tests and the dashboard. CI runs all of it on every push and pull request, plus a Docker build.

## License

[MIT](LICENSE)
