import SwiftUI
import UIKit
import SceneKit

struct NativeScenePreview: View {
    let url: URL
    @State private var scene: SCNScene?
    @State private var issue: String?
    var body: some View {
        Group {
            if let scene { SceneView(scene: scene, options: [.allowsCameraControl, .autoenablesDefaultLighting]) }
            else if let issue { ContentUnavailableView("Vorschau nicht verfügbar", systemImage: "cube", description: Text(issue)) }
            else { ProgressView("Szene wird geladen…") }
        }.task(id: url) {
            do { scene = try load(); issue = nil }
            catch { issue = error.localizedDescription }
        }
    }
    func load() throws -> SCNScene {
        if url.pathExtension.lowercased() != "scene3d" { return try SCNScene(url: url) }
        let data = try Data(contentsOf: url)
        guard data.count <= 16 * 1024 * 1024, let document = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let saved = document["scene"] as? [String: Any], let objects = saved["objects"] as? [[String: Any]], objects.count <= 256 else { throw CocoaError(.fileReadCorruptFile) }
        let scene = SCNScene()
        var allVertices = 0
        for object in objects where object["visible"] as? Bool != false {
            guard let mesh = object["mesh"] as? [String: Any], let positions = mesh["positions"] as? [[Float]], let faces = mesh["faces"] as? [[Int]],
                  positions.allSatisfy({$0.count == 3 && $0.allSatisfy(\.isFinite)}) else { throw CocoaError(.fileReadCorruptFile) }
            allVertices += positions.count
            guard allVertices <= 100000 else { throw CocoaError(.fileReadTooLarge) }
            let vertices = positions.map { SCNVector3($0[0], $0[1], $0[2]) }
            var indices: [Int32] = []
            for face in faces where face.count >= 3 {
                guard face.allSatisfy({positions.indices.contains($0)}) else { throw CocoaError(.fileReadCorruptFile) }
                for i in 1..<(face.count-1) { indices += [Int32(face[0]), Int32(face[i]), Int32(face[i+1])] }
            }
            let geometry = SCNGeometry(sources: [SCNGeometrySource(vertices: vertices)], elements: [SCNGeometryElement(indices: indices, primitiveType: .triangles)])
            let color = object["color"] as? [CGFloat] ?? [0.6, 0.8, 0.7]
            let material = SCNMaterial(); material.isDoubleSided = true
            if color.count == 3 { material.diffuse.contents = UIColor(red: color[0], green: color[1], blue: color[2], alpha: 1) }
            geometry.materials = [material]
            let node = SCNNode(geometry: geometry)
            if let transform = object["transform"] as? [String: [Float]] {
                if let p = transform["translation"], p.count == 3 { node.position = SCNVector3(p[0], p[1], p[2]) }
                if let p = transform["scale"], p.count == 3 { node.scale = SCNVector3(p[0], p[1], p[2]) }
                if let p = transform["rotation_degrees"], p.count == 3 { node.eulerAngles = SCNVector3(p[0] * .pi/180, p[1] * .pi/180, p[2] * .pi/180) }
            }
            scene.rootNode.addChildNode(node)
        }
        scene.background.contents = UIColor.secondarySystemBackground
        return scene
    }
}
