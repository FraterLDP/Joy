fn main() {
    println!("cargo:rerun-if-env-changed=JOY_EDITION");
    let edition = std::env::var("JOY_EDITION").unwrap_or_else(|_| "classic".into());
    let pattern = if edition == "pioneer" {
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
