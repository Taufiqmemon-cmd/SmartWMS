# Local Docker

## Requirements and environment

Install Docker Desktop with Docker Compose v2. Copy `.env.docker.example` to
`.env.docker.local`; replace every placeholder with local-only values and keep
that file out of Git. For the local database profile, set `DATABASE_URL` to
the `postgres` service, using the same URL-encoded username, password, and
database as `LOCAL_POSTGRES_USER`, `LOCAL_POSTGRES_PASSWORD`, and
`LOCAL_POSTGRES_DB`. Do not put staging or production credentials in this
local configuration.

The backend also requires `WEB_ORIGINS` and `TRUST_PROXY_HOPS`. Set distinct
random values for `ADMIN_BOOTSTRAP_TOKEN` and `AUTH_RATE_LIMIT_HMAC_KEY`.
`SMARTWMS_AI_API_KEY` is optional and is only needed when using an external AI
provider.

Create the named database volume once (this does not erase an existing volume):

```powershell
docker volume create smartwms_published_preview_postgres_data
```

## Start, inspect, and stop

Run commands from the repository root:

```powershell
docker compose -f compose.yaml -f compose.local.yaml --env-file .env.docker.local up -d --build
docker compose -f compose.yaml -f compose.local.yaml --env-file .env.docker.local ps
docker compose -f compose.yaml -f compose.local.yaml --env-file .env.docker.local logs --tail 100 backend frontend postgres
docker compose -f compose.yaml -f compose.local.yaml --env-file .env.docker.local stop
```

The frontend is at `http://localhost:3001/login`; the backend health endpoint is
`http://localhost:4001/health`. PostgreSQL is only reachable by other services
on the Compose network. Its data volume is
`smartwms_published_preview_postgres_data`; do not use `docker compose down -v`
or remove that volume if the data must be retained.

The runtime images use the non-root Distroless Node 24 image (UID 65532).
The frontend uses Next.js standalone output; build tools and development
dependencies are not included in its runtime image. Distroless images do not
include a shell; inspect container output with `docker compose logs`. The
published images and Compose services target `linux/amd64`.

## Migrations

Apply migrations only to the intended local database. Build the migration-capable
stage (it contains the Prisma CLI; the production runtime image does not):

```powershell
docker build --target build -f apps/backend/Dockerfile -t smartwms-backend-migrate:local .
```

Run that image on the Compose network with an environment file that contains
only the local `DATABASE_URL`:

```powershell
docker run --rm --network smartwms_smartwms --env-file .env.docker.migrate --workdir /workspace --entrypoint npm smartwms-backend-migrate:local exec --workspace=backend -- prisma migrate deploy --schema prisma/schema.prisma
```

Remove the temporary migration image after use with
`docker image rm smartwms-backend-migrate:local`.

## Backup and restore

Write backups outside the repository and outside Docker images. For example,
create a custom-format dump inside the database container and copy it out:

```powershell
docker exec smartwms-postgres-1 sh -c 'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f /tmp/smartwms.dump'
docker cp smartwms-postgres-1:/tmp/smartwms.dump .\smartwms.dump
```

Keep the backup in access-controlled storage. Before restoring, verify the
backup with `pg_restore --list` and restore into a separate empty local database
or a newly created local volume. Do not use `pg_restore --clean` against a
database with data you need. Compare schema, migration history, and important
row counts before switching the application to a restored database.

## Images and release tags

Local Compose image names are `smartwms-backend:latest` and
`smartwms-frontend:latest`. A Docker Hub release uses:

- `taufiqmemon/smartwms-backend:1.0.2` and `:latest`
- `taufiqmemon/smartwms-frontend:1.0.2` and `:latest`

Measured local `linux/amd64` image sizes for this release are approximately
393 MiB for the backend and 290 MiB for the frontend.

Publish only after validating the exact release images, their runtime users,
health checks, and the absence of secrets. Health checks use `/health` for the
backend and `/login` for the frontend.

## Troubleshooting

- If the backend cannot connect to PostgreSQL, confirm its `DATABASE_URL` host
  is `postgres` (not `localhost`) and its database credentials match the local
  `LOCAL_POSTGRES_*` settings.
- If the database container is healthy but sign-in fails, verify migrations
  have been applied to this local database and check backend logs.
- If a volume name collision appears, inspect the existing volume and its
  contents before changing or removing anything.
- The database volume is intentionally persistent. Keep a verified backup
  before any restore or storage change.
