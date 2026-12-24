#!/bin/bash
# TEST ONLY. Puts what is in out/ on the results branch (<this branch>-out), after every play.
for i in $(seq 60); do mkdir /tmp/publish.lock 2>/dev/null && break; sleep 1; done; trap "rmdir /tmp/publish.lock" EXIT # one at a time
OUTB="$GITHUB_REF_NAME-out"; DIR="ios-$IOS-run-$GITHUB_RUN_NUMBER"
rm -rf /tmp/o; git init -q -b r /tmp/o; git -C /tmp/o remote add origin "$PUSH_URL"
for i in 1 2 3 4 5; do
  git -C /tmp/o fetch -q --depth 1 origin "$OUTB" 2>/dev/null && git -C /tmp/o reset -q --hard FETCH_HEAD
  mkdir -p "/tmp/o/$DIR"; cp -R out/. "/tmp/o/$DIR/"; git -C /tmp/o add -A
  git -C /tmp/o -c user.name=qa-run -c user.email=actions@users.noreply.github.com commit -qm "TEST ONLY: $DIR"
  git -C /tmp/o push -q origin "HEAD:refs/heads/$OUTB" && break
  sleep $((RANDOM % 15 + 3))
done
