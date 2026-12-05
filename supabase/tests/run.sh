#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
database="veterok-rls-test-$$"
docker run --rm -d --name "$database" -e POSTGRES_PASSWORD=disposable_fixture_only postgres:16-alpine >/dev/null
trap 'docker rm -f "$database" >/dev/null 2>&1 || true' EXIT
for attempt in {1..30}; do
  if docker exec "$database" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then break; fi
  sleep 1
done
for file in supabase/tests/fixture.sql supabase/migrations/*.sql supabase/tests/rls.sql; do
  docker exec -i "$database" psql -v ON_ERROR_STOP=1 -U postgres < "$file"
done
