# RADIO LEGACY — standalone public web app

A standalone, deployable copy of the RADIO LEGACY radio + chat web app.
It was rebuilt from scratch so it can be hosted publicly anywhere that
runs Node.js. It is **not** tied to Muse: no Muse account or app is needed
to open it once it is deployed.

## What it is

- A radio player for the stream
  `https://hello.citrus3.com:2020/public/radiolegacy`
  (manual Play/Pause only, no autoplay), with links to PAGE (the stream
  provider page), REFRESH (reloads the whole page) and SIRJ.SHOP
  (`https://sir-j.shop`).
- A live chat underneath: listeners and moderators sign in, write with
  each other, and the chat is shared by everyone who opens the page.
- Dark only: black background with silver (`#d6d9de`) text.

## Chat rules (built in)

- **Sign-in:** Moderator (e-mail + chat name, no password) or Listener
  (chat name only). Typing an e-mail auto-fills the chat name from the
  part before `@`. Names are shown exactly as typed.
- **Colours:** SIR-J has a red name and red text, fixed. Other
  moderators have a white name and white text, no colour choice.
  Listeners pick one palette colour that is used for both their name
  and their message text.
- **Messages:** name on the left, message text on the right,
  right-aligned, newest at the top. Edit (green pencil) and Delete
  (red) only on your own messages, Reply (blue arrow) on every message,
  with a "Reply to …" quote.
- **Swear-word filter (listeners only):** a listener's message is
  stored whole, but other listeners see each full swear word as
  asterisks covering the whole word. Moderators (including SIR-J) see
  the original text. Words already written with asterisks pass
  unchanged. Czech and English words are covered.
- **BAN:** a moderator writes `ban <name>` (any letter case). The named
  person is logged out immediately and cannot log in under that name
  for 24 hours (other moderator) or 72 hours (SIR-J). The kicked person
  sees, in capitals on black: white
  `YOU HAVE JUST BEEN KICKED OUT OF THE CHAT BY A MODERATOR FOR 24 HOURS!`
  or red
  `YOU HAVE JUST BEEN KICKED OUT OF THE CHAT BY THE OWNER OF THE RADIO FOR 72 HOURS!!!`
  Under a different name they can log in again right away, but can be
  banned again.
- **`<CHAT>` heading:** green for everyone, red and clickable for
  SIR-J — clicking it asks `DELETE ALL?` and then clears the whole chat.
- **Midnight purge:** all chat messages are deleted every day at
  midnight, Europe/Prague time.

## Files

| File | What it is |
| --- | --- |
| `server.js` | Node.js server (no dependencies), serves the page + JSON API |
| `index.html` | The whole frontend (HTML/CSS/JS in one file) |
| `data.json` | Created on first run: messages, bans and sessions (JSON file) |
| `README.md` | This file |

## Run it locally

Requirements: Node.js 18 or newer. No `npm install` is needed — the
server uses only Node's built-in modules.

```bash
cd radio-legacy-public
node server.js
```

Then open http://localhost:3000 in a browser.

- Port: set with the `PORT` environment variable, e.g.
  `PORT=8080 node server.js`.
- Data is stored in `data.json` next to `server.js`. Delete that file
  (while the server is stopped) to wipe all messages, bans and logins.

## Deploy it on a generic Node host

Any host that runs a Node.js app from a folder works, for example
Render, Railway, Fly.io, or a small VPS. The steps are always the same:

1. Copy this whole folder to the host (or push it to a git repo the
   host deploys from).
2. Set the start command to `node server.js`.
3. Set the port the host gives you via the `PORT` environment variable
   (most hosts do this automatically).
4. Make sure `data.json` can be written where the app runs — if the
   host's filesystem is wiped on every deploy, chat history will reset
   with each deploy. On hosts with persistent disks, point the app at
   one, or accept that messages reset on redeploy (the midnight purge
   clears them daily anyway).

The app needs no database server, no build step and no secret keys.
Outbound access to the stream URL
(`https://hello.citrus3.com:2020/public/radiolegacy`) is used only by
each visitor's browser to play the radio, not by the server.

## Pointing a domain at it

Once it is deployed you get a public link from the host
(e.g. `https://radio-legacy.onrender.com`). To use your own address:

1. In your domain's DNS settings, add a CNAME record for the
   subdomain you want (e.g. `radio`) pointing at the host's address.
   For `sir-j.shop` that would give `radio.sir-j.shop`.
2. Add that custom domain in the host's dashboard (the host then
   issues the HTTPS certificate for it).
3. In the Shopify shop, add a button/link to that address (for example
   in the Radio Legacy section, `sir-j.shop/#radiolegacy`).

## API (for reference)

- `GET /api/state?token=…` — current user + messages (newest first)
- `POST /api/login` — `{role, nick, email?, color?}`
- `POST /api/logout`, `POST /api/change` — change e-mail (moderator) or name (listener)
- `POST /api/messages` — send a message, or a `ban <name>` command
- `POST /api/messages/:id/edit`, `POST /api/messages/:id/delete`
- `POST /api/clear` — SIR-J only, deletes all messages
