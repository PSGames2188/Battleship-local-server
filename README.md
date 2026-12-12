This is an AI build, human managed code base. If you don't like that, don't use it.

I offer no support or guarantee it's safe or functional, and am building it as an exploration of AI coding - do with that what you will.

## Playing on two devices

Choose **A friend on another device**, then **Start a new game**. You get a 4-letter code (and a link). On the other phone or PC, open the same address, choose **Join a friend's game** and type the code, or just open the link. The server keeps the real game, so neither device ever receives the other player's ship positions. If a page is refreshed or a phone drops off Wi-Fi, it rejoins the game automatically. Games are kept in memory, so restarting the container ends any game in progress.

Update the server with:

```
cd ~/Battleship-local-server && git pull && docker compose up -d --build
```
