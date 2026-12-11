pub mod error;
pub mod fsio;
pub mod pdf;
pub mod store;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            fsio::stat_file,
            fsio::write_binary_b64,
            fsio::read_binary_b64,
            fsio::compose_path,
            fsio::unique_path,
            fsio::ensure_dir,
            fsio::path_exists,
            fsio::default_output_dir,
            store::store_dir_path,
            store::store_read,
            store::store_write,
            pdf::pdf_inspect,
            pdf::pdf_merge,
            pdf::pdf_split,
            pdf::pdf_extract_text,
        ])
        .run(tauri::generate_context!())
        .expect("桌面工具箱启动失败");
}
