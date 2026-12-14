#!/usr/bin/env bash
# TEST ONLY, never for merging. Where the launch app's saves sit on disk, whether iOS backs them up, and
# whether the app's own copy brings them back when the web view's storage is gone. Writes to $OUT.
set -uo pipefail
APP="$1"; OUT="$2"; BID=com.example.riddlegames
mkdir -p "$OUT"
log() { echo "== $*" | tee -a "$OUT/log.txt"; }
PROG='{"stars":{"level-01":3,"level-02":2,"level-03":1},"guidesSeen":["level-01"]}'
SETS='{"quality":"low","sound":false,"music":false}'

UDID=$(xcrun simctl list devices available -j | python3 -c '
import json,sys
d=json.load(sys.stdin)["devices"]
rts=sorted([r for r in d if "iOS" in r], key=lambda r:[int(x) for x in r.split("iOS-")[1].split("-")])
for r in reversed(rts):
  for dev in d[r]:
    if dev["name"].startswith("iPhone 17 Pro") or dev["name"].startswith("iPhone 16 Pro"):
      print(dev["udid"]); sys.exit()
for r in reversed(rts):
  for dev in d[r]:
    if dev["name"].startswith("iPhone"): print(dev["udid"]); sys.exit()')
xcrun simctl list devices | grep "$UDID" | tee "$OUT/device.txt"
xcrun simctl boot "$UDID"; xcrun simctl bootstatus "$UDID" -b > /dev/null
S="xcrun simctl"

run_app() { # launch, wait, screenshot, terminate, wait for the disk
  $S launch "$UDID" "$BID" > /dev/null; sleep "${2:-25}"
  $S io "$UDID" screenshot "$OUT/$1.png" > /dev/null 2>&1
  $S terminate "$UDID" "$BID" > /dev/null 2>&1; sleep 3
}
data() { $S get_app_container "$UDID" "$BID" data 2>/dev/null; }
show() { # what each store holds now
  local D; D=$(data)
  log "$1"
  if [ -z "$D" ]; then echo "app not installed" | tee -a "$OUT/log.txt"; return; fi
  echo "-- app copy (UserDefaults plist):" | tee -a "$OUT/log.txt"
  local PL="$D/Library/Preferences/$BID.plist"
  if [ -f "$PL" ]; then plutil -convert json -o - "$PL" | python3 -c '
import json,sys
for k,v in sorted(json.load(sys.stdin).items()):
  if k.startswith("CapacitorStorage."): print("  ",k,"=",v)' | tee -a "$OUT/log.txt"; else echo "   (no plist)" | tee -a "$OUT/log.txt"; fi
  echo "-- web storage (LocalStorage sqlite):" | tee -a "$OUT/log.txt"
  local n=0
  while IFS= read -r f; do n=1; echo "   file: ${f#$D/}" | tee -a "$OUT/log.txt"
    python3 - "$f" <<'PY' | tee -a "$OUT/log.txt"
import sqlite3,sys
c=sqlite3.connect("file:"+sys.argv[1]+"?mode=ro",uri=True)
for k,v in c.execute("select key,value from ItemTable order by key"):
  if isinstance(v,bytes): v=v.decode("utf-16-le","replace")
  print("  ",k,"=",v)
PY
  done < <(find "$D/Library" -name 'localstorage.sqlite3' -o -name '*.localstorage' 2>/dev/null)
  [ $n = 0 ] && echo "   (no localStorage file)" | tee -a "$OUT/log.txt"
}

$S install "$UDID" "$APP"
D=$(data); echo "$D" > "$OUT/container.txt"
log "1. Fresh install. Seed only the app's copy (as if the web storage had been wiped), then start the app."
mkdir -p "$D/Library/Preferences"
python3 - "$D/Library/Preferences/$BID.plist" "$PROG" "$SETS" <<'PY'
import plistlib,sys
plistlib.dump({"CapacitorStorage.riddle-games:progress:v1":sys.argv[2],"CapacitorStorage.riddle-games:settings:v1":sys.argv[3],"CapacitorStorage.riddle-games:level:v1":""},open(sys.argv[1],"wb"))
PY
show "1a. before start"
run_app 1-restored-from-copy 30
show "1b. after start: the copy should have been put back into web storage"

log "2. Delete the app's copy; web storage alone holds the saves. Start again."
reboot_sim() { $S shutdown "$UDID"; sleep 2; "$@"; $S boot "$UDID"; $S bootstatus "$UDID" -b > /dev/null; }
# Shut the simulator down first, so that no settings daemon still holds the file in memory.
reboot_sim rm -f "$D/Library/Preferences/$BID.plist"
run_app 2-copy-rebuilt
show "2b. after start: web storage kept across starts, and the copy rebuilt from it"

log "3. Delete the whole web data folder (Library/WebKit), as an eviction would. Start again."
log "   Library tree before:"; (cd "$D/Library" && find . -maxdepth 4 | sort) | tee -a "$OUT/log.txt"
reboot_sim rm -rf "$D/Library/WebKit"
run_app 3-restored-after-webkit-wiped
show "3b. after start: saves back from the copy"

log "4. Backup exclusion: every item in the data container that is marked excluded from backup"
python3 - "$D" <<'PY' | tee -a "$OUT/log.txt" "$OUT/backup-exclusion.txt"
import os,subprocess,sys
root=sys.argv[1]; hits=0
for dp,dns,fns in os.walk(root):
  for n in [dp]+[os.path.join(dp,f) for f in fns]:
    r=subprocess.run(["xattr","-p","com.apple.metadata:com_apple_backup_excludeItem",n],capture_output=True)
    if r.returncode==0: hits+=1; print("  EXCLUDED:",os.path.relpath(n,root))
print("  excluded items:",hits)
PY
cat > "$OUT/excl.swift" <<'SW'
import Foundation
let root = URL(fileURLWithPath: CommandLine.arguments[1])
for p in ["Library", "Library/Preferences", "Library/WebKit", "Library/Caches", "Documents", "tmp"] {
  let u = root.appendingPathComponent(p)
  let v = try? u.resourceValues(forKeys: [.isExcludedFromBackupKey])
  print("  \(p): exists=\(FileManager.default.fileExists(atPath: u.path)) excludedFromBackup=\(String(describing: v?.isExcludedFromBackup))")
}
let e = FileManager.default.enumerator(at: root.appendingPathComponent("Library/WebKit"), includingPropertiesForKeys: [.isExcludedFromBackupKey])
while let u = e?.nextObject() as? URL { if (try? u.resourceValues(forKeys: [.isExcludedFromBackupKey]))?.isExcludedFromBackup == true { print("  WebKit excluded: \(u.path.replacingOccurrences(of: root.path, with: ""))") } }
SW
swift "$OUT/excl.swift" "$D" 2>&1 | tee -a "$OUT/log.txt"
log "   Library tree after:"; (cd "$D/Library" && find . -maxdepth 6 | sort) | tee -a "$OUT/log.txt"

log "5. Tracking prevention's own records (ResourceLoadStatistics), if any"
find "$D/Library" -path '*ResourceLoadStatistics*' -name '*.db' | while read -r f; do echo "   file: ${f#$D/}" | tee -a "$OUT/log.txt"
  python3 - "$f" <<'PY' | tee -a "$OUT/log.txt"
import sqlite3,sys
c=sqlite3.connect("file:"+sys.argv[1]+"?mode=ro",uri=True)
for (t,) in c.execute("select name from sqlite_master where type='table'"):
  rows=list(c.execute(f"select * from {t} limit 20"))
  print(f"   table {t}: {len(rows)} rows (first 20)"); [print("     ",r) for r in rows]
PY
done

log "6. Install the same build again over it (as an update, or a re-download after Offload App keeps the data)"
$S install "$UDID" "$APP"; run_app 6-after-reinstall-over
show "6b. after reinstall over"

log "7. Delete the app, then install again"
$S uninstall "$UDID" "$BID"; sleep 2
show "7a. deleted"
$S install "$UDID" "$APP"; run_app 7-after-delete-and-install
show "7b. after delete and install"
log "done"
