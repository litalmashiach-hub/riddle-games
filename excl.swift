import Foundation
let root = URL(fileURLWithPath: CommandLine.arguments[1])
for p in ["Library", "Library/Preferences", "Library/WebKit", "Library/Caches", "Documents", "tmp"] {
  let u = root.appendingPathComponent(p)
  let v = try? u.resourceValues(forKeys: [.isExcludedFromBackupKey])
  print("  \(p): exists=\(FileManager.default.fileExists(atPath: u.path)) excludedFromBackup=\(String(describing: v?.isExcludedFromBackup))")
}
let e = FileManager.default.enumerator(at: root.appendingPathComponent("Library/WebKit"), includingPropertiesForKeys: [.isExcludedFromBackupKey])
while let u = e?.nextObject() as? URL { if (try? u.resourceValues(forKeys: [.isExcludedFromBackupKey]))?.isExcludedFromBackup == true { print("  WebKit excluded: \(u.path.replacingOccurrences(of: root.path, with: ""))") } }
