/**
 * TEST ONLY (NLfbo). Reads the recording of the Mac's own sound output and writes ten readings a second in the same form
 * as the page's meter (mac-blocks.json), and short clips of the win at the end of level 1 and of level 19's tiles.
 *   tsx e2e/app/wav-blocks.ts <file.wav> <the build's out folder>
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DSP } from './sound-hooks';

const [file, out] = process.argv.slice(2);
const buf = readFileSync(file);
let p = 12, rate = 48000, ch = 2, bits = 24, data = 0;
while (p < buf.length - 8) {
  const id = buf.toString('latin1', p, p + 4), len = buf.readUInt32LE(p + 4);
  if (id === 'fmt ') { ch = buf.readUInt16LE(p + 10); rate = buf.readUInt32LE(p + 12); bits = buf.readUInt16LE(p + 22); }
  if (id === 'data') { data = p + 8; break; }
  p += 8 + len + (len & 1);
}
const bytes = bits / 8, frame = bytes * ch, frames = Math.floor((buf.length - data) / frame);
const read = (i: number, c: number) => (bits === 24 ? buf.readIntLE(data + i * frame + c * 3, 3) / 8388608 : bits === 16 ? buf.readInt16LE(data + i * frame + c * 2) / 32768 : buf.readInt32LE(data + i * frame + c * 4) / 2147483648);
const start = Number(readFileSync(join(out, 'mac-start.txt'), 'utf8').split('\n')[0]);
const D = new Function(`${DSP}; return Dsp;`)();
const d = new D(rate);
const rows: number[][] = [];
const N = 4096;
for (let i = 0; i < frames; i += N) {
  const n = Math.min(N, frames - i);
  const l = new Float32Array(n), r = new Float32Array(n);
  for (let j = 0; j < n; j++) { l[j] = read(i + j, 0); r[j] = ch > 1 ? read(i + j, 1) : l[j]; }
  d.push([l, r, null, null], n, (b: any) => { const t = ((rows.length + 1) * d.len) / rate; rows.push([t, Math.round(start + t * 1000), b.pk, b.ms, b.k, b.over]); });
}
writeFileSync(join(out, 'mac-blocks.json'), JSON.stringify(rows));
console.log(`${file}: ${(frames / rate).toFixed(0)} s, ${rate} Hz, ${ch} channels, ${bits} bits; highest sample ${rows.reduce((m, x) => Math.max(m, x[2]), 0).toFixed(4)}`);
if (existsSync(join(out, 'marks.jsonl'))) {
  const marks = readFileSync(join(out, 'marks.jsonl'), 'utf8').trim().split('\n').map((x) => JSON.parse(x));
  for (const [name, m, before, len] of [['win', 'level 1 without music move 7', 1, 8], ['win-no-meter', 'no meter: level 1 without music move 7', 1, 8], ['tiles', 'tiles from', 0, 6]] as const) {
    const at = marks.find((x) => x.name === m);
    if (!at) continue;
    const a = Math.max(0, Math.round(((at.wall - start) / 1000 - before) * rate)), b = Math.min(frames, a + len * rate);
    if (b <= a) continue;
    const body = buf.subarray(data + a * frame, data + b * frame);
    const h = Buffer.alloc(44);
    h.write('RIFF', 0); h.writeUInt32LE(36 + body.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(ch, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * frame, 28); h.writeUInt16LE(frame, 32); h.writeUInt16LE(bits, 34); h.write('data', 36); h.writeUInt32LE(body.length, 40);
    writeFileSync(join(out, `mac-${name}.wav`), Buffer.concat([h, body]));
  }
}
