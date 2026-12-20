FROM node:24-slim AS base
WORKDIR /app
# Asking for the version installs pnpm, as pinned in package.json.
COPY package.json ./
RUN corepack enable && pnpm --version

FROM base AS build
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build

# The server runs from source, so it needs its workspace packages next to it.
FROM base
ENV NODE_ENV=production
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server apps/server
COPY packages packages
RUN pnpm install --frozen-lockfile --prod --filter "@tiltball/server..."
COPY --from=build /app/apps/game/dist apps/game/dist
COPY --from=build /app/apps/controller/dist apps/controller/dist
USER node
EXPOSE 8080
CMD ["node", "apps/server/src/index.ts"]
