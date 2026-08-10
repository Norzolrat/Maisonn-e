# ── Étape de compilation ──────────────────────────────────────────────────────
FROM node:22-alpine AS build

WORKDIR /app

# Les dépendances d'abord : cette couche ne se reconstruit que si le lockfile change.
COPY package.json package-lock.json* ./
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build

# ── Image finale ──────────────────────────────────────────────────────────────
# Caddy seul. Ni Node, ni sources, ni node_modules, ni secret (§3.1, §9).
FROM caddy:2-alpine

COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv

EXPOSE 80 443
