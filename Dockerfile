# The self-hosted sync server (server/serve.ts) with the web app it serves. Used by fly.toml; any Docker host works:
#   docker run -e ANNOTO_PASSWORD=… -v annoto:/data -p 8080:8080 <image>
# A server with no public address needs its own TLS certificate: build the `with-caddy` target with the Caddy DNS
# module of your DNS provider (any github.com/caddy-dns/<name>), and run it with ANNOTO_DOMAIN and ACME_DNS set
# (deploy/start.sh, deploy/Caddyfile, docs/self-hosting/docker.md):
#   docker build --target with-caddy --build-arg CADDY_DNS=cloudflare .
FROM --platform=$BUILDPLATFORM node:26-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm run build:server

# The server needs only Node's own modules (node:sqlite, node:http): no node_modules at run time.
FROM node:26-slim AS runtime
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-server ./dist-server
COPY deploy/start.sh ./start.sh
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080 ANNOTO_VAULT=/data/vault.db
EXPOSE 8080
CMD ["./start.sh"]

FROM caddy:2.11.9-builder AS caddy
ARG CADDY_DNS
RUN xcaddy build --with "github.com/caddy-dns/${CADDY_DNS:?pass --build-arg CADDY_DNS=<your DNS provider module>}"

FROM runtime AS with-caddy
COPY --from=caddy /usr/bin/caddy /usr/local/bin/caddy
COPY deploy/Caddyfile /etc/caddy/Caddyfile

# The default target: the server alone, behind the host's TLS (Fly's, Caddy's, Tailscale's).
FROM runtime AS plain
