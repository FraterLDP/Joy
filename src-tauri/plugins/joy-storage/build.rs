fn main() {
    tauri_plugin::Builder::new(&["cloud_root", "hydrate", "begin_access", "end_access"])
        .ios_path("ios")
        .build();
}
