import Foundation
import Tauri

private struct ProjectArgs: Decodable { let path: String }
private struct AccessArgs: Decodable {let path:String;let writing:Bool}
private struct Ticket: Decodable {let ticket:String}
final class StoragePlugin: Plugin {
    private let mutex = NSLock()
    private var access: [String:DispatchSemaphore] = [:]

    // Keep the accessor alive while Rust runs the ordinary path-based command.
    @objc public func beginAccess(_ invoke: Invoke) {
        DispatchQueue.global(qos:.userInitiated).async {
            do {
                let args = try invoke.parseArgs(AccessArgs.self)
                let root = try self.documents().resolvingSymlinksInPath()
                let folder = URL(fileURLWithPath:args.path).resolvingSymlinksInPath()
                guard folder.path == root.path || folder.deletingLastPathComponent().path == root.path else {throw CocoaError(.fileReadNoPermission)}
                let key = UUID().uuidString
                let semaphore = DispatchSemaphore(value:0)
                let accessor: (URL)->Void = { coordinated in
                    guard coordinated.path == folder.path else {invoke.reject("Project moved. Reopen it in Joy.");return}
                    self.mutex.lock();self.access[key]=semaphore;self.mutex.unlock()
                    invoke.resolve(["ticket":key])
                    _ = semaphore.wait(timeout:.now()+120)
                    self.mutex.lock();self.access.removeValue(forKey:key);self.mutex.unlock()
                }
                var error:NSError?
                let coordinator = NSFileCoordinator()
                if args.writing {coordinator.coordinate(writingItemAt:folder,options:.forMerging,error:&error,byAccessor:accessor)}
                else {coordinator.coordinate(readingItemAt:folder,options:.withoutChanges,error:&error,byAccessor:accessor)}
                if let error=error {invoke.reject(error.localizedDescription)}
            } catch {invoke.reject(error.localizedDescription)}
        }
    }
    @objc public func endAccess(_ invoke: Invoke) {
        do {let key=try invoke.parseArgs(Ticket.self).ticket
            mutex.lock();let semaphore=access[key];mutex.unlock()
            semaphore?.signal();invoke.resolve()
        } catch {invoke.reject(error.localizedDescription)}
    }
    private func documents() throws -> URL {
        let fm = FileManager.default
        guard let root = fm.url(forUbiquityContainerIdentifier: "iCloud.app.joy.writer") else {
            throw NSError(domain:"Joy",code:1,userInfo:[NSLocalizedDescriptionKey:"Sign in to iCloud Drive or keep this project on your phone."])
        }
        let documents = root.appendingPathComponent("Documents",isDirectory:true)
        try fm.createDirectory(at:documents,withIntermediateDirectories:true)
        return documents
    }
    @objc public func cloudRoot(_ invoke: Invoke) {
        DispatchQueue.global(qos:.userInitiated).async {
            do {
                let root = try self.documents()
                let folders = try FileManager.default.contentsOfDirectory(at:root,includingPropertiesForKeys:[.isDirectoryKey], options:.skipsHiddenFiles)
                let projects = try folders.filter { folder in
                    guard try folder.resourceValues(forKeys:[.isDirectoryKey]).isDirectory == true else {return false}
                    let files = try FileManager.default.contentsOfDirectory(atPath:folder.path)
                    return files.contains("joy.project.json") || files.contains(".joy.project.json.icloud")
                }
                invoke.resolve(["path":root.path,"projects":projects.map{$0.path}.sorted()])
            } catch {invoke.reject(error.localizedDescription)}
        }
    }
    @objc public func hydrate(_ invoke: Invoke) {
        DispatchQueue.global(qos:.userInitiated).async {
            do {
                let path = try invoke.parseArgs(ProjectArgs.self).path
                let root = try self.documents().resolvingSymlinksInPath()
                let project = URL(fileURLWithPath:path).resolvingSymlinksInPath()
                guard project.deletingLastPathComponent().path == root.path else {throw CocoaError(.fileReadNoPermission)}
                let fm = FileManager.default
                let deadline = Date().addingTimeInterval(120)
                while true {
                    var waiting = false
                    var scanError: Error?
                    guard let files = fm.enumerator(at:project,includingPropertiesForKeys:[.isDirectoryKey,.isUbiquitousItemKey,.ubiquitousItemDownloadingStatusKey],errorHandler:{_,error in scanError=error;return false}) else {throw CocoaError(.fileReadUnknown)}
                    for case let url as URL in files {
                        let values=try url.resourceValues(forKeys:[.isDirectoryKey,.isUbiquitousItemKey,.ubiquitousItemDownloadingStatusKey])
                        if values.isDirectory == true {continue}
                        if url.lastPathComponent.hasPrefix(".") && url.pathExtension == "icloud" {
                            let name=String(url.deletingPathExtension().lastPathComponent.dropFirst())
                            try fm.startDownloadingUbiquitousItem(at:url.deletingLastPathComponent().appendingPathComponent(name));waiting=true
                        } else if values.isUbiquitousItem == true && values.ubiquitousItemDownloadingStatus != .current {
                            try fm.startDownloadingUbiquitousItem(at:url);waiting=true
                        }
                    }
                    if let error=scanError {throw error}
                    if !waiting {break}
                    guard Date()<deadline else {throw URLError(.timedOut)}
                    Thread.sleep(forTimeInterval:0.25)
                }
                var error:NSError?
                NSFileCoordinator().coordinate(readingItemAt:project,options:.withoutChanges,error:&error){_ in }
                if let error=error {throw error}
                invoke.resolve()
            } catch {invoke.reject(error.localizedDescription)}
        }
    }
}
@_cdecl("init_plugin_joy_storage")
public func initPlugin() -> Plugin { StoragePlugin() }
