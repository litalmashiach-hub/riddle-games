"""uses.py <file> <out>: names the functions of a program or framework (arm64) whose code points at altool's last words,
and which printing calls those functions make. Reads the file only. Needs capstone."""
import struct, sys, re, subprocess, collections
from capstone import Cs, CS_ARCH_ARM64, CS_MODE_ARM
path, out = sys.argv[1], open(sys.argv[2], "a")
def say(*a): print(*a, file=out, flush=True); print(*a, flush=True)
raw = open(path, "rb").read(); base = 0
if raw[:4] in (b"\xca\xfe\xba\xbe", b"\xca\xfe\xba\xbf"):
    n = struct.unpack(">I", raw[4:8])[0]
    for i in range(n):
        cpu, sub, off, size, al = struct.unpack(">5I", raw[8 + 20 * i:28 + 20 * i])
        if cpu == 0x0100000C: raw = raw[off:off + size]; break
ncmds = struct.unpack("<I", raw[16:20])[0]; p = 32; secs = []; syms = []
for _ in range(ncmds):
    cmd, sz = struct.unpack("<2I", raw[p:p + 8])
    if cmd == 0x19:
        ns = struct.unpack("<I", raw[p + 64:p + 68])[0]
        for k in range(ns):
            s = raw[p + 72 + 80 * k:p + 152 + 80 * k]
            a, z = struct.unpack("<2Q", s[32:48]); o = struct.unpack("<I", s[48:52])[0]
            secs.append((s[16:32].rstrip(b"\0").decode(), s[:16].rstrip(b"\0").decode(), a, z, o))
    p += sz
say(f"\n## {path}")
words = {}
for seg, name, a, z, o in secs:
    if name in ("__text", "__bss", "__common"): continue
    body = raw[o:o + z]
    for w in (b"UPLOAD SUCCEEDED", b"UPLOAD FAILED", b" SUCCEEDED", b" FAILED", b"No errors uploading"):
        for m in re.finditer(re.escape(w), body):
            st = body.rfind(b"\0", 0, m.start()) + 1; en = body.find(b"\0", m.start())
            words[a + st] = body[st:en].decode(errors="replace")[:120]
            say(f"text at {a+st:#x} in {seg},{name}: {words[a+st]!r}")
tgt = {}
for a, t in words.items(): tgt[a] = t; tgt[a - 32] = t   # Swift points 32 bytes before a text
for seg, name, a, z, o in secs:                            # an Objective-C text object points at the text
    if name == "__cfstring":
        for k in range(0, z, 32):
            v = struct.unpack("<Q", raw[o + k + 16:o + k + 24])[0]
            for m in (v, v & 0xFFFFFFFFF, v & 0x7FFFFFFFFFF):
                if m in words or m + 0x100000000 in words: tgt[a + k] = "@" + words.get(m, words.get(m + 0x100000000, ""))
nm = subprocess.run(["nm", "-arch", "arm64", "-n", path], capture_output=True).stdout.decode(errors="replace")
funcs = sorted((int(l[:16], 16), l[19:]) for l in nm.splitlines() if re.match(r"^[0-9a-f]{16} [tT] ", l))
import bisect; starts = [f[0] for f in funcs]
def fn(a):
    i = bisect.bisect_right(starts, a) - 1; return funcs[i][1] if i >= 0 else "?"
md = Cs(CS_ARCH_ARM64, CS_MODE_ARM); md.skipdata = True
found = collections.OrderedDict(); page = {}
for seg, name, a, z, o in secs:
    if name != "__text": continue
    for ad, sz, mn, op in md.disasm_lite(raw[o:o + z], a):
        if mn == "adrp":
            r, v = op.split(", "); page[r] = int(v.lstrip("#"), 16)
        elif mn == "add":
            q = op.split(", ")
            if len(q) == 3 and q[1] in page and q[2].startswith("#"):
                v = page[q[1]] + int(q[2][1:], 0)
                if v in tgt: found.setdefault(fn(ad), []).append((hex(ad), tgt[v]))
for f, r in found.items():
    d = subprocess.run(["xcrun", "swift-demangle", "-compact", f], capture_output=True).stdout.decode().strip() or f
    say("used in:", d); [say("    ", *x) for x in r]
if not found: say("no direct use found by this simple search")
