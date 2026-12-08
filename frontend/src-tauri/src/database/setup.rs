use log::info;
use tauri::{AppHandle, Emitter, Manager};

use super::manager::DatabaseManager;
use crate::database::repositories::{
    daily_summary::DailySummariesRepository, summary::SummaryProcessesRepository,
};
use crate::state::AppState;

/// Initialize database on app startup
/// Handles first launch detection and conditional initialization
pub async fn initialize_database_on_startup(app: &AppHandle) -> Result<(), String> {
    // Check if this is the first launch (no database exists yet)
    let is_first_launch = DatabaseManager::is_first_launch(app)
        .await
        .map_err(|e| format!("Failed to check first launch status: {}", e))?;

    if is_first_launch {
        // Check if a legacy pre-SQLite-rename database exists to offer import.
        // When no legacy database is present (the normal fresh-install path),
        // initialize the fresh database immediately so `AppState` is managed
        // before any frontend command runs on startup.
        let has_legacy_db = match crate::brand_paths::resolve_app_data_dir(app) {
            Ok(dir) => dir.join("meeting_minutes.db").is_file(),
            Err(_) => false,
        };

        if has_legacy_db {
            info!("First launch with legacy database detected - will notify window when ready");
            let app_handle = app.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(tokio::time::Duration::from_millis(500)).await;
                let _ = app_handle.emit("first-launch-detected", ());
                info!("Emitted first-launch-detected after delay");
            });
        } else {
            info!("First launch detected (no legacy DB) - initializing fresh database immediately");
            crate::database::commands::initialize_fresh_database(app.clone()).await?;
        }
    } else {
        // Normal flow - initialize database immediately
        let db_manager = DatabaseManager::new_from_app_handle(app)
            .await
            .map_err(|e| format!("Failed to initialize database manager: {}", e))?;

        let pool = db_manager.pool();
        if let Err(e) = DailySummariesRepository::reconcile_stale_in_progress(pool).await {
            log::warn!(
                "Failed to reconcile stale daily summary processes on startup: {}",
                e
            );
        }
        if let Err(e) = SummaryProcessesRepository::reconcile_stale_in_progress(pool).await {
            log::warn!(
                "Failed to reconcile stale summary processes on startup: {}",
                e
            );
        }

        app.manage(AppState { db_manager });
        info!("Database initialized successfully");
    }

    Ok(())
}
