#!/bin/bash
# TEST ONLY. The newest iOS on this Mac; sim.sh publishes after every play.
TYPE=$(xcrun simctl list devicetypes -j | python3 -c "import json,sys;t={x['name']:x['identifier'] for x in json.load(sys.stdin)['devicetypes']};print(t.get('iPhone 17') or t.get('iPhone 16') or [v for k,v in t.items() if k.startswith('iPhone')][-1])")
RT=$(xcrun simctl list runtimes -j | python3 -c "import json,re,sys;r=[x for x in json.load(sys.stdin)['runtimes'] if x['isAvailable'] and re.fullmatch(r'iOS-\d+-\d+',x['identifier'].split('.')[-1])];print(max(r,key=lambda x:[int(n) for n in x['version'].split('.')])['identifier'])")
echo "$TYPE; $RT" | tee -a out/machine.txt; e2e/netproc/publish.sh
e2e/netproc/sim.sh "$RT" "$TYPE" 2>&1 | tee -a out/run.txt; e2e/netproc/publish.sh
