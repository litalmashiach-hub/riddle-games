// TEST ONLY (NfvbT), never for merging. The Mac's own pointer, for the Apple Vision Pro simulator, where a click
// in Simulator's window is a look and a pinch. Prints windows and the screen; sends moves, clicks and drags.
//   vclick windows | screen | trusted | tap X Y [holdMs] | drag X1 Y1 X2 Y2 ms
import ApplicationServices
import CoreGraphics
import Foundation

let a = CommandLine.arguments
func post(_ t: CGEventType, _ p: CGPoint) {
  guard let e = CGEvent(mouseEventSource: nil, mouseType: t, mouseCursorPosition: p, mouseButton: .left) else { return }
  e.post(tap: .cghidEventTap)
}
func num(_ i: Int) -> Double { Double(a[i]) ?? 0 }

switch a.count > 1 ? a[1] : "" {
case "windows":
  let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
  var out: [[String: Any]] = []
  for w in list {
    let b = w[kCGWindowBounds as String] as? [String: Any] ?? [:]
    out.append([
      "owner": w[kCGWindowOwnerName as String] as? String ?? "",
      "name": w[kCGWindowName as String] as? String ?? "",
      "layer": w[kCGWindowLayer as String] as? Int ?? -1,
      "x": (b["X"] as? NSNumber)?.doubleValue ?? 0, "y": (b["Y"] as? NSNumber)?.doubleValue ?? 0,
      "w": (b["Width"] as? NSNumber)?.doubleValue ?? 0, "h": (b["Height"] as? NSNumber)?.doubleValue ?? 0,
    ])
  }
  let d = try! JSONSerialization.data(withJSONObject: out)
  print(String(data: d, encoding: .utf8)!)
case "screen":
  let b = CGDisplayBounds(CGMainDisplayID())
  print("\(Int(b.width)) \(Int(b.height))")
case "trusted":
  print("accessibility trusted: \(AXIsProcessTrusted())")
case "tap":
  let p = CGPoint(x: num(2), y: num(3))
  post(.mouseMoved, p)
  usleep(180_000)
  post(.leftMouseDown, p)
  usleep(UInt32((a.count > 4 ? Int(a[4]) ?? 70 : 70) * 1000))
  post(.leftMouseUp, p)
case "drag":
  let p1 = CGPoint(x: num(2), y: num(3)), p2 = CGPoint(x: num(4), y: num(5))
  let ms = max(200, Int(num(6)))
  post(.mouseMoved, p1)
  usleep(180_000)
  post(.leftMouseDown, p1)
  usleep(80_000)
  let steps = max(6, ms / 30)
  for i in 1...steps {
    let f = Double(i) / Double(steps)
    post(.leftMouseDragged, CGPoint(x: p1.x + (p2.x - p1.x) * f, y: p1.y + (p2.y - p1.y) * f))
    usleep(UInt32(ms * 1000 / steps))
  }
  usleep(80_000)
  post(.leftMouseUp, p2)
default:
  print("usage: vclick windows | screen | trusted | tap X Y [holdMs] | drag X1 Y1 X2 Y2 ms")
  exit(2)
}
