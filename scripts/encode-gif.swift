// Encodes a list of frames into an animated GIF (macOS ImageIO), so no ffmpeg is needed.
// usage: swift encode-gif.swift <list.txt> <out.gif> <srcFps> <gifFps> <maxWidth>
import AppKit
import Foundation
import ImageIO
import UniformTypeIdentifiers

let a = CommandLine.arguments
guard a.count >= 6 else { print("usage: encode-gif <list> <out.gif> <srcFps> <gifFps> <maxWidth>"); exit(1) }
let all = try String(contentsOfFile: a[1], encoding: .utf8).split(separator: "\n").map(String.init)
let srcFps = Double(a[3])!, gifFps = Double(a[4])!, maxW = Double(a[5])!
let step = max(1, Int((srcFps / gifFps).rounded()))
let files = stride(from: 0, to: all.count, by: step).map { all[$0] }
let delay = Double(step) / srcFps

func load(_ p: String) -> CGImage? {
  guard let s = CGImageSourceCreateWithURL(URL(fileURLWithPath: p) as CFURL, nil) else { return nil }
  return CGImageSourceCreateImageAtIndex(s, 0, nil)
}
guard let first = load(files[0]) else { print("cannot read first frame"); exit(1) }
let scale = min(1, maxW / Double(first.width))
let w = Int(Double(first.width) * scale), h = Int(Double(first.height) * scale)

let url = URL(fileURLWithPath: a[2])
guard let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.gif.identifier as CFString, files.count, nil) else { exit(1) }
CGImageDestinationSetProperties(dest, [kCGImagePropertyGIFDictionary: [kCGImagePropertyGIFLoopCount: 0]] as CFDictionary)
let frameProps = [kCGImagePropertyGIFDictionary: [kCGImagePropertyGIFDelayTime: delay, kCGImagePropertyGIFUnclampedDelayTime: delay]] as CFDictionary
let cs = CGColorSpace(name: CGColorSpace.sRGB)!
for f in files {
  guard let img = load(f) else { continue }
  let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: cs, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
  ctx.interpolationQuality = .high
  ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
  CGImageDestinationAddImage(dest, ctx.makeImage()!, frameProps)
}
guard CGImageDestinationFinalize(dest) else { print("finalize failed"); exit(1) }
let size = (try? FileManager.default.attributesOfItem(atPath: url.path)[.size] as? Int) ?? 0
print("wrote \(url.path) \(w)x\(h) \(files.count) frames @ \(Int(gifFps)) fps, \(size / 1024) KB")
