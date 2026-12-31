FROM node:24-bookworm-slim AS build

WORKDIR /workspace
ARG NEXT_PUBLIC_API_URL=/api/v1
ARG BACKEND_URL=http://backend:4001
ENV NEXT_TELEMETRY_DISABLED=1
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}
ENV BACKEND_URL=${BACKEND_URL}

COPY . .
RUN npm ci --workspace=client --workspace=@smartwms/shared-utils --include-workspace-root \
  && test -d node_modules/@img/sharp-linux-x64 \
  && test -d node_modules/@img/sharp-libvips-linux-x64
RUN npm run build --workspace=client && test -f apps/client/.next/standalone/apps/client/server.js

FROM gcr.io/distroless/nodejs24-debian13:nonroot AS runtime

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
WORKDIR /workspace

COPY --from=build --chown=65532:65532 /workspace/apps/client/.next/standalone ./
COPY --from=build --chown=65532:65532 /workspace/node_modules/@img/sharp-linux-x64 ./node_modules/@img/sharp-linux-x64
COPY --from=build --chown=65532:65532 /workspace/node_modules/@img/sharp-libvips-linux-x64 ./node_modules/@img/sharp-libvips-linux-x64
COPY --from=build --chown=65532:65532 /workspace/apps/client/.next/static ./apps/client/.next/static
COPY --from=build --chown=65532:65532 /workspace/apps/client/public ./apps/client/public

USER 65532:65532
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:3000/login').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
CMD ["apps/client/server.js"]
