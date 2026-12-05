use tauri::{
    Runtime,
    plugin::{Builder, TauriPlugin},
};
tauri::ios_plugin_binding!(init_plugin_joy_storage);
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("joy-storage")
        .setup(|_, api| {
            api.register_ios_plugin(init_plugin_joy_storage)?;
            Ok(())
        })
        .build()
}
