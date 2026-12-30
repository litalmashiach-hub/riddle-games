"""trace.py <Xcode.app> <out>: which way each altool program goes from "upload" to the method that writes "UPLOAD
SUCCEEDED". Reads the files only (needs lief and capstone). Starts no altool, opens no network. Keeps names and short texts."""
import bisect, collections, os, re, sys, lief
from capstone import Cs, CS_ARCH_ARM64, CS_MODE_ARM
lief.logging.disable()
x, out = sys.argv[1], open(sys.argv[2], "w")
def say(*a): print(*a, file=out, flush=True)
class Bin:
    def __init__(s, path):
        fat = lief.MachO.parse(path)
        s.b = b = next((q for q in fat if "ARM64" in str(q.header.cpu_type)), fat.at(0)); s.base = b.imagebase
        s.secs = [(q.name, q.virtual_address, q.size, bytes(q.content)) for q in b.sections if q.size and q.name not in ("__bss", "__common")]
        s.bind = {q.address: q.symbol.name for q in b.bindings if q.has_symbol}
        s.lib = collections.defaultdict(set)
        for q in b.bindings:
            if q.has_symbol and q.has_library: s.lib[os.path.basename(q.library.name)].add(q.symbol.name)
        s.reb = {}
        for r in b.relocations:
            t = getattr(r, "target", None)
            if t is None:                        # older files hold the plain address
                q = s.sec(r.address)
                if q and r.address + 8 <= q[1] + q[2]: t = int.from_bytes(q[3][r.address - q[1]:r.address - q[1] + 8], "little") & 0xFFFFFFFFF
            if t is not None: s.reb[r.address] = t if t >= s.base else t + s.base
        s.names = {q.value: q.name for q in b.symbols if q.value and q.name}
        s.starts = sorted({s.base + f for f in b.function_starts.functions} | set()) if b.has_function_starts else sorted(s.names)
        s.stub = {}
        for n, a, z, c in s.secs:
            if n == "__objc_stubs":
                for ad, r, t in s.refs(a, c):
                    if t: s.stub.setdefault(a + (ad - a) // 32 * 32, t)
    def sec(s, a): return next((q for q in s.secs if q[1] <= a < q[1] + q[2]), None)
    def cstr(s, a):
        q = s.sec(a)
        if not q: return None
        o = a - q[1]; e = q[3].find(b"\0", o); return q[3][o:e].decode(errors="replace")
    def what(s, a):
        q = s.sec(a)
        if not q: return None
        n = q[0]
        if n in ("__objc_selrefs", "__objc_classrefs", "__got", "__auth_got", "__objc_superrefs"):
            if a in s.bind: return ("class/sym", s.bind[a])
            t = s.reb.get(a)
            if t is None: return None
            return ("sel", s.cstr(t)) if n == "__objc_selrefs" else ("class", s.names.get(t, hex(t)))
        if n == "__cfstring":
            t = s.reb.get(a + 16); return ("text", s.cstr(t)) if t else None
        if n == "__cstring": return ("ctext", s.cstr(a))
        if n in ("__objc_data",) and a in s.names: return ("class", s.names[a])
        return None
    def refs(s, a, c):
        md = Cs(CS_ARCH_ARM64, CS_MODE_ARM); md.skipdata = True; pg = {}
        for ad, sz, mn, op in md.disasm_lite(c, a):
            if mn == "adrp":
                r, v = op.split(", "); pg[r] = int(v.lstrip("#"), 16)
            elif mn in ("add", "ldr"):
                m = re.match(r"^(\w+), \[?(\w+)(?:, #(\w+))?\]?$", op)
                if m and m[2] in pg:
                    t = s.what(pg[m[2]] + int(m[3] or "0", 0))
                    if m[1] == m[2]: pg.pop(m[2], None)
                    if t: yield ad, m[1], t
            elif mn == "bl":
                t = getattr(s, "stub", {}).get(int(op.lstrip("#"), 16)); yield ad, "", ("call", t[1]) if t else ("fn", s.names.get(int(op.lstrip("#"), 16)))
    def funcs(s):
        d = collections.OrderedDict()
        for n, a, z, c in s.secs:
            if n != "__text": continue
            for ad, r, t in s.refs(a, c):
                if not t or t[1] is None: continue
                i = bisect.bisect_right(s.starts, ad) - 1; f = s.starts[i] if i >= 0 else a
                d.setdefault(f, []).append((t[0], str(t[1]).replace("\n", "/")[:110]))
        return d
    def name(s, f): return s.names.get(f, f"function at {f:#x}")
if __name__ == "__main__":
    C = x + "/Contents/SharedFrameworks"; V = C + "/ContentDeliveryServices.framework/Versions/A/Frameworks/"
    F = {"new altool": C + "/ContentDelivery.framework/Versions/A/Resources/altool", "old altool": V + "AppStoreService.framework/Versions/A/Support/altool",
         "starter": C + "/ContentDelivery.framework/Versions/A/Resources/altoolShim", "ContentDelivery": C + "/ContentDelivery.framework/Versions/A/ContentDelivery",
         **{n: V + f"{n}.framework/Versions/A/{n}" for n in ("AppStoreService", "ITunesConnectFoundation", "ITunesContentDelivery")}} if os.path.isdir(C) else {os.path.basename(x): x}
    WANT = re.compile(os.environ.get("WANT") or r"No errors uploading|(UPLOAD|VERIFY) SUCCEEDED|%@ FAILED with|CLASS_\$_CDUploader$|shouldAltoolUseCD|use-old-altool")
    for n, p in F.items():
        b = Bin(p); fs = b.funcs()
        say(f"\n## {n}: {len(b.starts)} functions, {len(b.stub)} message stubs, {len(b.bind)} outside names")
        for l, q in b.lib.items():
            if re.search("Content|AppStoreService|ITunes", l): say(f"asks {l} for:", sorted(re.sub(r"_OBJC_(META)?CLASS_\$_", "class ", w) for w in q)[:80])
        for f, r in fs.items():
            hit = [t for k, t in r if WANT.search(t)]
            if hit: say(f"\n--- {b.name(f)}\n    because of: {sorted(set(hit))}\n    in order: " + " | ".join(f"{k}:{t}" for k, t in r if k != "fn" or len(t) > 3)[:6000])
        if n == "ContentDelivery":
            say("\nmethods of CDUploader called from:", sorted({b.name(f) for f, r in fs.items() if any(k == "class" and t.endswith("$_CDUploader") for k, t in r)}))
            for f, r in fs.items():
                if re.search(r"CDStderrLogger|CDLog (logFormatted|initWith|log)|CDLog\w* .*[lL]og", b.name(f)): say(f"--- {b.name(f)}: " + " | ".join(f"{k}:{t}" for k, t in r)[:900])
