# Stage 1: Build React frontend
# Результат обоих этапов сборки — чистый JS без нативных модулей, поэтому собираем их на родной
# архитектуре: под эмуляцией arm64 npm и Vite работают в разы дольше
FROM --platform=$BUILDPLATFORM node:24-alpine AS client-builder
WORKDIR /app
COPY shared ./shared
COPY client/package*.json ./client/
RUN npm --prefix client ci
COPY client ./client
RUN npm --prefix client run build

# Bundle on-device MediaPipe WASM runtime + Hand/Pose models AND Spotify Basic Pitch (~1MB) model
# right into the Docker image so ALL neural networks run 100% locally in LAN without internet!
RUN mkdir -p /app/client/dist/mediapipe/wasm /app/client/dist/mediapipe/models /app/client/dist/basic-pitch \
 && cp /app/client/node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_* /app/client/dist/mediapipe/wasm/ \
 && cp -r /app/client/node_modules/@spotify/basic-pitch/model /app/client/dist/basic-pitch/model \
 && wget -qO /app/client/dist/mediapipe/models/hand_landmarker.task \
      "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task" \
 && wget -qO /app/client/dist/mediapipe/models/pose_landmarker_lite.task \
      "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task"

# Stage 2: Build Fastify TypeScript backend
FROM --platform=$BUILDPLATFORM node:24-alpine AS server-builder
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
