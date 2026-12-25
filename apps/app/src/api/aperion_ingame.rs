use crate::api::Result;
use theseus::aperion_ingame::{self, IngameInfo};

pub fn init<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("aperion-ingame")
        .invoke_handler(tauri::generate_handler![
            aperion_ingame_info,
            aperion_ingame_prefetch,
            aperion_cosmetics_me,
            aperion_cosmetics_equip,
            aperion_cosmetics_redeem,
            aperion_cosmetics_reset,
            aperion_cosmetics_texture,
        ])
        .build()
}

/// Which ingame build exists for a Minecraft version (local and on GitHub).
#[tauri::command]
pub async fn aperion_ingame_info(game_version: String) -> Result<IngameInfo> {
    Ok(aperion_ingame::info(&game_version).await?)
}

/// Starts fetching the jar right after the user turned the client on.
#[tauri::command]
pub async fn aperion_ingame_prefetch(
    game_version: String,
) -> Result<IngameInfo> {
    Ok(aperion_ingame::prefetch(&game_version).await?)
}

#[tauri::command]
pub async fn aperion_cosmetics_me(instance: Option<String>) -> Result<serde_json::Value> {
    Ok(theseus::aperion_cosmetics::me(instance).await?)
}

#[tauri::command]
pub async fn aperion_cosmetics_equip(instance: Option<String>, slot: String, cosmetic_id: Option<String>) -> Result<()> {
    Ok(theseus::aperion_cosmetics::equip(instance, slot, cosmetic_id).await?)
}

#[tauri::command]
pub async fn aperion_cosmetics_reset(instance: String) -> Result<()> {
    Ok(theseus::aperion_cosmetics::reset(instance).await?)
}

#[tauri::command]
pub async fn aperion_cosmetics_texture(url: String) -> Result<String> {
    Ok(theseus::aperion_cosmetics::texture(url).await?)
}

#[tauri::command]
pub async fn aperion_cosmetics_redeem(code: String) -> Result<serde_json::Value> {
    Ok(theseus::aperion_cosmetics::redeem(code).await?)
}
