import Foundation

struct CreativeAsset: Codable, Identifiable, Sendable {
    var id: UUID
    var name: String
    var storedFilename: String
    var kind: String
    var tags: [String] = []
    var collection: String = ""
    var importedAt: Date = .now

    func matches(_ query: String, kind filter: String?) -> Bool {
        if let filter, kind != filter { return false }
        let haystack = ([name, collection] + tags).joined(separator: " ").folding(options: [.caseInsensitive, .diacriticInsensitive], locale: .current)
        return query.split(separator: " ").allSatisfy { haystack.contains($0.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: .current)) }
    }
    static func kind(for url: URL) -> String {
        let suffix = url.pathExtension.lowercased()
        if ["scene3d", "blend", "obj", "glb", "gltf", "stl", "usdz"].contains(suffix) { return "3d" }
        if ["mid", "midi"].contains(suffix) { return "midi" }
        if ["wav", "mp3", "m4a", "flac", "aif", "aiff", "ogg"].contains(suffix) { return "audio" }
        if ["png", "jpg", "jpeg", "webp", "svg", "heic"].contains(suffix) { return "2d" }
        if ["mov", "mp4", "webm"].contains(suffix) { return "video" }
        return "other"
    }
}

struct DiskLibrary {
    let root: URL
    var catalog: URL { root.appendingPathComponent("library.json") }
    var files: URL { root.appendingPathComponent("Files", isDirectory: true) }
    init(root: URL) throws {
        self.root = root
        try FileManager.default.createDirectory(at: files, withIntermediateDirectories: true)
    }
    func read() throws -> [CreativeAsset] {
        guard FileManager.default.fileExists(atPath: catalog.path) else { return [] }
        return try JSONDecoder().decode([CreativeAsset].self, from: Data(contentsOf: catalog))
    }
    func save(_ assets: [CreativeAsset]) throws {
        try JSONEncoder().encode(assets).write(to: catalog, options: [.atomic, .completeFileProtectionUnlessOpen])
    }
    func file(for asset: CreativeAsset) throws -> URL {
        guard asset.storedFilename == (asset.storedFilename as NSString).lastPathComponent,
              !asset.storedFilename.hasPrefix("."), !asset.storedFilename.contains("\\") else { throw CocoaError(.fileReadInvalidFileName) }
        return files.appendingPathComponent(asset.storedFilename)
    }
    func importFile(_ source: URL) throws -> CreativeAsset {
        let access = source.startAccessingSecurityScopedResource()
        defer { if access { source.stopAccessingSecurityScopedResource() } }
        let size = try source.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey])
        guard size.isRegularFile == true, (size.fileSize ?? 0) <= 100 * 1024 * 1024 else { throw CocoaError(.fileReadTooLarge) }
        let id = UUID(), name = source.lastPathComponent
        let stored = id.uuidString + "-" + String(name.prefix(180))
        try FileManager.default.copyItem(at: source, to: files.appendingPathComponent(stored))
        return CreativeAsset(id: id, name: name, storedFilename: stored, kind: CreativeAsset.kind(for: source))
    }
}
