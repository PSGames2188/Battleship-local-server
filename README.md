# Battleship (local server)

Battleship for 1–2 players on PC or phone, served from a home server.

## House rules

- Turn based: players take one shot each, in turn.
- Board: columns A–K, rows 1–9.
- Ships go across or down, never diagonally. Ships may touch but not overlap.
- Standard fleet: ships of 5, 4, 3, 3 and 2 studs.
- Or build your own fleet from ships of 2–5 studs, up to 17 studs in total.

## Run it

You need [Node.js](https://nodejs.org) 20 or newer. No other installs are needed.

```sh
npm start
```

Then open http://localhost:3000 in a browser. Set `PORT` to use another port.

## Run it with Docker Compose (home server)

You need Docker with the Compose plugin. On Linux Mint:

```sh
git clone https://github.com/PSGames2188/Battleship-local-server.git
cd Battleship-local-server
docker compose up -d --build
```

Then open `http://<server-ip>:3000` from any PC or phone on your network.
Find the server's IP with `hostname -I` (use the first address).

- Update to the latest version: `git pull && docker compose up -d --build`
- Stop it: `docker compose down`
- See its logs: `docker compose logs -f`
- Use another port: change the left-hand `3000` in `docker-compose.yml`.

The container restarts by itself after a reboot unless you stop it.

## Test it

```sh
npm test
```

## Layout

- `shared/game.js`: all the game rules. It runs in the browser and in Node, so the LAN server can reuse it.
- `public/`: the browser game screens.
- `server.js`: a small web server that serves the game.
- `test/`: automated checks for the rules.

## Roadmap

1. Core game in the browser (this step). For now you play against a practice opponent that fires at random.
2. Computer opponent (easy and hard) and same-device two-player mode.
3. Two players on separate devices over the home network.
4. Polish for the home server (Docker Compose is already included).

## Licence

GPL-3.0. See [LICENSE](LICENSE).
