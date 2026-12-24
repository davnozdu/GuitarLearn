#!/bin/sh
set -eu

DATA_DIR="${DATA_DIR:-/data}"
CERTS_DIR="${DATA_DIR}/certs"
ENABLE_TLS="${ENABLE_TLS:-true}"
SERVER_HOST="${SERVER_HOST:-localhost}"
EXTRA_SANS="${EXTRA_SANS:-}"

mkdir -p "${DATA_DIR}/db" "${CERTS_DIR}" "${DATA_DIR}/recordings" "${DATA_DIR}/songs"

is_ip() {
  echo "$1" | grep -Eq '^([0-9]{1,3}\.){3}[0-9]{1,3}$|:'
}

if [ "${ENABLE_TLS}" = "true" ]; then
  CA_KEY="${CERTS_DIR}/ca.key"
  CA_CRT="${CERTS_DIR}/ca.crt"
  SRV_KEY="${CERTS_DIR}/server.key"
  SRV_CRT="${CERTS_DIR}/server.crt"
  SAN_HASH_FILE="${CERTS_DIR}/.san_hash"

  # 1. Generate persistent Root CA once
  if [ ! -f "${CA_KEY}" ] || [ ! -f "${CA_CRT}" ]; then
    echo "[GuitarLearn] Generating persistent Local Root CA in ${CERTS_DIR}..."
    openssl req -x509 -new -nodes -newkey rsa:2048 -sha256 -days 3650 \
      -keyout "${CA_KEY}" \
      -out "${CA_CRT}" \
      -subj "/C=XX/O=GuitarLearn/CN=GuitarLearn Local CA" \
      -addext "basicConstraints=critical,CA:TRUE" \
      -addext "keyUsage=critical,keyCertSign,cRLSign"
  fi

  # 2. Build SAN list from defaults + SERVER_HOST + EXTRA_SANS
  SANS="DNS:localhost,DNS:guitarlearn.local,IP:127.0.0.1"
  add_san() {
    val="$(echo "$1" | tr -d ' ')"
    [ -z "${val}" ] && return
    if is_ip "${val}"; then
      entry="IP:${val}"
    else
      entry="DNS:${val}"
    fi
    case ",${SANS}," in
      *",${entry},"*) ;;
      *) SANS="${SANS},${entry}" ;;
    esac
  }

  add_san "${SERVER_HOST}"
  OLD_IFS="${IFS}"
  IFS=","
  for item in ${EXTRA_SANS}; do
    add_san "${item}"
  done
  IFS="${OLD_IFS}"

  CURRENT_HASH="$(printf '%s' "${SANS}" | sha256sum | awk '{print $1}')"
  PREV_HASH=""
  [ -f "${SAN_HASH_FILE}" ] && PREV_HASH="$(cat "${SAN_HASH_FILE}")"

  # 3. Generate/refresh server certificate if missing or SAN list changed
  if [ ! -f "${SRV_KEY}" ] || [ ! -f "${SRV_CRT}" ] || [ "${CURRENT_HASH}" != "${PREV_HASH}" ]; then
    echo "[GuitarLearn] Generating HTTPS server certificate for SANs: ${SANS}"
    EXT_FILE="$(mktemp)"
    cat > "${EXT_FILE}" <<EOF
authorityKeyIdentifier=keyid,issuer
basicConstraints=CA:FALSE
keyUsage=digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=${SANS}
EOF

    openssl req -new -nodes -newkey rsa:2048 \
      -keyout "${SRV_KEY}" \
      -out "${CERTS_DIR}/server.csr" \
      -subj "/C=XX/O=GuitarLearn/CN=${SERVER_HOST}"

    openssl x509 -req -in "${CERTS_DIR}/server.csr" \
      -CA "${CA_CRT}" -CAkey "${CA_KEY}" -CAcreateserial \
      -out "${SRV_CRT}" -days 825 -sha256 \
      -extfile "${EXT_FILE}"

    rm -f "${CERTS_DIR}/server.csr" "${EXT_FILE}"
    printf '%s' "${CURRENT_HASH}" > "${SAN_HASH_FILE}"
  fi
fi

exec node /app/server/dist/server/src/index.js
