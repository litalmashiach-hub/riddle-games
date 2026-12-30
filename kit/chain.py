"""chain.py <Xcode.app> <out>: does each of the two altool programs pass the method that writes "UPLOAD SUCCEEDED", and
does that text go to the output? Reads the files with otool and nm. Starts no altool and opens no network.
Keeps only names of calls and short texts, for the few functions in question."""
import collections, os, re, subprocess, sys
x, out = sys.argv[1], open(sys.argv[2], "w")
def say(*a): print(*a, file=out, flush=True)
C = x + "/Contents/SharedFrameworks"
F = {"new altool": C + "/ContentDelivery.framework/Versions/A/Resources/altool",
     "old altool": C + "/ContentDeliveryServices.framework/Versions/A/Frameworks/AppStoreService.framework/Versions/A/Support/altool",
     "starter": C + "/ContentDelivery.framework/Versions/A/Resources/altoolShim",
     "ContentDelivery": C + "/ContentDelivery.framework/Versions/A/ContentDelivery"}
idx = {}
for d, _, ns in os.walk(C):
    for n in ns:
        p = os.path.join(d, n)
        if not os.path.islink(p): idx.setdefault(n, []).append(p)
sh = lambda *a: subprocess.run(a, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL).stdout.decode(errors="replace")
seen, todo = [], [F["old altool"]]
while todo:
    p = todo.pop(0)
    if p in seen: continue
    seen.append(p)
    for l in sh("otool", "-arch", "arm64", "-L", p).splitlines()[1:]:
        b = l.strip().split(" (")[0]
        if not b.startswith(("/usr/lib", "/System")): todo += idx.get(os.path.basename(b), [])
for p in seen:
    if p not in F.values(): F[os.path.basename(p)] = p
say("## which files ask for the class CDUploader, or define it")
for n, p in F.items():
    s = [l.strip() for l in sh("nm", "-arch", "arm64", p).splitlines() if re.search(r"OBJC_CLASS_\$_CD\w*Uploader\b", l)]
    say(n, "|", p.replace(x, ""), "|", [re.sub(r"^[0-9a-f]+ ", "", l) for l in s] or "no")
WANT = re.compile(r"No errors uploading|(UPLOAD|VERIFY) SUCCEEDED|%@ FAILED with|CDUploader\b|TransporterAppPath|iTMSTransporter|Uploading using|succeeded\.")
PRINT = re.compile(r"_(fprintf|fputs|fwrite|printf|vprintf|vfprintf|puts|NSLog|NSLogv|write|__stderrp|__stdoutp|os_log\w*)\b|___std(err|out)p|fileHandleWithStandard(Error|Output)")
for n, p in F.items():
    fn, notes = "?", collections.OrderedDict()
    pr = subprocess.Popen(["otool", "-arch", "arm64", "-tV", p], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    for raw in pr.stdout:
        l = raw.decode(errors="replace").rstrip("\n")
        if l and l[0] not in "0123456789" and l.endswith(":"): fn = l[:-1]; continue
        m = re.match(r"^([0-9a-f]{16})\s+(\S+)\s*(.*)$", l)
        if not m: continue
        note = l.split(" ; ", 1)[1].strip() if " ; " in l else (m[3] if m[2] in ("bl", "b") and re.search(r"[A-Za-z_]{4}", m[3]) else "")
        if note: notes.setdefault(fn, []).append((m[1][-6:], note[:130]))
    say(f"\n## {n}: {len(notes)} functions with names or texts in them")
    say("functions that print:", sorted(f for f, r in notes.items() if any(PRINT.search(t) for _, t in r))[:60])
    for f, r in notes.items():
        at = [i for i, (_, t) in enumerate(r) if WANT.search(t)]
        if not at: continue
        keep = sorted({j for i in at for j in range(max(0, i - 8), min(len(r), i + 14))})[:220]
        say(f"\n--- {f}"); last = None
        for j in keep:
            if last is not None and j != last + 1: say("      ...")
            say("   ", ">>" if j in at else "  ", *r[j]); last = j
