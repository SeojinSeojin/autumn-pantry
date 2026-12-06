// Encodes a list of JPEG frames into an H.264 MP4 at a constant frame rate (macOS AVFoundation).
// usage: swift encode-frames.swift <list.txt> <out.mp4> <fps> <maxWidth> <maxHeight>
// Frames are scaled to fit maxWidth×maxHeight (keeping aspect, even dimensions).
import AVFoundation
import CoreImage
import Foundation
import ImageIO

let a = CommandLine.arguments
guard a.count >= 6 else { print("usage: encode-frames <list> <out> <fps> <w> <h>"); exit(1) }
let files = try String(contentsOfFile: a[1], encoding: .utf8).split(separator: "\n").map(String.init)
let outURL = URL(fileURLWithPath: a[2])
let fps = Int32(a[3])!
let maxW = Double(a[4])!, maxH = Double(a[5])!

func load(_ path: String) -> CGImage? {
  guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil) else { return nil }
  return CGImageSourceCreateImageAtIndex(src, 0, nil)
}
guard let first = load(files[0]) else { print("cannot read first frame"); exit(1) }
let scale = min(maxW / Double(first.width), maxH / Double(first.height), 1.0)
let w = Int(Double(first.width) * scale) / 2 * 2, h = Int(Double(first.height) * scale) / 2 * 2

try? FileManager.default.removeItem(at: outURL)
let writer = try AVAssetWriter(outputURL: outURL, fileType: .mp4)
let settings: [String: Any] = [
  AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: w, AVVideoHeightKey: h,
  AVVideoCompressionPropertiesKey: [
    AVVideoAverageBitRateKey: w * h * 3, AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
    AVVideoMaxKeyFrameIntervalKey: Int(fps) * 2,
  ],
]
let input = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
input.expectsMediaDataInRealTime = false
let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
  kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: w, kCVPixelBufferHeightKey as String: h,
])
writer.add(input)
writer.startWriting()
writer.startSession(atSourceTime: .zero)

let ctxCS = CGColorSpace(name: CGColorSpace.sRGB)!
var cache: (String, CVPixelBuffer)? = nil
for (i, f) in files.enumerated() {
  var buf: CVPixelBuffer
  if let c = cache, c.0 == f { buf = c.1 } else {
    guard let img = load(f) else { continue }
    var pb: CVPixelBuffer?
    CVPixelBufferPoolCreatePixelBuffer(nil, adaptor.pixelBufferPool!, &pb)
    buf = pb!
    CVPixelBufferLockBaseAddress(buf, [])
    let ctx = CGContext(data: CVPixelBufferGetBaseAddress(buf), width: w, height: h, bitsPerComponent: 8,
                        bytesPerRow: CVPixelBufferGetBytesPerRow(buf), space: ctxCS,
                        bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
    ctx.interpolationQuality = .high
    ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
    CVPixelBufferUnlockBaseAddress(buf, [])
    cache = (f, buf)
  }
  while !input.isReadyForMoreMediaData { usleep(2000) }
  adaptor.append(buf, withPresentationTime: CMTime(value: CMTimeValue(i), timescale: fps))
}
input.markAsFinished()
let done = DispatchSemaphore(value: 0)
writer.finishWriting { done.signal() }
done.wait()
if writer.status != .completed { print("encode failed: \(String(describing: writer.error))"); exit(1) }
print("wrote \(outURL.path) \(w)x\(h) \(files.count) frames @ \(fps) fps")
