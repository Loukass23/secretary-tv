# Secretary Manager (docs/manager.md). Build from the repository root:
#   docker build -f packages/manager/Dockerfile -t secretary-manager .
FROM node:24-slim AS build
WORKDIR /app
RUN npm install -g pnpm@12.8.1
COPY . .
RUN pnpm install --frozen-lockfile --filter "@secretary/manager-web..." && pnpm --filter @secretary/manager-web build

# Only what the server runs with. sharp brings its own library for this system, so both stages use the same base.
FROM node:24-slim AS deps
WORKDIR /app
RUN npm install -g pnpm@12.8.1
COPY . .
RUN pnpm install --frozen-lockfile --prod --filter "@secretary/manager..."

FROM node:24-slim
WORKDIR /app
COPY package.json ./
COPY packages/nuvio/package.json packages/nuvio/
COPY packages/nuvio/src packages/nuvio/src
COPY packages/edge/package.json packages/edge/
COPY packages/edge/src packages/edge/src
COPY packages/mdblist/package.json packages/mdblist/
COPY packages/mdblist/src packages/mdblist/src
COPY packages/meta/package.json packages/meta/
COPY packages/meta/src packages/meta/src
COPY packages/presets/package.json packages/presets/
COPY packages/presets/src packages/presets/src
COPY packages/youtube/package.json packages/youtube/
COPY packages/youtube/src packages/youtube/src
COPY packages/manager/package.json packages/manager/
COPY packages/manager/src packages/manager/src
COPY --from=build /app/packages/manager-web/dist packages/manager-web/dist
# pnpm's links stay links: @secretary/nuvio is then packages/nuvio, and Node only runs TypeScript outside node_modules.
COPY --from=deps /app/node_modules node_modules
COPY --from=deps /app/packages/manager/node_modules packages/manager/node_modules
# Edge's own links: its MDBList and sync code, which the manager runs, load @secretary/mdblist.
COPY --from=deps /app/packages/edge/node_modules packages/edge/node_modules
RUN mkdir -p /data && chown node:node /data

USER node
ENV NODE_ENV=production PORT=7100 MANAGER_DATA=/data
EXPOSE 7100
VOLUME /data
HEALTHCHECK --interval=60s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://localhost:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "packages/manager/src/main.ts"]
