#!/usr/bin/env bash
set -euo pipefail
LAN_IP="${1:?Usage: ./make-certs.sh <LAN_IP> [hostname]}"
ALT_NAME="${2:-lab.lan}"
cd "$(dirname "$0")"

# Корневой CA на 10 лет — его ставим на телефоны один раз
if [ ! -f labCA.key ]; then
  openssl genrsa -out labCA.key 4096
  openssl req -x509 -new -nodes -key labCA.key -sha256 -days 3650 \
    -subj "/C=RU/O=Lab Inventory/CN=Lab Inventory Root CA" -out labCA.crt
fi

# Сертификат сервера на 398 дней (требование Apple/Chrome), обязательно с SAN IP
openssl genrsa -out server.key 2048
openssl req -new -key server.key -subj "/CN=${ALT_NAME}" -out server.csr
cat > san.cnf <<EOF
basicConstraints=CA:FALSE
keyUsage=digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=IP:${LAN_IP},DNS:${ALT_NAME}
EOF
openssl x509 -req -in server.csr -CA labCA.crt -CAkey labCA.key -CAcreateserial \
  -out server.crt -days 398 -sha256 -extfile san.cnf
rm -f server.csr
chmod 600 server.key labCA.key

echo "Готово. labCA.crt — на телефоны, server.crt/server.key — в nginx."
openssl x509 -in server.crt -noout -text | grep -A1 "Subject Alternative Name"