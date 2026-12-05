# Lockroom

A Discord bot that gives members a role when they type the right code. The role can also open a private channel.

![Server overview with stats](docs/images/server.png)

## How it works

- A **panel** is a message posted in a channel: a title, some text and buttons.
- A **button** opens a small form where the member types a code.
- A **code** assigns a role, and can open a channel.

A button usually has one code. Give it several codes and the code typed decides which role the member gets, so one "Join a club" button can serve every club.

![Panel editor with live preview](docs/images/editor.png)

## Features

- Web dashboard with Discord login. Build the panel, then its buttons, and watch the Discord message update as you type.
- Manage everything from Discord too: right-click a panel, then **Apps › Manage this panel**.
- Stats per server, panel and button, on the dashboard and with `/lockroom stats`.
- Codes are encrypted, and server admins can read them back.
- Case, accents and extra spaces are ignored by default. Too many incorrect codes trigger a short lockout.
- Lockroom can set the channel permissions itself and restore them when the code is deleted.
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

3. Put an HTTPS reverse proxy in front of `127.0.0.1:8083`, then open `https://<your-domain>` and add Lockroom to a server.

In the server settings, Lockroom's role must sit above the roles it hands out.

Back up `ENCRYPTION_KEY` with the rest of your configuration. Without it, stored codes can't be read.

## Discord commands

| Command | What it does |
| --- | --- |
| `/lockroom panel` | Posts an empty panel in the current channel |
| `/lockroom protect channel [role]` | Protects a channel with a code in one step |
| `/lockroom stats` | Stats for the server |
| `/lockroom dashboard` | Link to the web dashboard |
| Right-click › Apps › Manage this panel | Edit the panel, its buttons and codes, see stats |

All of them need the Manage Server permission. French clients see French command names.

## More

- [Migrate from easy-roles](docs/migrate-from-easy-roles.md)
- Development: `npm install`, then `npm run dev` (API and bot) and `npm run dev:web` (dashboard). Discord must reach `/interactions`, so use an HTTPS tunnel locally.

## License

[MIT](LICENSE)
