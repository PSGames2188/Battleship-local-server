This is an AI build, human managed code base. If you don't like that, don't use it.

I offer no support or guarantee it's safe or functional, and am building it as an exploration of AI coding - do with that what you will.

## Playing on two devices

Choose **A friend on another device**, then **Start a new game**. You get a 4-letter code (and a link). On the other phone or PC, open the same address, choose **Join a friend's game** and type the code, or just open the link. The server keeps the real game, so neither device ever receives the other player's ship positions. If a page is refreshed or a phone drops off Wi-Fi, it rejoins the game automatically. Games are kept in memory, so restarting the container ends any game in progress.

Update the server with:

```
cd ~/Battleship-local-server && git pull && docker compose up -d --build
```

## Homelab: http://battleship.local through Caddy

Optional. Instead of `http://<server-ip>:3000`, the game can be served at **http://battleship.local** with no port and no certificate warnings. Two extra pieces do this (in `docker-compose.homelab.yml`):

- **battleship-mdns** asks the server's own avahi-daemon to announce `battleship.local` on the home network (mDNS, UDP 5353), so phones and PCs find it without any DNS server.
- The game stops publishing port 3000 on the host and joins a shared Docker network called `web`. An existing Caddy container on the same network sends `http://battleship.local` to `battleship:3000`. Port 3000 on the server is then free for other apps.

Setup, once:

1. Check avahi is running on the server: `systemctl is-active avahi-daemon` should print `active` (otherwise `sudo apt install avahi-daemon`).
2. Create the shared network: `docker network create web`
3. Put your Caddy container on it: in Caddy's compose file, give the Caddy service `networks: [default, web]` (keep any networks it already had) and add `web: {external: true}` under a top-level `networks:`.
4. Paste the block from `caddy/battleship.Caddyfile` into your Caddyfile, then run `docker compose up -d` in Caddy's folder.
5. In this folder: `echo "COMPOSE_FILE=docker-compose.yml:docker-compose.homelab.yml" > .env && docker compose up -d --build`

The normal update command keeps working, because `.env` tells Compose to use both files. To get `http://<server-ip>:3000` back as a fallback, see the comment on `ports:` in `docker-compose.homelab.yml`. Some older Android phones can't open `.local` names; use the fallback port on those.
