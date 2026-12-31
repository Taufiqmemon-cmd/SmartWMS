FROM node:24-bookworm-slim AS build

WORKDIR /workspace
ENV DATABASE_URL=postgresql://build:build@127.0.0.1:5432/smartwms?schema=public

RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY . .
RUN npm ci --workspace=backend --include-workspace-root
RUN npm exec --workspace=backend -- prisma generate --schema prisma/schema.prisma
RUN npm run build --workspace=backend && test -f apps/backend/dist/auth/public.decorator.js

FROM build AS production-deps
RUN npm prune --omit=dev --omit=optional --workspace=backend --include-workspace-root

FROM gcr.io/distroless/nodejs24-debian13:nonroot AS runtime

ENV NODE_ENV=production
ENV PORT=4001
WORKDIR /app

COPY --from=production-deps --chown=65532:65532 /workspace/node_modules ./node_modules
COPY --from=production-deps --chown=65532:65532 /workspace/package.json ./package.json
COPY --from=production-deps --chown=65532:65532 /workspace/apps/backend/package.json ./apps/backend/package.json
COPY --from=production-deps --chown=65532:65532 /workspace/apps/backend/dist ./apps/backend/dist
COPY --from=production-deps --chown=65532:65532 /workspace/packages ./packages

USER 65532:65532
EXPOSE 4001
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:4001/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
CMD ["apps/backend/dist/main.js"]
