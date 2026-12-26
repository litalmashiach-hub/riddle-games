import Metal
let d = MTLCreateSystemDefaultDevice()!
let f: [(String, MTLGPUFamily)] = [("apple1", .apple1), ("apple2", .apple2), ("apple3", .apple3), ("apple4", .apple4), ("apple5", .apple5), ("apple6", .apple6), ("apple7", .apple7), ("apple8", .apple8), ("mac2", .mac2), ("common1", .common1), ("common2", .common2), ("common3", .common3)]
print("device:", d.name, "| families:", f.filter { d.supportsFamily($0.1) }.map { $0.0 }.joined(separator: " "))
