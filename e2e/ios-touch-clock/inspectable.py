# TEST ONLY (branch test/ios-touch-clock-1pfFc): makes the app's web view readable by the simulator run, in the
# config that `cap sync` generated (not in the repository's own capacitor.config.ts).
import json
import sys

p = sys.argv[1]
c = json.load(open(p))
c.setdefault('ios', {})['webContentsDebuggingEnabled'] = True
json.dump(c, open(p, 'w'), indent=1)
print(open(p).read())
