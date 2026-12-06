mod backup;
mod claude_desktop;
mod keychain;
mod commands;
mod continuity;
mod error;
mod frontmatter;
mod model;
mod paths;
mod plot;
mod project;
mod suggestions;
mod world;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_sql::Builder::default().build());

    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());

    #[cfg(feature = "pioneer")]
    let builder = builder.plugin(tauri_plugin_http::init());

    let app = builder
        .manage(commands::Connector::default())
        .setup(|app| {
            let dir = app.path().app_config_dir()?;
            std::fs::create_dir_all(dir)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::recent_projects,
            commands::create_project,
            commands::open_project,
            commands::update_project,
            commands::scan_index,
            commands::read_scene,
            commands::write_scene,
            commands::replace_scene_text,
            commands::create_node,
            commands::rename_node,
            commands::move_node,
            commands::delete_node,
            commands::take_snapshot,
            commands::snapshot_chapter,
            commands::snapshot_project,
            commands::delete_snapshot,
            commands::read_snapshot,
            commands::restore_snapshot,
            commands::read_book,
            commands::backup_project,
            commands::write_export_file,
            commands::load_world,
            commands::write_entry,
            commands::delete_entry,
            commands::write_templates,
            commands::write_map,
            commands::delete_map,
            commands::write_map_image,
            commands::read_map_image,
            commands::write_calendar,
            commands::delete_calendar,
            commands::write_timeline,
            commands::delete_timeline,
            commands::write_graph,
            commands::delete_graph,
            commands::list_prose,
            commands::load_board,
            commands::write_board,
            commands::load_plot_templates,
            commands::write_plot_templates,
            commands::load_continuity,
            commands::write_continuity,
            commands::write_asset,
            commands::keychain_set,
            commands::keychain_get,
            commands::start_mcp,
            commands::claude_desktop_follow,
            commands::claude_desktop_status,
            commands::claude_desktop_install,
            commands::claude_desktop_uninstall,
            commands::load_suggestions,
            commands::write_suggestions,
        ])
        .build(tauri::generate_context!())
        .expect("Joy failed to start");

    app.run(|handle, event| {
        if let tauri::RunEvent::Exit = event {
            handle.state::<commands::Connector>().stop();
        }
    });
}
