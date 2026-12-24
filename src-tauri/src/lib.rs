mod backup;
#[cfg(feature = "pioneer")]
mod chat;
#[cfg(feature = "pioneer")]
#[path = "pioneer/chatgpt.rs"]
mod chatgpt;
mod claude_desktop;
mod collections;
mod commands;
mod compile;
mod continuity;
mod copies;
mod dictation;
mod drive;
mod error;
mod frontmatter;
mod history;
mod keychain;
mod library;
mod model;
mod paths;
mod plot;
mod presence;
mod project;
mod record;
mod review;
mod revision;
mod scrivener;
mod slate;
mod store;
mod suggestions;
mod trash;
mod world;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_sql::Builder::default().build());

    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());

    #[cfg(feature = "pioneer")]
    let builder = builder
        .plugin(tauri_plugin_http::init())
        .manage(chatgpt::ChatGpt::default());

    let app = builder
        .manage(commands::Connector::default())
        .manage(drive::DriveAccess::default())
        .setup(|app| {
            let dir = app.path().app_config_dir()?;
            std::fs::create_dir_all(dir)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            #[cfg(feature = "pioneer")]
            chat::list_chats,
            #[cfg(feature = "pioneer")]
            chat::chat_file,
            #[cfg(feature = "pioneer")]
            chatgpt::chatgpt_status,
            #[cfg(feature = "pioneer")]
            chatgpt::chatgpt_sign_in,
            #[cfg(feature = "pioneer")]
            chatgpt::chatgpt_sign_out,
            #[cfg(feature = "pioneer")]
            chatgpt::chatgpt_models,
            #[cfg(feature = "pioneer")]
            chatgpt::chatgpt_complete,
            #[cfg(feature = "pioneer")]
            chatgpt::chatgpt_stop,
            commands::recent_projects,
            drive::drive_status,
            drive::drive_connect,
            drive::drive_disconnect,
            drive::drive_pick,
            drive::drive_read,
            drive::drive_changes,
            drive::drive_turn_on,
            drive::drive_unlock,
            drive::drive_encrypt,
            drive::drive_decrypt,
            drive::drive_passphrase,
            drive::drive_turn_off,
            drive::drive_sync,
            drive::drive_projects,
            drive::drive_open,
            commands::phone_folder,
            commands::create_project,
            commands::open_project,
            commands::update_project,
            commands::scan_index,
            commands::read_scene,
            commands::list_scene_meta,
            commands::write_scene_meta,
            commands::read_chapter_body,
            commands::write_chapter_body,
            commands::write_scene,
            commands::replace_scene_text,
            commands::create_node,
            commands::rename_node,
            commands::move_node,
            commands::delete_node,
            commands::list_trash,
            commands::restore_trash,
            commands::restore_all_trash,
            commands::take_snapshot,
            commands::snapshot_text,
            commands::snapshot_chapter,
            commands::snapshot_project,
            commands::delete_snapshot,
            commands::read_snapshot,
            commands::restore_snapshot,
            commands::read_book,
            commands::backup_project,
            commands::read_auto_backup,
            commands::write_auto_backup,
            commands::run_auto_backup,
            commands::list_backups,
            commands::restore_backup,
            commands::scrivener_files,
            commands::scrivener_file,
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
            commands::load_review,
            commands::write_review,
            commands::load_history,
            commands::write_history,
            commands::load_compile,
            commands::write_compile,
            dictation::start_dictation,
            presence::mark_project_open,
            presence::mark_project_closed,
            commands::load_revision,
            commands::write_revision,
            commands::load_collections,
            commands::write_collections,
            commands::write_asset,
            commands::read_asset,
            commands::keychain_set,
            commands::keychain_get,
            commands::start_mcp,
            commands::claude_desktop_follow,
            commands::claude_desktop_status,
            commands::claude_desktop_install,
            commands::claude_desktop_uninstall,
            commands::read_record,
            commands::add_to_record,
            commands::load_suggestions,
            commands::write_suggestions,
            commands::list_library,
            commands::read_library_doc,
            commands::create_library_doc,
            commands::update_library_doc,
            commands::delete_library_doc,
            commands::list_slate_sessions,
            commands::write_slate_session,
            commands::delete_slate_session,
            commands::load_idea_bank,
            commands::write_idea_bank,
        ])
        .build(tauri::generate_context!())
        .expect("Joy failed to start");

    app.run(|handle, event| {
        if let tauri::RunEvent::Exit = event {
            handle.state::<commands::Connector>().stop();
        }
    });
}
