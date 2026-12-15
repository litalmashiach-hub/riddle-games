/**
 * TEST ONLY (branch test/touch-cancel-ATfc8, never for merging). The simulator's whole system log between two moments
 * (the Mac's clock, which the simulator shares), into <out>/syslog-cancel-<n>.txt: every process, info and debug lines
 * included, so a cancelled touch can be traced to whichever part of the system cancelled it. Returns the file's size.
 */
import { execFile } from 'node:child_process';
import { statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const at = (ms: number) => {
  const d = new Date(ms);
  const p2 = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
};

export async function saveSystemLog(udid: string, out: string, n: number, fromMs: number, toMs: number): Promise<number> {
  const from = at(fromMs), to = at(toMs);
  const file = join(out, `syslog-cancel-${n}.txt`);
  await new Promise<void>((done) =>
    execFile('xcrun', ['simctl', 'spawn', udid, 'log', 'show', '--style', 'compact', '--info', '--debug', '--start', from, '--end', to], { maxBuffer: 256 * 1024 * 1024, timeout: 240_000 }, (err, so, se) => {
      writeFileSync(file, `log show ${from} .. ${to}${err ? ` (${String(err.message).slice(0, 200)})` : ''}\n${se}\n${so}`);
      done();
    }),
  );
  return statSync(file).size;
}
