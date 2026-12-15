#!/usr/bin/env sh
# One-command start: creates .env with a random database password the first time,
# then builds and starts InvoTrack, PostgreSQL and Mailpit with Docker Compose.
set -eu
cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  password=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
  sed "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=${password}/" .env.example > .env
  chmod 600 .env
  echo "Created .env with a random database password."
fi

docker compose up -d --build
echo
echo "InvoTrack:   http://localhost:8000   (create your account on first visit)"
echo "Test inbox:  http://localhost:8025   (reminder emails land here)"
echo "Demo data:   docker compose exec app invotrack demo"
