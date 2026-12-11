use crate::error::{io_error, AppError, AppResult};
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

const ALLOWED: [&str; 3] = ["settings.json", "history.json", "gradients.json"];

fn store_dir(app: &AppHandle) -> AppResult<PathBuf> {
    let base = app
        .path()
        .app_config_dir()
        .map_err(|e| AppError::new("STORE_WRITE_FAIL", format!("无法定位应用数据目录：{e}")))?;
    let dir = base.join("store");
    if !dir.exists() {
        std::fs::create_dir_all(&dir)
            .map_err(|e| AppError::new("STORE_WRITE_FAIL", format!("创建数据目录失败：{e}")))?;
    }
    Ok(dir)
}

fn validate(name: &str) -> AppResult<()> {
    if ALLOWED.contains(&name) {
        Ok(())
    } else {
        Err(AppError::new("INTERNAL", format!("非法的存储文件名：{name}")))
    }
}

#[tauri::command]
pub fn store_dir_path(app: AppHandle) -> AppResult<String> {
    Ok(store_dir(&app)?.to_string_lossy().to_string())
}

#[tauri::command]
pub fn store_read(app: AppHandle, name: String) -> AppResult<String> {
    validate(&name)?;
    let path = store_dir(&app)?.join(&name);
    if !path.exists() {
        return Ok(String::new());
    }
    std::fs::read_to_string(&path).map_err(|e| {
        AppError::new(
            "STORE_READ_FAIL",
            format!("读取 {} 失败：{e}", path.display()),
        )
    })
}

#[tauri::command]
pub fn store_write(app: AppHandle, name: String, content: String) -> AppResult<()> {
    validate(&name)?;
    let dir = store_dir(&app)?;
    let path = dir.join(&name);
    let temp = dir.join(format!(".{name}.tmp"));
    std::fs::write(&temp, content.as_bytes())
        .map_err(|e| io_error(&path.to_string_lossy(), e))?;
    std::fs::rename(&temp, &path).map_err(|e| {
        let _ = std::fs::remove_file(&temp);
        io_error(&path.to_string_lossy(), e)
    })
}
