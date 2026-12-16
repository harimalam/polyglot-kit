#!/usr/bin/env bash
# Private CA + wildcard certificate for hosts without public DNS (labs, air-gapped networks).
# Writes infra/tls/{ca.pem,cert.pem,key.pem} (gitignored). Re-run to re-issue the certificate.
# Traefik, the runners and the Docker daemons then trust this CA (see docs/infrastructure.md).
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] && { set -a; . ./.env; set +a; }
: "${BASE_DOMAIN:?set BASE_DOMAIN (infra/.env)}"

umask 077
mkdir -p tls && cd tls
if [ ! -f ca.key ]; then
  openssl req -x509 -newkey rsa:4096 -nodes -keyout ca.key -out ca.pem -days 3650 -subj "/CN=kit internal CA"
fi
openssl req -newkey rsa:2048 -nodes -keyout key.pem -out cert.csr -subj "/CN=*.${BASE_DOMAIN}"
openssl x509 -req -in cert.csr -CA ca.pem -CAkey ca.key -CAcreateserial -days 825 -out cert.pem \
  -extfile <(printf 'subjectAltName=DNS:*.%s,DNS:%s\nextendedKeyUsage=serverAuth\n' "$BASE_DOMAIN" "$BASE_DOMAIN")
rm -f cert.csr ca.srl
chmod 644 ca.pem cert.pem
echo "wrote infra/tls/ca.pem cert.pem key.pem for *.${BASE_DOMAIN}"
