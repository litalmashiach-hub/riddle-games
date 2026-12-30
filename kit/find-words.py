"""find-words.py <Xcode.app> <out>: looks for altool's last words in the files of this Xcode. It reads files and starts
otool and nm on them. It starts no altool and opens no network. Only the matching words and their near neighbours are kept."""
import mmap, os, re, subprocess, sys, concurrent.futures as cf
x, out = sys.argv[1], open(sys.argv[2], "w")
def say(*a): print(*a, file=out, flush=True); print(*a, flush=True)
WORDS = ["UPLOAD SUCCEEDED", "UPLOAD FAILED", "SUCCEEDED with no errors", "No errors uploading", "Error uploading", "VERIFY SUCCEEDED"]
FORMS = [(w, enc, w.encode(enc)) for w in WORDS for enc in ("utf-8", "utf-16-le", "utf-16-be")]
sh = lambda *a: subprocess.run(a, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL).stdout.decode(errors="replace")
def look(f):
    try:
        if os.path.islink(f) or os.path.getsize(f) < 16: return f, {}
        with open(f, "rb") as h, mmap.mmap(h.fileno(), 0, access=mmap.ACCESS_READ) as m:
            r = {}
            for w, enc, b in FORMS:
                n = 0; i = m.find(b)
                while i >= 0: n += 1; i = m.find(b, i + 1)
                if n: r[(w, enc)] = n
            return f, r
    except OSError as e: return f, {("unreadable", str(e)): 1}
files = [os.path.join(d, n) for d, _, ns in os.walk(x) for n in ns]
say(f"## All {len(files)} files of {x}, searched whole for {WORDS}, in UTF-8 and both UTF-16 forms")
hits = []
with cf.ThreadPoolExecutor(6) as ex:
    for f, r in ex.map(look, files, chunksize=64):
        if r: say(f.replace(x, ""), {f"{w} ({e})": n for (w, e), n in r.items()}); hits.append((f, r))
C = x + "/Contents/SharedFrameworks"
new = os.path.realpath(C + "/ContentDelivery.framework/Resources/altool")
old = os.path.realpath(C + "/ContentDeliveryServices.framework/Versions/A/Frameworks/AppStoreService.framework/Versions/A/Support/altool")
idx = {}
for f in files:
    if not os.path.islink(f): idx.setdefault(os.path.basename(f), []).append(f)
word_files = {f for f, r in hits if any(w.startswith("UPLOAD") for w, _ in r)}
for name, prog in (("the new program", new), ("the old program", old)):
    say(f"\n## {name}: {prog.replace(x, '')} exists: {os.path.exists(prog)}")
    say("whole texts:", [l for l in sh("strings", "-a", prog).splitlines() if re.search("UPLOAD (SUCCEEDED|FAILED)|No errors uploading|SUCCEEDED with", l)])
    seen, todo = {prog: "itself"}, [prog]
    while todo:
        p = todo.pop(0)
        for l in sh("otool", "-arch", "arm64", "-L", p).splitlines()[1:]:
            b = l.strip().split(" (")[0]
            if b.startswith(("/usr/lib", "/System")): continue
            for q in idx.get(os.path.basename(b), []):
                if q not in seen: seen[q] = p; todo.append(q)
    say(f"files of this Xcode that it loads, by name, itself included: {len(seen)}")
    for q in seen:
        if q in word_files: say("  holds the words:", q.replace(x, ""), "<- loaded by", seen[q].replace(x, ""))
# Where in the code the words are used, and what stands next to them
for f in sorted(word_files):
    say(f"\n## near the words in {f.replace(x, '')}")
    L = sh("strings", "-a", f).splitlines()
    done = set()
    for i, l in enumerate(L):
        if re.search("UPLOAD (SUCCEEDED|FAILED)", l):
            for j in range(max(0, i - 6), min(len(L), i + 7)):
                if j not in done: done.add(j); say("   ", ">>" if j == i else "  ", L[j][:160])
