use crate::error::{ensure_parent_dir, file_name_of, io_error, AppError, AppResult};
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileStat {
    pub path: String,
    pub name: String,
    pub ext: String,
    pub size: u64,
    pub exists: bool,
}

#[tauri::command]
pub fn stat_file(path: String) -> AppResult<FileStat> {
    let p = Path::new(&path);
    let exists = p.exists();
    let size = if exists {
        std::fs::metadata(p).map(|m| m.len()).unwrap_or(0)
    } else {
        0
    };
    let ext = p
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    Ok(FileStat {
        path: path.clone(),
        name: file_name_of(&path),
        ext,
        size,
        exists,
    })
}

/// 写入二进制文件（前端 canvas 生成图片后保存），使用临时文件+重命名避免残缺文件
pub fn write_atomic(path: &str, bytes: &[u8]) -> AppResult<u64> {
    ensure_parent_dir(path)?;
    let target = PathBuf::from(path);
    let temp = target.with_file_name(format!(
        ".{}.tmp",
        target
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "out".into())
    ));
    std::fs::write(&temp, bytes).map_err(|e| io_error(path, e))?;
    std::fs::rename(&temp, &target).map_err(|e| {
        let _ = std::fs::remove_file(&temp);
        io_error(path, e)
    })?;
    Ok(bytes.len() as u64)
}

#[tauri::command]
pub fn write_binary_b64(path: String, data: String) -> AppResult<u64> {
    let bytes = STANDARD
        .decode(data.as_bytes())
        .map_err(|e| AppError::new("INTERNAL", format!("图片数据解码失败：{e}")))?;
    write_atomic(&path, &bytes)
}

/// 读取文件为 base64（docx 解析需要原始字节）
#[tauri::command]
pub fn read_binary_b64(path: String) -> AppResult<String> {
    let bytes = std::fs::read(&path).map_err(|e| io_error(&path, e))?;
    Ok(STANDARD.encode(bytes))
}

#[tauri::command]
pub fn compose_path(dir: String, file_name: String) -> AppResult<String> {
    Ok(Path::new(&dir)
        .join(&file_name)
        .to_string_lossy()
        .to_string())
}

/// 目标已存在时自动追加 (2)(3)…，避免覆盖用户已有文件
#[tauri::command]
pub fn unique_path(dir: String, file_name: String) -> AppResult<String> {
    let base = Path::new(&file_name);
    let stem = base
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "output".into());
    let ext = base
        .extension()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let dir_path = Path::new(&dir);
    for index in 1..=999u32 {
        let name = if index == 1 {
            file_name.clone()
        } else if ext.is_empty() {
            format!("{stem}({index})")
        } else {
            format!("{stem}({index}).{ext}")
        };
        let candidate = dir_path.join(&name);
        if !candidate.exists() {
            return Ok(candidate.to_string_lossy().to_string());
        }
    }
    Err(AppError::new("IO_GENERIC", "同名文件过多，请清理输出目录后重试"))
}

#[tauri::command]
pub fn ensure_dir(path: String) -> AppResult<()> {
    if Path::new(&path).is_dir() {
        return Ok(());
    }
    std::fs::create_dir_all(&path).map_err(|e| io_error(&path, e))
}

#[tauri::command]
pub fn path_exists(path: String) -> AppResult<bool> {
    Ok(Path::new(&path).exists())
}

/// 未设置自定义输出目录时使用的系统默认目录：下载 → 文档 → 用户主目录
#[tauri::command]
pub fn default_output_dir(app: AppHandle) -> AppResult<String> {
    let resolver = app.path();
    if let Ok(dir) = resolver.download_dir() {
        return Ok(dir.to_string_lossy().to_string());
    }
    if let Ok(dir) = resolver.document_dir() {
        return Ok(dir.to_string_lossy().to_string());
    }
    if let Ok(dir) = resolver.home_dir() {
        return Ok(dir.to_string_lossy().to_string());
    }
    Err(AppError::new("OUT_DIR_MISSING", "无法确定系统默认目录，请在设置中手动选择"))
}
