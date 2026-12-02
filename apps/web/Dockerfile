# syntax=docker/dockerfile:1.26@sha256:ecfaec9ed6d810b56388c508f4121597bfbba70d41a6dfeee4d8cad5f295fc32
#
# The web app (M12 plan 4.3; ADR-015): Next.js's standalone output, which holds only the files the
# server needs. Built from the repository root:
#
#   docker build -f apps/web/Dockerfile -t rent/web .
#
# Build arguments, both fixed into the build by Next.js:
# - API_BASE_URL: where the server reaches the API. The /api/auth and /api/v1 rewrites are resolved
#   when the app is built (next.config.ts), so it is a build setting; it is also the runtime default.
#   An internal name, the same in staging and production (ADR-015), so one image serves both.
# - HSTS_INCLUDE_SUBDOMAINS: `on` once every subdomain is served over HTTPS (M12 plan 4.2).

ARG NODE_IMAGE=node:24.22.2-trixie-slim@sha256:0820eaa85e07d0490446dd01d14707e17e6108a36988cf374899cd057eb3812d

FROM ${NODE_IMAGE} AS manifests
WORKDIR /app
COPY . .
RUN find . -type f ! -name package.json ! -name pnpm-lock.yaml ! -name pnpm-workspace.yaml -delete \
  && find . -depth -type d -empty -delete

FROM ${NODE_IMAGE} AS pnpm
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    COREPACK_HOME=/corepack
WORKDIR /app
COPY package.json ./
RUN corepack enable && corepack install

# Everything the build needs, dev dependencies included; none of it reaches the final image.
FROM pnpm AS deps
COPY --from=manifests /app ./
RUN --mount=type=cache,id=rent-pnpm-store,target=/pnpm/store,sharing=locked \
    pnpm install --frozen-lockfile --filter '@rent/web...' --store-dir /pnpm/store

FROM deps AS build
COPY packages/config packages/config
COPY packages/contracts packages/contracts
COPY packages/domain packages/domain
COPY apps/web apps/web
ARG API_BASE_URL=http://api.rent.internal:3000
ARG HSTS_INCLUDE_SUBDOMAINS=
# NEXT_STANDALONE selects the standalone output (next.config.ts); local and CI builds leave it unset.
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    NEXT_STANDALONE=1 \
    API_BASE_URL=${API_BASE_URL} \
    HSTS_INCLUDE_SUBDOMAINS=${HSTS_INCLUDE_SUBDOMAINS}
RUN pnpm --filter @rent/web build

FROM ${NODE_IMAGE} AS runtime
# Debian's security fixes published since the base image was built come first: the image scan
# fails on any high or critical finding that has a fix.
RUN apt-get update \
  && apt-get upgrade -y \
  && apt-get install -y --no-install-recommends tini \
  && rm -rf /var/lib/apt/lists/* \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
# The standalone server with the files it traced, and the static assets it serves.
COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static ./apps/web/.next/static
WORKDIR /app/apps/web
USER 1000:1000
ARG API_BASE_URL=http://api.rent.internal:3000
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    API_BASE_URL=${API_BASE_URL} \
    PORT=3000 \
    HOSTNAME=0.0.0.0
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT||3000}/health`,{signal:AbortSignal.timeout(8000)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "server.js"]
