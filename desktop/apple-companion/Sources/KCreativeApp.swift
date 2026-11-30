import SwiftUI

@main struct KCreativeApp: App {
    @StateObject private var library = LibraryModel()
    var body: some Scene {
        WindowGroup { WorkbenchView().environmentObject(library).tint(Color(red: 0.18, green: 0.48, blue: 0.36)) }
    }
}
