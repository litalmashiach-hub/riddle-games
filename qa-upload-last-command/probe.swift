// Says whether this process can look a name up, reach a web address, and open a connection by Apple's own two ways.
import Foundation
import Network

let host = CommandLine.arguments[1]

var info: UnsafeMutablePointer<addrinfo>? = nil
print("name lookup: \(getaddrinfo(host, "443", nil, &info) == 0 ? "OPEN" : "closed")")

let s1 = DispatchSemaphore(value: 0)
var web = "closed (no answer in 15 s)"
let c = URLSessionConfiguration.ephemeral
c.timeoutIntervalForRequest = 12
URLSession(configuration: c).dataTask(with: URL(string: "https://\(host)/")!) { _, r, e in
  if let h = r as? HTTPURLResponse { web = "OPEN (\(h.statusCode))" } else { web = "closed (\((e as NSError?)?.code ?? 0))" }
  s1.signal()
}.resume()
_ = s1.wait(timeout: .now() + 15)
print("URLSession: \(web)")

let s2 = DispatchSemaphore(value: 0)
var nw = "closed (no connection in 10 s)"
let n = NWConnection(host: NWEndpoint.Host(host), port: 443, using: .tcp)
n.stateUpdateHandler = { st in
  switch st {
  case .ready: nw = "OPEN"; s2.signal()
  case .failed(let e), .waiting(let e): nw = "closed (\(e))"; s2.signal()
  default: break
  }
}
n.start(queue: .global())
_ = s2.wait(timeout: .now() + 10)
print("Network framework: \(nw)")
