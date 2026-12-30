"""tool | chunks.py: how the tool hands over its output, one line per read: size and milliseconds since the start."""
import os, time
t, out = time.time(), []
while True:
    b = os.read(0, 1 << 20)
    if not b: break
    out.append((len(b), round((time.time() - t) * 1000, 1)))
print(f"{len(out)} pieces, {sum(n for n, _ in out)} bytes:", " ".join(f"{n}@{ms}" for n, ms in out[:40]))
