#!/bin/sh
# Publish MDNS_NAME -> this server's LAN address via the host's avahi-daemon.
# Runs in the host's network namespace, so it can see the real LAN address.
set -eu
NAME="${MDNS_NAME:-battleship.local}"
IP="${MDNS_IP:-}"

if [ -z "$IP" ]; then
  # The address the host would use to reach the internet = its LAN address.
  IP="$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -n1)"
fi
if [ -z "$IP" ]; then
  echo "Could not work out this server's LAN address. Set MDNS_IP in .env." >&2
  exit 1
fi

echo "Announcing $NAME -> $IP"
# -R: don't also publish a reverse (address -> name) record, so the server's
# own hostname keeps owning its address. Stays running; if avahi restarts it
# exits and Docker starts it again.
exec avahi-publish -a -R "$NAME" "$IP"
