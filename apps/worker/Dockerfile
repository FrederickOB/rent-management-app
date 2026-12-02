# syntax=docker/dockerfile:1.26@sha256:ecfaec9ed6d810b56388c508f4121597bfbba70d41a6dfeee4d8cad5f295fc32
#
# The worker (M12 plan 4.3; ADR-015): jobs, the outbox relay, schedulers and PDF rendering. Built
# from the repository root:
#
#   docker build -f apps/worker/Dockerfile -t rent/worker .
#
# It runs the command tested locally and in CI, `tsx --tsconfig tsconfig.runtime.json src/main.ts`,
# with no .env file: every setting comes from the task's environment, NODE_ENV among them. It
# carries Chromium's headless shell at the version the repository's Playwright pins, for the PDF
# renderer (packages/documents, ADR-006). The layout is the repository's, for the reason the API's
# Dockerfile gives.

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

# The worker's production dependencies and its workspace packages', from the lockfile.
FROM pnpm AS deps
COPY --from=manifests /app ./
RUN --mount=type=cache,id=rent-pnpm-store,target=/pnpm/store,sharing=locked \
    pnpm install --frozen-lockfile --prod --filter '@rent/worker...' --store-dir /pnpm/store
# As in the API's image: drizzle-kit, an optional peer of Better Auth, and its two old esbuild
# binaries are never run here (tsx carries the one esbuild the worker runs), so they are removed.
RUN keep="$(node -p "require(require.resolve('esbuild/package.json',{paths:[require('fs').realpathSync('apps/worker/node_modules/tsx')]})).version")" \
  && find node_modules/.pnpm -maxdepth 1 \
    \( -name 'drizzle-kit@*' -o -name '@esbuild-kit+*' -o -name 'esbuild@*' -o -name '@esbuild+*' \) \
    ! -name "esbuild@$keep" ! -name "@esbuild+*@$keep" -exec rm -rf {} + \
  && test "$(find node_modules/.pnpm -maxdepth 1 -name 'esbuild@*' | wc -l)" -eq 1 \
  && apps/worker/node_modules/.bin/tsx --eval 'process.exit(0)'

FROM deps AS app
COPY packages/config/package.json packages/config/
COPY packages/config/tsconfig packages/config/tsconfig
RUN mkdir -p node_modules/@rent && ln -s ../../packages/config node_modules/@rent/config
COPY packages/contracts packages/contracts
COPY packages/db packages/db
COPY packages/documents packages/documents
COPY packages/domain packages/domain
COPY packages/integrations packages/integrations
COPY packages/server packages/server
COPY apps/worker apps/worker
# The app's user reads every source file; a file a working tree holds with a narrow mode (0600)
# would otherwise fail at its first import.
RUN find packages apps -path '*/node_modules' -prune -o -exec chmod a+rX {} +

FROM ${NODE_IMAGE} AS runtime
# Debian's security fixes published since the base image was built come first: the image scan
# fails on any high or critical finding that has a fix.
RUN apt-get update \
  && apt-get upgrade -y \
  && apt-get install -y --no-install-recommends tini \
  && rm -rf /var/lib/apt/lists/*
# Chromium's headless shell and the system libraries it needs, installed by the Playwright the
# lockfile pins (packages/documents), so the version always matches. Before the app's files, so a
# code change does not download Chromium again.
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN --mount=type=bind,from=deps,source=/app,target=/deps \
    /deps/packages/documents/node_modules/.bin/playwright install --with-deps --only-shell chromium \
  && rm -rf /var/lib/apt/lists/* \
  && chmod -R a+rX /ms-playwright
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
RUN mkdir -p -m 0755 /etc/ssl/certs
ADD --checksum=sha256:90a6f1a7978a1b1b096dca6c57511ca48d3b8cf052f8e704baf358f34ea2f21b --chmod=0644 \
  https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /etc/ssl/certs/rds-global-bundle.pem
ENV NODE_EXTRA_CA_CERTS=/etc/ssl/certs/rds-global-bundle.pem
COPY --from=app /app /app
WORKDIR /app/apps/worker
USER 1000:1000
# The only writable path is /tmp, which the task mounts: tsx's transform cache, and Chromium's
# profile and its home.
ENV HOME=/tmp
# The worker has no port. This checks that its process is running and not a zombie; whether it is
# doing its work is the heartbeat's job (`/health/worker` on the API, which the uptime monitor
# watches), so a database outage does not restart every worker.
HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
  CMD ["node", "-e", "const f=require('fs');const me=String(process.pid);process.exit(f.readdirSync('/proc').some(d=>{if(!/^[0-9]+$/.test(d)||d===me)return false;try{return f.readFileSync(`/proc/${d}/cmdline`,'utf8').includes('src/main.ts')&&!/\\) [ZX] /.test(f.readFileSync(`/proc/${d}/stat`,'utf8'))}catch{return false}})?0:1)"]
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node_modules/.bin/tsx", "--tsconfig", "tsconfig.runtime.json", "src/main.ts"]
