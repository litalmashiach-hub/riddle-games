#!/bin/bash
# TEST ONLY. Every iOS on this Mac, newest first; after each one the results go to the results branch.
TYPE=$(xcrun simctl list devicetypes -j | python3 -c "import json,sys;t={x['name']:x['identifier'] for x in json.load(sys.stdin)['devicetypes']};print(t.get('iPhone 17') or t.get('iPhone 16') or [v for k,v in t.items() if k.startswith('iPhone')][-1])")
RTS=$(xcrun simctl list runtimes -j | python3 -c "import json,sys;r=[x for x in json.load(sys.stdin)['runtimes'] if x['isAvailable'] and x['identifier'].split('.')[-1].startswith('iOS')];print(' '.join(x['identifier'] for x in sorted(r,key=lambda x:[int(n) for n in x['version'].split('.')],reverse=True)))")
echo "$TYPE; $RTS"
OUTB="$GITHUB_REF_NAME-out"; DIR="$IMAGE-$GITHUB_RUN_NUMBER"
publish() {
  rm -rf /tmp/o; git init -q -b r /tmp/o; git -C /tmp/o remote add origin "$PUSH_URL"
  for i in 1 2 3 4 5; do
    git -C /tmp/o fetch -q --depth 1 origin "$OUTB" 2>/dev/null && git -C /tmp/o reset -q --hard FETCH_HEAD
    mkdir -p "/tmp/o/$DIR"; cp -R out/. "/tmp/o/$DIR/"; git -C /tmp/o add -A
    git -C /tmp/o -c user.name=qa-run -c user.email=actions@users.noreply.github.com commit -qm "TEST ONLY: $DIR"
    git -C /tmp/o push -q origin "HEAD:refs/heads/$OUTB" && break
    sleep $((RANDOM % 15 + 3))
  done
}
for rt in $RTS; do e2e/netproc/sim.sh "$rt" "$TYPE" 2>&1 | tee -a out/run.txt; publish; done
