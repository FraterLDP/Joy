fn main() {
    println!("cargo:rerun-if-env-changed=JOY_EDITION");
    let edition = std::env::var("JOY_EDITION").unwrap_or_else(|_| "classic".into());
    let os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    let pattern = if matches!(os.as_str(), "ios" | "android") {
        assert!(edition == "classic", "Mobile requires Classic");
        if os == "ios" {
            "./capabilities/mobile/*.json"
        } else {
            "./capabilities/mobile/default.json"
        }
    } else if edition == "pioneer" {
        "./capabilities/pioneer/*.json"
    } else {
        "./capabilities/classic/*.json"
    };
    if let Err(error) =
        tauri_build::try_build(tauri_build::Attributes::new().capabilities_path_pattern(pattern))
    {
        panic!("failed to run tauri build script: {error}");
    }
}
