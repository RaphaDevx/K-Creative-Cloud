import XCTest
@testable import KCreative

final class AssetLibraryTests: XCTestCase {
    func testSearchSeparatesTypeAndFindsDiacriticsAndTags() {
        let asset = CreativeAsset(id: UUID(), name: "Wasserflasche.scene3d", storedFilename: "bottle.scene3d", kind: "3d", tags: ["Getränk", "Produkt"])
        XCTAssertTrue(asset.matches("getrank wasser", kind: "3d"))
        XCTAssertFalse(asset.matches("wasser", kind: "midi"))
    }
    func testLocalImportAndMetadataRoundTripKeepsSource() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let source = root.appendingPathComponent("melodie.mid")
        try Data([1,2,3]).write(to: source)
        let disk = try DiskLibrary(root: root.appendingPathComponent("library"))
        var imported = try disk.importFile(source); imported.tags = ["Refrain"]
        try disk.save([imported])
        XCTAssertEqual(try disk.read().first?.tags, ["Refrain"])
        XCTAssertTrue(FileManager.default.fileExists(atPath: source.path))
        XCTAssertEqual(try Data(contentsOf: disk.file(for: imported)), Data([1,2,3]))
    }
    func testStoredPathAndServerOriginCannotEscape() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let disk = try DiskLibrary(root: root)
        let asset = CreativeAsset(id: UUID(), name: "unsafe", storedFilename: "../unsafe", kind: "other")
        XCTAssertThrowsError(try disk.file(for: asset))
        XCTAssertThrowsError(try CreativeServer(address: "http://example.com", token: "public-fixture"))
        XCTAssertThrowsError(try CreativeServer(address: "https://user@example.com", token: "public-fixture"))
    }
}
