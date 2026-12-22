# Imagen oficial de Node, fijada por su huella: siempre se usa exactamente la misma.
FROM node:24.24.0-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS base
WORKDIR /app

# Las pruebas se ejecutan al construir. Si alguna falla, no hay imagen nueva y sigue la versión anterior.
FROM base AS test
COPY client/vendor ./client/vendor
COPY server ./server
COPY web ./web
COPY tests ./tests
RUN node --test "tests/*.test.ts"

FROM base
COPY --from=test /app/server ./server
COPY --from=test /app/web ./web
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
ENTRYPOINT ["node", "--permission", "--allow-fs-read=/app/*", "--allow-fs-read=/data", "--allow-fs-read=/data/*", "--allow-fs-write=/data", "--allow-fs-write=/data/*", "server/main.ts"]
