import json, sys

# ips.py <file.ips>: prints what an iOS crash report says about why the app ended: the exception, the
# termination reason, the app-specific note, the crashed thread's top frames (with the image each frame is in),
# the last exception backtrace if any, and the images loaded. Run files can't be downloaded here, so the
# report is read in the job log.
path = sys.argv[1]
raw = open(path, encoding="utf-8", errors="replace").read()
nl = raw.find("\n")
try:
    head = json.loads(raw[:nl])
    body = json.loads(raw[nl + 1:])
except Exception as e:  # not the JSON form: print the text itself
    print("not JSON (%s); first 120 lines:" % e)
    print("\n".join(raw.splitlines()[:120]))
    sys.exit(0)

print("header:", json.dumps({k: head.get(k) for k in
      ("app_name", "app_version", "build_version", "bundleID", "bug_type", "os_version", "timestamp", "incident_id")}))
for k in ("procPath", "parentProc", "procLaunch", "captureTime", "cpuType", "modelCode", "osVersion", "isCorpse",
          "exception", "termination", "asi", "ktriageinfo", "legacyInfo", "faultingThread", "vmRegionInfo"):
    if k in body:
        print("%s: %s" % (k, json.dumps(body[k])[:3000]))

images = body.get("usedImages", [])


def frame(f):
    i = f.get("imageIndex")
    im = images[i] if isinstance(i, int) and 0 <= i < len(images) else {}
    name = im.get("name") or (im.get("path") or "?").split("/")[-1]
    sym = f.get("symbol")
    where = "%s + %s" % (sym, f.get("symbolLocation", 0)) if sym else "offset %s" % f.get("imageOffset")
    src = " (%s:%s)" % (f.get("sourceFile"), f.get("sourceLine")) if f.get("sourceFile") else ""
    return "%-32s %s%s" % (name, where, src)


threads = body.get("threads", [])
ft = body.get("faultingThread")
for n, t in enumerate(threads):
    if n == ft or t.get("triggered") or n == 0:
        print("thread %d%s name=%s queue=%s" % (n, " CRASHED" if (n == ft or t.get("triggered")) else "",
                                               t.get("name"), t.get("queue")))
        for k, f in enumerate(t.get("frames", [])[:45]):
            print("  %2d %s" % (k, frame(f)))
leb = body.get("lastExceptionBacktrace")
if leb:
    print("lastExceptionBacktrace:")
    for k, f in enumerate(leb[:45]):
        print("  %2d %s" % (k, frame(f)))
print("threads: %d" % len(threads))
print("images loaded (%d):" % len(images))
for im in images:
    p = im.get("path") or im.get("name") or "?"
    if "/usr/lib/system/" in p:
        continue
    print("  ", p)
