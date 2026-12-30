"""smallstrings.py <arm64 binary>: Swift keeps texts of up to 15 letters inside its instructions, where a plain text
search can't see them. This reads the instructions that put a constant in a register and prints those that spell an
option, the first 8 letters of it: the option, how often, and where first."""
import re
import struct
import sys

data = open(sys.argv[1], "rb").read()
regs, seen = {}, {}
for off in range(0, len(data) - 3, 4):
    w = struct.unpack_from("<I", data, off)[0]
    op = w & 0xFF800000
    if op in (0xD2800000, 0xF2800000):  # movz, movk
        hw, imm, rd = (w >> 21) & 3, (w >> 5) & 0xFFFF, w & 31
        base = 0 if op == 0xD2800000 else regs.get(rd, 0)
        regs[rd] = (base & ~(0xFFFF << (16 * hw))) | (imm << (16 * hw))
        b = regs[rd].to_bytes(8, "little").rstrip(b"\0")
        if re.fullmatch(rb"--?[A-Za-z][A-Za-z0-9-]*", b):
            seen.setdefault(b.decode(), []).append(hex(off))
for k in sorted(seen):
    print(k, len(seen[k]), " ".join(seen[k][:4]))
