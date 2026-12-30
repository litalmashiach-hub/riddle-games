"""chunks.py <label> <tool ...>: how the tool hands over its output to a reader that is already waiting: bytes@milliseconds."""
import os, subprocess, sys, time
t, out = time.time(), []
p = subprocess.Popen(sys.argv[2:], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, bufsize=0)
while True:
    b = os.read(p.stdout.fileno(), 1 << 20)
    if not b: break
    out.append((len(b), round((time.time() - t) * 1000, 2)))
print(f"{sys.argv[1]}: {len(out)} pieces, {sum(n for n, _ in out)} bytes:", " ".join(f"{n}@{ms}" for n, ms in out[:30]))
