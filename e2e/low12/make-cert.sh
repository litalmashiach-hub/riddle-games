#!/bin/bash
# TEST ONLY. make-cert.sh <dir>: a certificate authority of this run's own, and a certificate for the two test addresses. Kept on this machine only.
set -e
cd "$1"
openssl req -x509 -newkey rsa:2048 -nodes -keyout ca-key.pem -out ca.pem -days 30 -subj "/CN=Frame test CA" -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign" 2> /dev/null
openssl req -newkey rsa:2048 -nodes -keyout key.pem -out req.pem -subj "/CN=play.level-twelve.test" 2> /dev/null
printf 'subjectAltName=DNS:play.level-twelve.test,DNS:one.inner-files.test\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\n' > ext.txt
openssl x509 -req -in req.pem -CA ca.pem -CAkey ca-key.pem -CAcreateserial -out cert.pem -days 20 -extfile ext.txt 2> /dev/null
