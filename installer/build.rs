use std::path::PathBuf;

fn main() {
    println!("cargo:rerun-if-changed=build.rs");

    let manifest = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").expect("缺少 MANIFEST_DIR"));
    let release_dir = manifest
        .join("..")
        .join("src-tauri")
        .join("target")
        .join("release");

    let mut source: Option<PathBuf> = None;
    for name in ["desktop-toolbox.exe", "DesktopToolbox.exe"] {
        let candidate = release_dir.join(name);
        if candidate.exists() {
            source = Some(candidate);
            break;
        }
    }

    let source = source.unwrap_or_else(|| {
        panic!(
            "未找到应用可执行文件，请先运行：npm run build:portable\n查找目录：{}",
            release_dir.display()
        )
    });

    let out_dir = PathBuf::from(std::env::var("OUT_DIR").expect("缺少 OUT_DIR"));
    std::fs::copy(&source, out_dir.join("app.bin")).expect("复制应用可执行文件失败");

    println!("cargo:rerun-if-changed={}", source.display());
    println!("cargo:rustc-env=APP_SOURCE={}", source.display());
}
