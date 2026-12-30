import AppKit

// Tells the plugin about app switches, and opens apps for it. One JSON object
// per line: events on stdout, requests on stdin. See docs/helper-plan.md.

let workspace = NSWorkspace.shared
/// Apps already reported, so that background apps quitting stay unreported.
var reported: Set<String> = []
/// Counts open requests, so that an older one can't pull its app forward over a newer one.
var latestOpen = 0

func send(_ event: String, _ fields: [String: Any]) {
    let message = fields.merging(["event": event]) { _, new in new }
    guard var line = try? JSONSerialization.data(
        withJSONObject: message, options: [.sortedKeys, .withoutEscapingSlashes]) else { return }
    line.append(0x0A)
    FileHandle.standardOutput.write(line)
}

func warn(_ text: String) {
    FileHandle.standardError.write(Data("appstack-helper: \(text)\n".utf8))
}

/// The app's ID and name, or nil for background and menu bar only apps.
func describe(_ app: NSRunningApplication?) -> [String: Any]? {
    guard let app, app.activationPolicy == .regular, let id = app.bundleIdentifier else { return nil }
    return ["id": id, "name": app.localizedName ?? id]
}

func observe(_ name: Notification.Name, _ handle: @escaping (NSRunningApplication) -> Void) {
    workspace.notificationCenter.addObserver(forName: name, object: nil, queue: .main) { note in
        if let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication { handle(app) }
    }
}

func report(_ event: String, _ app: NSRunningApplication) {
    guard let fields = describe(app), let id = fields["id"] as? String else { return }
    reported.insert(id)
    send(event, fields)
}

func reportQuit(_ app: NSRunningApplication) {
    guard let id = app.bundleIdentifier, reported.contains(id) else { return }
    let another = workspace.runningApplications.contains {
        $0.bundleIdentifier == id && $0.processIdentifier != app.processIdentifier
            && !$0.isTerminated && $0.activationPolicy == .regular
    }
    if another { return }
    reported.remove(id)
    send("quit", ["id": id])
}

func locate(_ id: String) -> URL? {
    workspace.runningApplications.first { $0.bundleIdentifier == id && $0.activationPolicy == .regular }?.bundleURL
        ?? workspace.urlForApplication(withBundleIdentifier: id)
}

/// Waits up to `seconds` for the app to be in front.
func waitForFront(_ id: String, seconds: Double, then done: @escaping (Bool) -> Void) {
    let deadline = Date().addingTimeInterval(seconds)
    func check() {
        if workspace.frontmostApplication?.bundleIdentifier == id { return done(true) }
        if Date() > deadline { return done(false) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.025, execute: check)
    }
    check()
}

/// macOS may decline to bring an app forward, so this checks, and tries `open` once if it did.
func open(_ id: String) {
    latestOpen += 1
    let request = latestOpen
    func reply(_ ok: Bool, _ method: String) { send("opened", ["id": id, "ok": ok, "method": method]) }

    guard let url = locate(id) else { return reply(false, "not_found") }
    let configuration = NSWorkspace.OpenConfiguration()
    configuration.activates = true
    workspace.openApplication(at: url, configuration: configuration) { _, error in
        DispatchQueue.main.async {
            if let error { warn("openApplication \(id): \(error.localizedDescription)") }
            waitForFront(id, seconds: error == nil ? 1.5 : 0) { inFront in
                if inFront { return reply(true, "workspace") }
                if request != latestOpen { return reply(false, "superseded") }
                let command = Process()
                command.executableURL = URL(fileURLWithPath: "/usr/bin/open")
                command.arguments = ["-b", id]
                command.standardInput = FileHandle.nullDevice
                command.standardOutput = FileHandle.standardError
                do { try command.run() } catch { return reply(false, "open") }
                waitForFront(id, seconds: 2) { reply($0, "open") }
            }
        }
    }
}

/// 144 x 144 PNGs of the app's icon: as it is, and in dark gray for an app that has quit. The gray ones say
/// "Hold to hide" in small text above the icon, brighter at each step while the key is held, then "Let go to hide"
/// in large green text over it.
func sendIcon(_ id: String) {
    let side = 144
    guard let url = locate(id),
          let bitmap = NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: side, pixelsHigh: side, bitsPerSample: 8, samplesPerPixel: 4,
            hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: side * 4, bitsPerPixel: 32)
    else { return send("icon", ["id": id, "ok": false]) }

    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
    NSGraphicsContext.current?.imageInterpolation = .high
    workspace.icon(forFile: url.path).draw(in: NSRect(x: 0, y: 0, width: side, height: side))
    NSGraphicsContext.restoreGraphicsState()
    let normal = bitmap.representation(using: .png, properties: [:])

    // Asked for only now: changes through a pointer from before the first export are ignored.
    guard let pixels = bitmap.bitmapData else { return send("icon", ["id": id, "ok": false]) }
    for i in stride(from: 0, to: side * side * 4, by: 4) {
        let luminance = 0.2126 * Double(pixels[i]) + 0.7152 * Double(pixels[i + 1]) + 0.0722 * Double(pixels[i + 2])
        let gray = UInt8(luminance * 0.3)
        (pixels[i], pixels[i + 1], pixels[i + 2]) = (gray, gray, gray)
    }
    /// The gray icon with text at the top, where a finger on the key covers it least.
    func hint(_ text: String, _ color: NSColor, size: CGFloat, shade: CGFloat = 0) -> String? {
        guard let copy = bitmap.copy() as? NSBitmapImageRep else { return nil }
        let centered = NSMutableParagraphStyle()
        centered.alignment = .center
        let hint = NSAttributedString(string: text, attributes: [
            .font: NSFont.systemFont(ofSize: size, weight: .bold), .foregroundColor: color, .paragraphStyle: centered,
        ])
        let height = hint.size().height
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: copy)
        NSColor(white: 0, alpha: shade).set()
        NSRect(x: 0, y: 0, width: side, height: side).fill(using: .sourceAtop)
        hint.draw(in: NSRect(x: 0, y: CGFloat(side) - height, width: CGFloat(side), height: height))
        NSGraphicsContext.restoreGraphicsState()
        return copy.representation(using: .png, properties: [:])?.base64EncodedString()
    }
    let fade = [0.42, 0.6, 0.8, 1].map { hint("Hold to hide", NSColor(white: $0, alpha: 1), size: 18) }
    let green = hint("Let go\nto hide", NSColor(srgbRed: 0.2, green: 0.9, blue: 0.35, alpha: 1), size: 32, shade: 0.3)
    let closed = (fade + [green]).compactMap { $0 }
    guard let normal, closed.count == 5 else { return send("icon", ["id": id, "ok": false]) }
    send("icon", ["id": id, "ok": true, "png": normal.base64EncodedString(), "closed": closed])
}

func handle(_ line: String) {
    let request = (try? JSONSerialization.jsonObject(with: Data(line.utf8))) as? [String: Any]
    if let id = request?["open"] as? String { return open(id) }
    if let id = request?["icon"] as? String { return sendIcon(id) }
    warn("not a request: \(line)")
}

observe(NSWorkspace.didLaunchApplicationNotification) { report("launched", $0) }
observe(NSWorkspace.didActivateApplicationNotification) { report("activated", $0) }
observe(NSWorkspace.didTerminateApplicationNotification) { reportQuit($0) }

var running: [[String: Any]] = []
for app in workspace.runningApplications {
    guard let fields = describe(app), let id = fields["id"] as? String, reported.insert(id).inserted else { continue }
    running.append(fields)
}
send("ready", ["running": running, "front": describe(workspace.frontmostApplication)?["id"] ?? NSNull()])

// Input closes when the plugin exits, however it exits, and that ends the helper too.
Thread.detachNewThread {
    while let line = readLine() {
        DispatchQueue.main.async { handle(line) }
    }
    exit(0)
}
RunLoop.main.run()
