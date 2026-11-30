import Foundation
import Security

struct ServerAsset: Decodable, Identifiable, Sendable {
    let id: String
    let name: String
    let kind: String
    let project: String
    let tags: [String]
}
struct ServerCatalog: Decodable { let items: [ServerAsset]; let total: Int }
enum ConnectionError: LocalizedError {
    case invalidURL, rejected(Int), invalidResponse
    var errorDescription: String? {
        switch self {
        case .invalidURL: return "Eine HTTPS-Serveradresse ohne Anmeldedaten oder Pfad eingeben."
        case .rejected(let code): return "Serveranfrage abgelehnt (HTTP \(code)). Adresse und Sitzungsschlüssel prüfen."
        case .invalidResponse: return "Die Antwort stammt nicht von einem kompatiblen K-Creative-Server."
        }
    }
}
struct SessionKeychain {
    private let service = "cloud.k-creative.companion.server"
    func read(server: String) -> String? {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: server.trimmingCharacters(in: CharacterSet(charactersIn: "/")), kSecReturnData as String: true]
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess, let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }
    func save(_ value: String, server: String) throws {
        let base: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: server.trimmingCharacters(in: CharacterSet(charactersIn: "/"))]
        SecItemDelete(base as CFDictionary)
        guard !value.isEmpty else { return }
        var query = base
        query[kSecValueData as String] = Data(value.utf8)
        query[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        guard SecItemAdd(query as CFDictionary, nil) == errSecSuccess else { throw CocoaError(.fileWriteNoPermission) }
    }
}
private final class OriginGuard: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    let origin: URL
    init(_ origin: URL) { self.origin = origin; super.init() }
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        let target = request.url
        completionHandler(target?.scheme == origin.scheme && target?.host == origin.host && target?.port == origin.port ? request : nil)
    }
}
struct CreativeServer {
    let origin: URL
    let token: String
    init(address: String, token: String) throws {
        guard let url = URL(string: address), url.scheme == "https", url.host != nil, url.user == nil, url.password == nil,
              url.query == nil, url.fragment == nil, url.path.isEmpty || url.path == "/", !token.isEmpty, token.count <= 4096, !token.contains(where: \.isNewline) else { throw ConnectionError.invalidURL }
        self.origin = url; self.token = token
    }
    func request(_ path: String) -> URLRequest {
        var request = URLRequest(url: origin.appendingPathComponent(path))
        request.setValue(token, forHTTPHeaderField: "X-K-Creative-Token")
        request.timeoutInterval = 20
        return request
    }
    func catalog(query: String) async throws -> ServerCatalog {
        var request = request("api/creative/library")
        var components = URLComponents(url: request.url!, resolvingAgainstBaseURL: false)!
        components.queryItems = [URLQueryItem(name: "q", value: query)]
        request.url = components.url
        let session = URLSession(configuration: .ephemeral, delegate: OriginGuard(origin), delegateQueue: nil)
        defer { session.finishTasksAndInvalidate() }
        let (data, response) = try await session.data(for: request)
        guard let response = response as? HTTPURLResponse, response.statusCode == 200 else { throw ConnectionError.rejected((response as? HTTPURLResponse)?.statusCode ?? 0) }
        return try JSONDecoder().decode(ServerCatalog.self, from: data)
    }
    func download(_ asset: ServerAsset, to library: DiskLibrary) async throws -> CreativeAsset {
        guard UUID(uuidString: asset.id) != nil else { throw ConnectionError.invalidResponse }
        let session = URLSession(configuration: .ephemeral, delegate: OriginGuard(origin), delegateQueue: nil)
        defer { session.finishTasksAndInvalidate() }
        let (temp, response) = try await session.download(for: request("api/creative/library/file/" + asset.id))
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw ConnectionError.rejected((response as? HTTPURLResponse)?.statusCode ?? 0) }
        let name = (asset.name as NSString).lastPathComponent
        guard !name.hasPrefix("."), !name.contains("\\") else { throw ConnectionError.invalidResponse }
        let staging = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: staging, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: staging) }
        let file = staging.appendingPathComponent(String(name.prefix(180)))
        try FileManager.default.moveItem(at: temp, to: file)
        var imported = try library.importFile(file); imported.tags = asset.tags; imported.collection = asset.project
        return imported
    }
}

extension CreativeServer {
    func json<T: Decodable>(_ path: String, payload: Data? = nil) async throws -> T {
        var request = request(path)
        if let payload { request.httpMethod = "POST"; request.httpBody = payload; request.setValue("application/json", forHTTPHeaderField: "Content-Type") }
        request.timeoutInterval = 150
        let session = URLSession(configuration: .ephemeral, delegate: OriginGuard(origin), delegateQueue: nil)
        defer { session.finishTasksAndInvalidate() }
        let (data, response) = try await session.data(for: request)
        guard let response = response as? HTTPURLResponse, response.statusCode == 200 else { throw ConnectionError.rejected((response as? HTTPURLResponse)?.statusCode ?? 0) }
        guard data.count <= 2 * 1024 * 1024 else { throw ConnectionError.invalidResponse }
        return try JSONDecoder().decode(T.self, from: data)
    }
}
