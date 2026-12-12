# Battleship (local server)

This is an AI build, human managed code base. If you don't like that, don't use it.

I offer no support or guarantee it's safe or functional, and am building it as an exploration of AI coding - do with that what you will.

---

Battleship for 1 or 2 players on a PC or phone, served from your own home server. It runs in the web browser, so there is nothing to install on the devices you play on.

## House rules

- Turn based: players take one shot each, in turn.
- Board: columns A to K, rows 1 to 9.
- Ships go across or down, never diagonally. Ships may touch, but they can't overlap.
- Standard fleet: ships of 5, 4, 3, 3 and 2 studs.
- Or build your own fleet from ships of 2 to 5 studs, up to 17 studs in total. Both players use the same fleet.

## Ways to play

The first screen asks **Who are you playing?**

- **The computer.** Pick **Easy** (fires mostly at random) or **Hard** (hunts your ships down after every hit).
- **A friend on this device.** Pass-and-play: hand the phone or PC back and forth between turns. A hand-over screen hides your ships while you swap.
- **A friend on another device.** Any phone or PC on your home network. One player chooses **Start a new game** and gets a 4-letter code (and a link to share). The other player types the code into the **Join game** box on the first screen, or just opens the link.

For games on two devices the server keeps the real game, so neither device ever sees the other player's ships. If a page is refreshed or a phone drops off Wi-Fi, it rejoins the game by itself.

## Standard or Enhanced

The first screen also asks for the **Game type**. It applies to every way to play (vs the computer, pass-and-play and two devices). For two-device games the player who starts the game picks it.

- **Standard** is classic Battleship: one shot a turn, exactly as above.
- **Enhanced** gives each player three special actions to help find ships. Each one can be used once per game, and using it takes your whole turn (you don't fire that turn).
  - **Radar scan.** Pick a 3×3 square. You're told how many hidden ship sections are in it.
  - **Air flyover.** Pick a whole row or column. You're told how many hidden ship sections lie under the flight path.
  - **Sonar ping.** Pick one square. You're told how many steps away (across and down, no diagonals) the nearest hidden ship section is. 0 means "Contact!": a ship is right there.

  Scans count only ship sections that haven't been hit yet. A scan isn't a shot, so you can still fire at the squares it covered. Results are shaded on enemy waters: amber where ships were found, striped where the water is proven empty, with the number in the middle of the radar square, beside the flyover's row or column letter, or on the sonar square. A list under the board keeps every result. Your opponent sees which action you used and where, but not what it found. On your own board, a dashed outline shows where your opponent has scanned.

  The computer uses its actions too. Hard scans while it has no leads and uses the results to aim; Easy uses them now and then at random. In two-device games the server works out every answer from the hidden board and sends back only the number, so no ship positions leak.

## Placing your ships

- Drag a ship from your fleet onto the board. You can grab it anywhere on its row in the fleet list, and on a phone one touch is enough to start dragging. Drag a placed ship off the board to put it back.
- While you drag, the ship turns green where it fits and red where it doesn't.
- Tap a placed ship, or press **R**, to turn it between across and down. The selected ship has a gold outline.
- **Random** places the whole fleet for you, and **Clear** starts again.

## How the ships look

Ships are drawn as small warships with a pointed bow, gun turrets and a bridge at the stern. A hit leaves a red mark on the ship, and a sunk ship turns into a dark wreck. You can't see enemy ships until you sink them; then the whole wreck shows on their board.

## Run it on your own computer

You need [Node.js](https://nodejs.org) 20 or newer. There are no other installs (no npm packages).

```sh
npm start
```

Then open http://localhost:3000 in a browser. Set `PORT` to use another port. Run the automated checks with `npm test`.

## Run it on a home server with Docker Compose

You need Docker with the Compose plugin.

```sh
git clone https://github.com/PSGames2188/Battleship-local-server.git
cd Battleship-local-server
docker compose up -d --build
```

Then open `http://<server-ip>:3000` from any PC or phone on your network. On Linux, `hostname -I` shows the server's IP (use the first address).

- Stop it: `docker compose down`
- See its logs: `docker compose logs -f`
- Use another port: change the left-hand `3000` in `docker-compose.yml`.

The container starts again by itself after a reboot unless you stop it.

Tips:

- **Firewall.** If other devices can't reach the game and the server uses ufw, open the port: `sudo ufw allow 3000/tcp`.
- **Folder.** Clone this repo into its own folder, not inside another Docker Compose project's folder, or Compose can mix the two projects up.

## Updating

In the repo folder on the server:

```sh
git pull && docker compose up -d --build
```

Games are kept in memory only, so updating or restarting the container ends any game in progress.

## Homelab extra: http://battleship.local through Caddy

Optional. Instead of `http://<server-ip>:3000`, the game can be served at **http://battleship.local**, with no port and no certificate warnings. This uses an extra compose file, `docker-compose.homelab.yml`, which:

- adds a small **mDNS announcer** container (`battleship-mdns`). It asks the server's own avahi-daemon to announce `battleship.local` on the home network, so phones and PCs find it without a DNS server.
- stops publishing port 3000 on the host and puts the game on a shared Docker network called `web`. A Caddy container on the same network sends `http://battleship.local` to `battleship:3000`. Port 3000 on the server is then free for other apps.

Setup, once:

1. Check avahi is running on the server: `systemctl is-active avahi-daemon` should print `active`. If not, run `sudo apt install avahi-daemon`.
2. Create the shared network: `docker network create web`
3. Put your Caddy container on it. In Caddy's compose file, give the Caddy service `networks: [default, web]` (keep any networks it already has) and add `web: {external: true}` under a top-level `networks:`.
4. Add this block to your Caddyfile (it's also in `caddy/battleship.Caddyfile`), then run `docker compose up -d` in Caddy's folder:

   ```
   http://battleship.local {
   	reverse_proxy battleship:3000
   }
   ```

   The `http://` part matters: it tells Caddy not to get a certificate or redirect to HTTPS.
5. In this repo's folder, turn on the homelab file and restart:

   ```sh
   echo "COMPOSE_FILE=docker-compose.yml:docker-compose.homelab.yml" > .env
   docker compose up -d --build
   ```

The normal update command keeps working, because `.env` tells Compose to use both files.

Tips:

- **Browser goes to https and fails.** If a browser once saw an HTTPS redirect for `battleship.local`, it may remember it. Open the address in a private (incognito) tab, or clear that site's data.
- **Wrong address announced.** The announcer works out the server's LAN address by itself. If it picks the wrong one, set `MDNS_IP=<server-ip>` in `.env`. `MDNS_NAME` changes the name.
- **Old Android phones** may not open `.local` names. To keep `http://<server-ip>:3000` working as well, see the comment on `ports:` in `docker-compose.homelab.yml`.

## What's where

- `shared/game.js`: all the game rules. It runs in the browser and on the server.
- `shared/specials.js`: the Enhanced game's special actions.
- `shared/ai.js`: the computer opponent (Easy and Hard).
- `public/`: the browser game screens.
- `server/`: the web server and the two-device game rooms (`rooms.js`).
- `server.js`: starts the server.
- `mdns/`, `caddy/`, `docker-compose.homelab.yml`: the optional homelab extra.
- `test/`: automated checks.

## Licence

GPL-3.0. See [LICENSE](LICENSE).
