import Foundation
import SwiftUI

@MainActor final class LibraryModel: ObservableObject {
    @Published var assets: [CreativeAsset] = []
    @Published var search = ""
    @Published var kind: String?
    @Published var selection: UUID?
    @Published var error: String?
    @Published var remote: [ServerAsset] = []
    @Published var remoteStatus = "Nicht verbunden"
    @Published var serverAddress = UserDefaults.standard.string(forKey: "creative.server") ?? ""
    let disk: DiskLibrary?
    init() {
        do {
            let documents = try FileManager.default.url(for: .documentDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            let disk = try DiskLibrary(root: documents.appendingPathComponent("KCreative", isDirectory: true))
            let assets = try disk.read()
            self.disk = disk; self.assets = assets
        } catch { self.disk = nil; self.error = error.localizedDescription }
    }
    var filtered: [CreativeAsset] { assets.filter { $0.matches(search, kind: kind) }.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending } }
    var selected: CreativeAsset? { assets.first { $0.id == selection } }
    func importFiles(_ urls: [URL]) {
        guard let disk else { return }
        for url in urls {
            do { let asset = try disk.importFile(url); assets.append(asset); try disk.save(assets); selection = asset.id }
            catch { self.error = error.localizedDescription }
        }
    }
    func update(_ asset: CreativeAsset, name: String, tags: String, collection: String) {
        guard !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, name.count <= 180, let index = assets.firstIndex(where: {$0.id == asset.id}) else { return }
        let previous = assets
        assets[index].name = name
        assets[index].tags = Array(Set(tags.split(separator: ",").map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty && $0.count <= 64 })).sorted()
        assets[index].collection = String(collection.prefix(100))
        do { try disk?.save(assets) } catch { assets = previous; self.error = error.localizedDescription }
    }
    func connect(token: String) async {
        remoteStatus = "Verbinde…"
        do {
            let server = try CreativeServer(address: serverAddress, token: token)
            let catalog = try await server.catalog(query: search)
            try SessionKeychain().save(token, server: serverAddress)
            UserDefaults.standard.set(serverAddress, forKey: "creative.server")
            remote = catalog.items; remoteStatus = "\(catalog.total) Serverdateien"
        } catch { remoteStatus = "Nicht verbunden"; self.error = error.localizedDescription }
    }
    func importRemote(_ asset: ServerAsset) async {
        guard let disk, let token = SessionKeychain().read(server: serverAddress) else { return }
        do {
            let server = try CreativeServer(address: serverAddress, token: token)
            let imported = try await server.download(asset, to: disk)
            assets.append(imported); try disk.save(assets); selection = imported.id
        } catch { self.error = error.localizedDescription }
    }
}
