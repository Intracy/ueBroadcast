# ueBroadcast als Container (z. B. Synology Container Manager).
# Produktionen und Laufzeitdaten liegen im Volume /data und überstehen jedes Update.

# ---------- Oberfläche bauen ----------
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN node node_modules/vite/bin/vite.js build --logLevel warn

# ---------- Laufzeit ----------
FROM node:22-alpine
ENV NODE_ENV=production \
    TZ=Europe/Berlin \
    UEB_PORT=4400 \
    UEB_PRODUCTIONS_DIR=/data/productions \
    UEB_DATA_DIR=/data/state
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY server ./server
COPY shared ./shared
COPY productions ./productions
COPY --from=build /app/dist/web ./dist/web
VOLUME ["/data"]
EXPOSE 4400 4401
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s \
  CMD wget -qO- "http://127.0.0.1:${UEB_PORT}/api/health" >/dev/null || exit 1
CMD ["node", "node_modules/tsx/dist/cli.mjs", "server/index.ts"]
