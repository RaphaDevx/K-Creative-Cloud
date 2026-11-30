import SwiftUI
import UIKit
import UniformTypeIdentifiers
import QuickLook
import AVKit

struct WorkbenchView: View {
    @EnvironmentObject private var model: LibraryModel
    @State private var importing = false
    @State private var connection = false
    @State private var showAssistant = false
    @State private var editing: CreativeAsset?
    var body: some View {
        NavigationSplitView {
            List {
                Section("Bibliothek") {
                    filter("Alle Dateien", symbol: "square.grid.2x2", kind: nil)
                    filter("3D & Modelle", symbol: "cube", kind: "3d")
                    filter("Foto & Design", symbol: "photo", kind: "2d")
                    filter("Audio", symbol: "waveform", kind: "audio")
                    filter("MIDI & Melodien", symbol: "pianokeys", kind: "midi")
                    filter("Video", symbol: "film", kind: "video")
                }
                Section("Arbeitsplatz") {
                    Button { showAssistant = true } label: { Label("Lokale KI", systemImage: "sparkles") }
                    Button { connection = true } label: { Label("Server verbinden", systemImage: "network") }
                    Label(model.remoteStatus, systemImage: model.remote.isEmpty ? "externaldrive" : "checkmark.icloud").font(.caption).foregroundStyle(.secondary)
                }
                Section { Text("Lokal beginnen. Bei Bedarf verbinden.").font(.caption).foregroundStyle(.secondary) }
            }.navigationTitle("K-Creative")
        } content: {
            List(selection: $model.selection) {
                ForEach(model.filtered) { asset in
                    HStack(spacing: 12) {
                        Image(systemName: symbol(asset.kind)).font(.title2).foregroundStyle(.tint).frame(width: 32)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(asset.name).lineLimit(2)
                            Text(([asset.collection] + asset.tags).filter { !$0.isEmpty }.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary)
                        }
                    }.padding(.vertical, 5).tag(asset.id)
                    .contextMenu { Button("Namen & Tags bearbeiten") { editing = asset } }
                }
            }.overlay {
                if model.filtered.isEmpty {
                    ContentUnavailableView {
                        Label(model.assets.isEmpty ? "Deine Ideen haben hier Platz." : "Keine passenden Dateien", systemImage: "square.stack.3d.up")
                    } description: { Text(model.assets.isEmpty ? "Importiere Dateien für deine lokale Bibliothek. Ein Server ist dafür nicht nötig." : "Ändere Suchbegriffe oder Dateityp.") }
                    actions: { if model.assets.isEmpty { Button("Dateien importieren") { importing = true }.buttonStyle(.borderedProminent) } }
                }
            }
            .navigationTitle("Bibliothek")
            .searchable(text: $model.search, prompt: "Name, Tag oder Sammlung")
            .toolbar { ToolbarItem(placement: .primaryAction) { Button { importing = true } label: { Label("Importieren", systemImage: "plus") } } }
        } detail: {
            if let asset = model.selected, let disk = model.disk, let url = try? disk.file(for: asset) {
                AssetPreview(asset: asset, url: url).toolbar {
                    ToolbarItemGroup(placement: .primaryAction) {
                        ShareLink(item: url) { Label("Teilen", systemImage: "square.and.arrow.up") }
                        Button { editing = asset } label: { Label("Informationen", systemImage: "info.circle") }
                    }
                }
            } else { ContentUnavailableView("Raum für dein nächstes Projekt", systemImage: "rectangle.on.rectangle", description: Text("Wähle eine Datei. Vorschau und Metadaten bleiben gemeinsam im Blick.")) }
        }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.data, .content], allowsMultipleSelection: true) { result in
            switch result { case .success(let urls): model.importFiles(urls); case .failure(let error): model.error = error.localizedDescription }
        }
        .sheet(isPresented: $connection) { ServerConnectionView().environmentObject(model) }
        .sheet(isPresented: $showAssistant) { NavigationStack { AssistantWorkbenchView().environmentObject(model).toolbar { ToolbarItem(placement: .confirmationAction) { Button("Fertig") { showAssistant = false } } } } }
        .sheet(item: $editing) { asset in MetadataView(asset: asset).environmentObject(model) }
        .alert("K-Creative", isPresented: Binding(get: {model.error != nil}, set: {if !$0 {model.error = nil}})) { Button("OK") { model.error = nil } } message: { Text(model.error ?? "") }
    }
    private func filter(_ name: String, symbol: String, kind: String?) -> some View {
        Button { model.kind = kind } label: { HStack { Label(name, systemImage: symbol); Spacer(); if model.kind == kind { Image(systemName: "checkmark").accessibilityLabel("Ausgewählt") } } }.tint(model.kind == kind ? .accentColor : .primary)
    }
    private func symbol(_ kind: String) -> String { ["3d":"cube","2d":"photo","audio":"waveform","midi":"pianokeys","video":"film"][kind] ?? "doc" }
}

struct AssetPreview: View {
    let asset: CreativeAsset
    let url: URL
    @State private var quickLook: URL?
    @State private var player: AVPlayer?
    var body: some View {
        Group {
            if asset.kind == "3d" && ["scene3d", "usdz", "obj", "dae", "scn"].contains(url.pathExtension.lowercased()) { NativeScenePreview(url: url) }
            else if asset.kind == "audio" || asset.kind == "video" {
                VideoPlayer(player: player).onAppear { player = AVPlayer(url: url) }.onDisappear { player?.pause(); player = nil }
            } else if asset.kind == "2d", let image = UIImage(contentsOfFile: url.path) { Image(uiImage: image).resizable().scaledToFit().padding() }
            else { ContentUnavailableView { Label(asset.name, systemImage: "doc") } description: { Text("Originaldatei lokal verfügbar. MIDI und native Fachformate lassen sich teilen oder mit einem passenden Editor öffnen.") } actions: { Button("Dateivorschau öffnen") { quickLook = url } } }
        }.navigationTitle(asset.name).navigationBarTitleDisplayMode(.inline).quickLookPreview($quickLook)
    }
}

struct MetadataView: View {
    let asset: CreativeAsset
    @EnvironmentObject private var model: LibraryModel
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var tags = ""
    @State private var collection = ""
    var body: some View {
        NavigationStack {
            Form { TextField("Name", text: $name); TextField("Tags, mit Komma getrennt", text: $tags); TextField("Sammlung", text: $collection) }
            .navigationTitle("Dateiinformationen")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Abbrechen") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Sichern") { model.update(asset, name: name, tags: tags, collection: collection); dismiss() }.disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty) }
            }.onAppear { name = asset.name; tags = asset.tags.joined(separator: ", "); collection = asset.collection }
        }.presentationDetents([.medium, .large])
    }
}

struct ServerConnectionView: View {
    @EnvironmentObject private var model: LibraryModel
    @Environment(\.dismiss) private var dismiss
    @State private var token = ""
    @State private var busy = false
    var body: some View {
        NavigationStack {
            Form {
                Section("Dein K-Creative-Server") {
                    TextField("https://creative.example.ch", text: $model.serverAddress).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                    SecureField("Sitzungsschlüssel", text: $token)
                    Button(busy ? "Verbinde…" : "Verbinden & Bibliothek laden") { busy = true; Task { await model.connect(token: token); busy = false } }.disabled(busy || token.isEmpty)
                    Text(model.remoteStatus).foregroundStyle(.secondary)
                }
                Section { Text("Nur die von dir freigegebenen Serverordner sind sichtbar. Heruntergeladene Dateien sind lokale Kopien; eine automatische Zusammenführung von Änderungen ist noch nicht eingerichtet.") }
                if !model.remote.isEmpty { Section("Serverdateien") {
                    ForEach(model.remote) { asset in Button { Task { await model.importRemote(asset) } } label: { HStack { VStack(alignment: .leading) { Text(asset.name); Text(asset.project).font(.caption).foregroundStyle(.secondary) }; Spacer(); Image(systemName: "arrow.down.to.line") } }.accessibilityLabel("\(asset.name) lokal importieren") }
                } }
            }.navigationTitle("Server verbinden").toolbar { ToolbarItem(placement: .confirmationAction) { Button("Fertig") { dismiss() } } }.onAppear { token = SessionKeychain().read(server: model.serverAddress) ?? "" }.onChange(of: model.serverAddress) { _, value in token = SessionKeychain().read(server: value) ?? "" }
        }
    }
}
