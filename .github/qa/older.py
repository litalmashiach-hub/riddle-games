import json, sys

# Reads `xcrun simctl list runtimes -j`; prints the newest and the oldest available iOS runtime older than 26.
r = [x for x in json.load(sys.stdin)["runtimes"]
     if x.get("isAvailable") and x.get("platform") == "iOS" and int(x["version"].split(".")[0]) < 26]
r.sort(key=lambda x: [int(p) for p in x["version"].split(".")])
pick = ([r[-1]] + ([r[0]] if len(r) > 1 else [])) if r else []
print(" ".join(x["identifier"].split(".")[-1] for x in pick))
