# syntax=docker/dockerfile:1.26@sha256:ecfaec9ed6d810b56388c508f4121597bfbba70d41a6dfeee4d8cad5f295fc32
#
# The API (M12 plan 4.3; ADR-015). Built from the repository root:
#
#   docker build -f apps/api/Dockerfile -t rent/api .
#
# It runs the command tested locally and in CI, `tsx --tsconfig tsconfig.runtime.json src/main.ts`,
# with no .env file: every setting comes from the task's environment, and NODE_ENV is one of them
# (the API refuses to start without it). The same image runs the one-off tasks, for example the
# migrations (see the end of this file).
#
# The repository's layout is kept (/app/apps/api, /app/packages/*) rather than `pnpm deploy`'s:
# tsx applies tsconfig.runtime.json (legacy decorators for NestJS) only to the files its `include`
# names, ../../packages/*/src among them, and `pnpm deploy` moves the workspace packages into
# node_modules, where it would not apply. A filtered production install gives the same set of
# packages as `pnpm deploy --prod` would.

ARG NODE_IMAGE=node:24.22.2-trixie-slim@sha256:0820eaa85e07d0490446dd01d14707e17e6108a36988cf374899cd057eb3812d

# Every workspace manifest and the lockfile, and nothing else, so the install below is reused until
# one of them changes.
FROM ${NODE_IMAGE} AS manifests
WORKDIR /app
COPY . .
RUN find . -type f ! -name package.json ! -name pnpm-lock.yaml ! -name pnpm-workspace.yaml -delete \
  && find . -depth -type d -empty -delete

# pnpm, at the version and checksum package.json's packageManager names (Corepack verifies it).
# Its first run downloads pnpm's native binary, which pnpm checks against the npm registry's
# checksum and signature.
FROM ${NODE_IMAGE} AS pnpm
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    COREPACK_HOME=/corepack
WORKDIR /app
COPY package.json ./
RUN corepack enable && corepack install

# The API's production dependencies and its workspace packages', from the lockfile.
FROM pnpm AS deps
COPY --from=manifests /app ./
RUN --mount=type=cache,id=rent-pnpm-store,target=/pnpm/store,sharing=locked \
    pnpm install --frozen-lockfile --prod --filter '@rent/api...' --store-dir /pnpm/store
# Better Auth names drizzle-kit as an optional peer, and the workspace has it (packages/db
# generates migrations with it), so the install brings it in, with two old esbuild binaries of its
# own. Nothing here runs them: migrations are applied by drizzle-orm's migrator, and tsx carries the
# one esbuild the app runs. They are removed, which leaves that esbuild alone (checked below) and
# gives the image scan no unused, outdated binaries to report.
RUN keep="$(node -p "require(require.resolve('esbuild/package.json',{paths:[require('fs').realpathSync('apps/api/node_modules/tsx')]})).version")" \
  && find node_modules/.pnpm -maxdepth 1 \
    \( -name 'drizzle-kit@*' -o -name '@esbuild-kit+*' -o -name 'esbuild@*' -o -name '@esbuild+*' \) \
    ! -name "esbuild@$keep" ! -name "@esbuild+*@$keep" -exec rm -rf {} + \
  && test "$(find node_modules/.pnpm -maxdepth 1 -name 'esbuild@*' | wc -l)" -eq 1 \
  && apps/api/node_modules/.bin/tsx --eval 'process.exit(0)'

FROM deps AS app
# tsconfig.runtime.json extends @rent/config's tsconfig, a dev dependency, so only its tsconfig files
# are copied, and linked where Node's resolution finds them.
COPY packages/config/package.json packages/config/
COPY packages/config/tsconfig packages/config/tsconfig
RUN mkdir -p node_modules/@rent && ln -s ../../packages/config node_modules/@rent/config
COPY packages/contracts packages/contracts
COPY packages/db packages/db
COPY packages/documents packages/documents
COPY packages/domain packages/domain
COPY packages/integrations packages/integrations
COPY packages/server packages/server
COPY apps/api apps/api
# The app's user reads every source file; a file a working tree holds with a narrow mode (0600)
# would otherwise fail at its first import.
RUN find packages apps -path '*/node_modules' -prune -o -exec chmod a+rX {} +

FROM ${NODE_IMAGE} AS runtime
# tini reaps child processes and passes signals on (ECS stops a task with SIGTERM). npm, npx,
# Corepack and Yarn ship with the Node image and nothing here runs them, so they are removed.
# Debian's security fixes published since the base image was built come first: the image scan
# fails on any high or critical finding that has a fix.
RUN apt-get update \
  && apt-get upgrade -y \
  && apt-get install -y --no-install-recommends tini \
  && rm -rf /var/lib/apt/lists/* \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
# Amazon RDS's certificate bundle, so DATABASE_SSLMODE=verify-full can verify the database
# (M12 decision 6). Pinned by checksum: a new bundle from AWS fails the build until it is reviewed.
# The folder is made first: ADD would create it with the file's mode, which a directory cannot use.
RUN mkdir -p -m 0755 /etc/ssl/certs
ADD --checksum=sha256:90a6f1a7978a1b1b096dca6c57511ca48d3b8cf052f8e704baf358f34ea2f21b --chmod=0644 \
  https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /etc/ssl/certs/rds-global-bundle.pem
ENV NODE_EXTRA_CA_CERTS=/etc/ssl/certs/rds-global-bundle.pem
# Owned by root and read-only to the app's user. The only writable path the app needs is /tmp
# (tsx's transform cache); the task mounts it, so the root filesystem can be read-only.
COPY --from=app /app /app
WORKDIR /app/apps/api
USER 1000:1000
# The API listens on API_BASE_URL's port, or 3000 when the URL names none (https in AWS).
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
  CMD ["node", "-e", "const p=new URL(process.env.API_BASE_URL).port||3000;fetch(`http://127.0.0.1:${p}/health/live`,{signal:AbortSignal.timeout(8000)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node_modules/.bin/tsx", "--tsconfig", "tsconfig.runtime.json", "src/main.ts"]

# One-off tasks with this image (M12 plan 4.4), each the command its package script runs locally,
# without the .env file. None of them needs DATABASE_URL: each also takes the URL's parts.
#   RDS roles (`pnpm --filter @rent/db bootstrap:rds`, once, as the RDS master user):
#     sh -c 'cd /app/packages/db && /app/apps/api/node_modules/.bin/tsx src/cli/bootstrap-rds.ts'
#   migrations (`pnpm db:migrate`, before every rollout, as rent_owner):
#     sh -c 'cd /app/packages/db && /app/apps/api/node_modules/.bin/tsx src/cli/migrate.ts &&
#       cd /app/packages/server && /app/apps/api/node_modules/.bin/tsx scripts/jobs-migrate.ts'
#   first platform admin (`pnpm platform:bootstrap`):
#     sh -c 'cd /app/packages/server && /app/apps/api/node_modules/.bin/tsx
#       --tsconfig tsconfig.runtime.json scripts/platform-bootstrap.ts'
