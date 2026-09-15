# syntax=docker/dockerfile:1

# ---------------------------------------------------------------------------
# deps: install all dependencies. No native build toolchain is needed here —
# the app uses Node's built-in `node:sqlite` module instead of a compiled
# native SQLite binding.
# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ---------------------------------------------------------------------------
# build: compile the React/Vite frontend into dist/
# ---------------------------------------------------------------------------
FROM deps AS build
COPY . .
RUN npm run build

# ---------------------------------------------------------------------------
# runtime: slim image with only production dependencies + the built app
# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY --from=deps /app/node_modules ./node_modules
RUN npm prune --omit=dev
COPY server ./server
COPY --from=build /app/dist ./dist

ENV PORT=3000
EXPOSE 3000
VOLUME ["/app/data", "/app/media"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://localhost:'+(process.env.PORT||3000)+'/api/site-settings').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/index.js"]
