# Putting a Sillyhead server on the internet

Getting the server running takes one command (`docker compose up -d`, see
the [README](../README.md)). Letting friends elsewhere reach it is the part
that depends on your setup. This page lists the options, what each needs,
and the facts about the server that decide which ones work.

If you're using an AI assistant to set this up, point it at this page and
at [AGENTS.md](../AGENTS.md).

## What the server needs from any setup

Check every option against these. Most deployment problems come from one of
them.

1. **One process, one copy.** Rooms and games live in memory. There's no
   database and nothing to share between copies. Run exactly one instance:
   no autoscaling, no load balancing across replicas. Two copies would mean
   two separate sets of rooms, and players would land in different ones.
2. **Restarting ends every game in progress.** Update or redeploy when
   nobody's playing. Hosts that put idle apps to sleep, or restart them
   often (many free tiers), will cut games off.
3. **WebSockets.** The game runs over a long-lived WebSocket at `/ws`. The
   proxy or platform in front must pass WebSocket upgrades through and not
   close idle connections quickly (a few minutes is fine; the browser
   reconnects and resumes, but players notice).
4. **Served at the root of a domain or port.** The page and the socket are
   at `/` and `/ws`. Hosting under a sub-path like `example.com/sillyhead/`
   isn't supported. Use a subdomain (`cards.example.com`) or a port instead.
5. **HTTPS for phones.** It plays fine over plain HTTP, but installing it to
   a phone's home screen (the PWA) only works over HTTPS. The page picks
   `wss://` automatically when it's loaded over HTTPS.
6. **`TRUST_PROXY=1` behind a proxy.** The server limits connections and
   failed joins per IP address. Behind a proxy, every player seems to come
   from the proxy's address unless you set `TRUST_PROXY=1`. Then the server
   reads the **last** entry of `X-Forwarded-For`, which is the one your own
   proxy added. With two proxies in a row (say, a CDN in front of Caddy),
   that last entry is the CDN's address, so per-address limits apply per CDN
   node rather than per player. That's harmless for a group of friends;
   raise `MAX_CONNECTIONS_PER_IP` if it gets in the way.
7. **Light.** It uses about 100 MB of memory and barely any CPU, and runs
   happily on a Raspberry Pi. The Docker image builds for whatever CPU it's built on
   (x86 or ARM).

Without a proxy, don't set `TRUST_PROXY`: anyone could then fake their
address with the header.

## Choosing

| you have | easiest route |
|---|---|
| a computer at home that stays on (Pi, NAS, old laptop) | Tailscale Funnel, or Cloudflare Tunnel if you own a domain |
| a VPS (any cheap Linux server) | Docker plus Caddy, with a domain |
| neither, and want it hosted for you | a container platform that keeps one instance always on (see below) |
| just want to try it now | Cloudflare quick tunnel (temporary URL) |

None of these needs a port opened on your home router.

## Option A: Tailscale Funnel (home machine, no domain needed)

This is the route the original server uses, on a Raspberry Pi. Funnel
gives the machine a public HTTPS address like
`https://yourmachine.your-tailnet.ts.net`, with the certificate handled for
you. It's free for personal use.

1. Install Tailscale on the machine and log in. In the Tailscale admin
   console, enable HTTPS certificates and Funnel for your tailnet.
2. Run the game on a local-only port. In `compose.yaml`:

   ```yaml
   ports:
     - "127.0.0.1:8080:8080"
   environment:
     PORT: 8080
     TRUST_PROXY: "1"
   ```

3. Expose it: `sudo tailscale funnel --bg 8080`. That serves it on port
   443. Funnel only allows ports 443, 8443 and 10000; to use another one,
   for example because 443 is taken, use
   `sudo tailscale funnel --bg --https=10000 8080`. The `--bg` setting
   survives reboots.
4. `tailscale funnel status` shows the public URL.

Notes: the URL contains your machine and tailnet names, so you can't choose
it. When testing from a device that's also on your tailnet, traffic may go
over the tailnet rather than the public route; test from a phone on mobile
data with Tailscale off.

## Option B: Cloudflare Tunnel (home machine or VPS, your own domain)

`cloudflared` makes an outgoing connection to Cloudflare, which serves your
domain over HTTPS and passes WebSockets through. Free. The domain must use
Cloudflare for its DNS.

- **To try it now, no account:** `cloudflared tunnel --url http://localhost:8080`
  prints a random `https://….trycloudflare.com` address. It changes every
  time, so it's for testing only.
- **To keep it:** create a named tunnel in the Cloudflare dashboard (Zero
  Trust → Networks → Tunnels). Point a public hostname such as
  `cards.example.com` at `http://localhost:8080`, or at
  `http://sillyhead:8080` if `cloudflared` runs as a container on the same
  Docker network. Run the connector it gives you, ideally as another service
  in `compose.yaml`.

Set `TRUST_PROXY: "1"`. `cloudflared` adds the visitor's address to
`X-Forwarded-For` (Cloudflare also sends it in `CF-Connecting-IP`, which this
server doesn't read).

## Option C: VPS with Caddy (your own domain)

On any Linux server with a public IP and Docker. Point a DNS `A` record for
`cards.example.com` at the server's IP, and open ports 80 and 443.

Caddy gets and renews the HTTPS certificate itself, and handles WebSockets
and `X-Forwarded-For` without extra settings. Add it to `compose.yaml`:

```yaml
services:
  sillyhead:
    build: .
    restart: unless-stopped
    init: true
    environment:
      PORT: 8080
      TRUST_PROXY: "1"
    # no "ports:" here: only Caddy can reach it

  caddy:
    image: caddy:2
    restart: unless-stopped
    ports: ["80:80", "443:443"]
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy_data:/data

volumes:
  caddy_data:
```

And a `Caddyfile` next to it:

```
cards.example.com {
    reverse_proxy sillyhead:8080
}
```

**nginx instead of Caddy:** it needs the WebSocket headers spelled out, or
the game page loads but never connects:

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_read_timeout 1h;
}
```

## Option D: a container platform

Platforms that build from a `Dockerfile` (Fly.io, Railway, Render, Google
Cloud Run and others) can run it. This route hasn't been tested. The checklist
at the top is what matters:

- Keep **one instance, always running**: turn off scale-to-zero, auto-stop
  or sleeping, and cap the instance count at 1. On Cloud Run that means
  minimum and maximum instances of 1, and request timeouts set to the
  maximum, since a WebSocket counts as one long request.
- The app listens on `PORT`, which most platforms set for you.
- The platform's HTTPS proxy usually adds `X-Forwarded-For`: set
  `TRUST_PROXY=1`.
- Free tiers that sleep when idle will end games and make the first visit
  slow. A small paid instance, or a home machine, works better.

## Without Docker

Install Node.js 24 or later, then `npm ci && npm run build && npm start` in
the repository. To keep it running after a reboot, use a process manager.
On Linux with systemd, a unit like this (adjust the paths and user):

```ini
[Unit]
Description=Sillyhead server
After=network.target

[Service]
User=sillyhead
WorkingDirectory=/opt/sillyhead
ExecStart=/usr/bin/node src/server/main.ts
Environment=PORT=8080
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

Then put one of the options above in front of port 8080.

## Updating

```sh
git pull
docker compose up -d --build
```

Restarting ends games in progress, so do it when nobody's playing.
`docker image prune -f` clears out old images afterwards.

## Checking it works

- `curl -I https://cards.example.com/` should return `200`.
- Open the site on a phone **on mobile data** (off your home Wi-Fi), create
  a room, and join it from a second device. If the page loads but you can't
  create a room, WebSockets aren't getting through the proxy (see point 3 at
  the top).
- `docker compose logs -f sillyhead` shows the server's output.
