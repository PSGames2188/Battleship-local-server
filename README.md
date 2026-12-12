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
4. Docker Compose deployment for the home server.

## Licence

GPL-3.0. See [LICENSE](LICENSE).
