# Stage 1: Build React frontend
FROM node:24-alpine AS client-builder
WORKDIR /app
COPY shared ./shared
COPY client/package*.json ./client/
RUN npm --prefix client ci
COPY client ./client
RUN npm --prefix client run build

# Stage 2: Build Fastify TypeScript backend
FROM node:24-alpine AS server-builder
WORKDIR /app
COPY shared ./shared
COPY server/package*.json ./server/
RUN npm --prefix server ci
COPY server ./server
RUN npm --prefix server run build
RUN npm --prefix server prune --omit=dev

# Stage 3: Minimal production runtime (multi-arch amd64 + arm64)
FROM node:24-alpine AS runtime
RUN apk add --no-cache openssl ffmpeg

WORKDIR /app
ENV NODE_ENV=production
ENV DATA_DIR=/data
ENV CLIENT_DIST_DIR=/app/client/dist
ENV HTTP_PORT=8080
ENV HTTPS_PORT=8443
ENV ENABLE_TLS=true

COPY --from=client-builder /app/client/dist ./client/dist
COPY --from=server-builder /app/server/dist ./server/dist
COPY --from=server-builder /app/server/node_modules ./server/node_modules
COPY --from=server-builder /app/server/package.json ./server/package.json
COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

VOLUME ["/data"]
EXPOSE 8080 8443

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/api/health || exit 1

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
