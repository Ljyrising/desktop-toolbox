use serde::Serialize;
use std::io;

/// 统一错误结构：前端据 code 映射「发生了什么 / 可能原因 / 建议操作」
#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AppError {
    pub code: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

impl AppError {
    pub fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
            detail: None,
        }
    }

    pub fn detail(mut self, detail: impl Into<String>) -> Self {
        self.detail = Some(detail.into());
        self
    }
}

pub type AppResult<T> = Result<T, AppError>;

/// 把 std::io::Error 映射为可读错误码，并附带目标路径
pub fn io_error(path: &str, err: io::Error) -> AppError {
    let raw = err.raw_os_error();
    let code = match err.kind() {
        io::ErrorKind::NotFound => "IO_NOT_FOUND",
        io::ErrorKind::PermissionDenied => "IO_PERMISSION",
        io::ErrorKind::AlreadyExists => "IO_LOCKED",
        _ => match raw {
            // ERROR_DISK_FULL / ERROR_HANDLE_DISK_FULL
            Some(112) | Some(39) => "IO_DISK_FULL",
            // ERROR_SHARING_VIOLATION / ERROR_LOCK_VIOLATION
            Some(32) | Some(33) => "IO_LOCKED",
            // ERROR_ACCESS_DENIED
            Some(5) => "IO_PERMISSION",
            // ERROR_PATH_NOT_FOUND
            Some(3) => "IO_NOT_FOUND",
            _ => "IO_GENERIC",
        },
    };
    AppError::new(code, format!("{}（{}）", err, path)).detail(format!("目标路径：{path}"))
}

/// 输出目录不存在时给出独立错误码，便于前端提示重新选择目录
pub fn ensure_parent_dir(path: &str) -> AppResult<()> {
    let parent = std::path::Path::new(path)
        .parent()
        .map(|p| p.to_path_buf())
        .unwrap_or_default();
    if parent.as_os_str().is_empty() {
        return Ok(());
    }
    if !parent.exists() {
        return Err(AppError::new(
            "OUT_DIR_MISSING",
            format!("输出目录不存在：{}", parent.display()),
        ));
    }
    Ok(())
}

pub fn file_name_of(path: &str) -> String {
    std::path::Path::new(path)
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string())
}

/// 忽略大小写与分隔符差异的路径比较
pub fn same_path(a: &str, b: &str) -> bool {
    let norm = |p: &str| {
        p.replace('/', "\\")
            .trim_end_matches('\\')
            .to_lowercase()
    };
    norm(a) == norm(b)
}
