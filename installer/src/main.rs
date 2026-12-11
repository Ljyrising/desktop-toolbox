//! 桌面工具箱 v1 离线安装程序。
//!
//! 设计目标：在无法访问 GitHub（Tauri 官方 NSIS 资源）的环境下仍能产出
//! 可直接分发的 Windows 安装包：
//! 1. 释放内嵌的应用可执行文件到 `%LOCALAPPDATA%\Programs\DesktopToolbox`
//! 2. 创建开始菜单与桌面快捷方式
//! 3. 写入 HKCU 卸载项（系统"应用"列表可见，可一键卸载）
//! 4. 安装完成后启动应用

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

const APP_BYTES: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/app.bin"));
const APP_NAME: &str = "桌面工具箱";
const APP_EXE: &str = "DesktopToolbox.exe";
const VERSION: &str = "1.0.0";
const PUBLISHER: &str = "Desktop Toolbox";

fn main() {
    if let Err(error) = run() {
        eprintln!("\n安装失败：{}", error);
        eprintln!("请将上述信息反馈给开发者。按回车退出…");
        let _ = std::io::stdin().read_line(&mut String::new());
        std::process::exit(1);
    }
}

fn run() -> Result<(), String> {
    let silent = std::env::args().any(|arg| arg == "--silent");
    let no_launch = silent || std::env::args().any(|arg| arg == "--no-launch");

    println!("==============================================");
    println!(" {} v{} · 安装程序", APP_NAME, VERSION);
    println!(" 安装到当前用户目录，无需管理员权限");
    println!("==============================================\n");

    let local_app_data =
        std::env::var("LOCALAPPDATA").map_err(|_| "无法获取 LOCALAPPDATA 环境变量".to_string())?;
    let install_dir = PathBuf::from(local_app_data)
        .join("Programs")
        .join("DesktopToolbox");

    println!("[1/4] 创建安装目录 {}", install_dir.display());
    fs::create_dir_all(&install_dir).map_err(|e| format!("创建目录失败：{}", e))?;

    let exe_path = install_dir.join(APP_EXE);
    println!(
        "[2/4] 释放应用文件（{:.1} MB）",
        APP_BYTES.len() as f64 / 1024.0 / 1024.0
    );
    fs::write(&exe_path, APP_BYTES).map_err(|e| format!("写入应用文件失败：{}", e))?;
    write_support_files(&install_dir)?;

    println!("[3/4] 创建快捷方式与卸载入口");
    create_shortcuts(&exe_path, &install_dir)?;
    if let Err(reason) = write_uninstall_entry(&exe_path, &install_dir) {
        println!("      提示：卸载项写入失败（{}），不影响程序使用", reason);
    }

    if no_launch {
        println!("[4/4] 安装完成（未启动应用）");
    } else {
        println!("[4/4] 安装完成，正在启动应用");
        let _ = Command::new(&exe_path).current_dir(&install_dir).spawn();
    }

    println!("\n安装位置：{}", install_dir.display());
    println!("卸载方式：系统设置 → 应用 → {}，或运行安装目录下的 uninstall.ps1", APP_NAME);
    if !silent {
        println!("\n按回车退出…");
        let _ = std::io::stdin().read_line(&mut String::new());
    }
    Ok(())
}

fn write_support_files(dir: &Path) -> Result<(), String> {
    let readme = format!(
        "{} v{}\r\n\
         ==================\r\n\r\n\
         启动：双击 {}\r\n\
         数据目录：%APPDATA%\\com.desktoptoolbox.app\\store\r\n\
         卸载：运行本目录下的 uninstall.ps1，或在系统设置中卸载。\r\n\r\n\
         说明：应用不发起任何网络请求，所有文档与图片均在本机处理。\r\n",
        APP_NAME, VERSION, APP_EXE
    );
    fs::write(dir.join("README.txt"), readme).map_err(|e| format!("写入说明文件失败：{}", e))?;

    let uninstall = format!(
        "$ErrorActionPreference = 'SilentlyContinue'\r\n\
         $dir = Split-Path -Parent $MyInvocation.MyCommand.Path\r\n\
         Write-Host '正在卸载 {}…'\r\n\
         Remove-Item -LiteralPath (Join-Path $env:APPDATA 'Microsoft\\Windows\\Start Menu\\Programs\\{}.lnk')\r\n\
         Remove-Item -LiteralPath (Join-Path ([Environment]::GetFolderPath('Desktop')) '{}.lnk')\r\n\
         Remove-Item -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\DesktopToolbox' -Recurse -Force\r\n\
         Start-Sleep -Milliseconds 600\r\n\
         Remove-Item -LiteralPath $dir -Recurse -Force\r\n\
         Write-Host '卸载完成。本地设置与记录保留在 %APPDATA%\\com.desktoptoolbox.app' -ForegroundColor Green\r\n",
        APP_NAME, APP_NAME, APP_NAME
    );
    // PowerShell 5.1 需要 BOM 才能正确识别中文
    let mut content = String::from("\u{FEFF}");
    content.push_str(&uninstall);
    fs::write(dir.join("uninstall.ps1"), content).map_err(|e| format!("写入卸载脚本失败：{}", e))?;
    Ok(())
}

fn create_shortcuts(exe: &Path, workdir: &Path) -> Result<(), String> {
    let script = format!(
        "$ws = New-Object -ComObject WScript.Shell\r\n\
         $targets = @(\r\n\
           (Join-Path $env:APPDATA 'Microsoft\\Windows\\Start Menu\\Programs\\{name}.lnk'),\r\n\
           (Join-Path ([Environment]::GetFolderPath('Desktop')) '{name}.lnk')\r\n\
         )\r\n\
         foreach ($path in $targets) {{\r\n\
           $sc = $ws.CreateShortcut($path)\r\n\
           $sc.TargetPath = '{exe}'\r\n\
           $sc.WorkingDirectory = '{dir}'\r\n\
           $sc.Description = '{name} · 离线文档与图片工具箱'\r\n\
           $sc.Save()\r\n\
         }}\r\n",
        name = APP_NAME,
        exe = exe.display(),
        dir = workdir.display(),
    );
    run_powershell(&script)
}

fn write_uninstall_entry(exe: &Path, workdir: &Path) -> Result<(), String> {
    // 统一走 PowerShell 写注册表：不依赖 reg.exe（部分环境会拦截该程序）
    let key = r"HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\DesktopToolbox";
    let uninstall_string = format!(
        "powershell.exe -NoProfile -ExecutionPolicy Bypass -File \"{}\"",
        workdir.join("uninstall.ps1").display()
    );
    let script = format!(
        "$key = '{key}'\r\n\
         New-Item -Path $key -Force | Out-Null\r\n\
         Set-ItemProperty -Path $key -Name DisplayName -Value '{display}'\r\n\
         Set-ItemProperty -Path $key -Name DisplayVersion -Value '{version}'\r\n\
         Set-ItemProperty -Path $key -Name Publisher -Value '{publisher}'\r\n\
         Set-ItemProperty -Path $key -Name InstallLocation -Value '{location}'\r\n\
         Set-ItemProperty -Path $key -Name DisplayIcon -Value '{icon}'\r\n\
         Set-ItemProperty -Path $key -Name UninstallString -Value '{uninstall}'\r\n\
         Set-ItemProperty -Path $key -Name QuietUninstallString -Value '{uninstall}'\r\n\
         Set-ItemProperty -Path $key -Name NoModify -Value 1 -Type DWord\r\n\
         Set-ItemProperty -Path $key -Name NoRepair -Value 1 -Type DWord\r\n",
        key = key,
        display = format!("{} v{}", APP_NAME, VERSION),
        version = VERSION,
        publisher = PUBLISHER,
        location = workdir.display(),
        icon = format!("{},0", exe.display()),
        uninstall = uninstall_string,
    );
    run_powershell(&script)
}

fn run_powershell(script: &str) -> Result<(), String> {
    let temp = std::env::temp_dir().join(format!("toolbox-install-{}.ps1", std::process::id()));
    let mut content = String::from("\u{FEFF}");
    content.push_str(script);
    fs::write(&temp, content).map_err(|e| format!("写入临时脚本失败：{}", e))?;

    let output = Command::new("powershell")
        .args([
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
            &temp.display().to_string(),
        ])
        .output()
        .map_err(|e| format!("调用 PowerShell 失败：{}", e))?;
    let _ = fs::remove_file(&temp);

    if !output.status.success() {
        return Err(format!(
            "PowerShell 执行失败：{}",
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    Ok(())
}
