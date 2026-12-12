# Announces a .local name (default battleship.local) on the home network,
# using the avahi-daemon that already runs on the host (talks to it over D-Bus).
FROM alpine:3.21
RUN apk add --no-cache avahi-tools iproute2
COPY announce.sh /announce.sh
RUN chmod +x /announce.sh
CMD ["/announce.sh"]
