# 桌面工具箱 v1

一个完全离线运行的 Windows 桌面工具箱：PDF 合并 / 拆分 / 文本提取、docx 转 PDF、图片取色 / 压缩 / 格式转换、渐变配色生成。
所有处理均在本机完成，运行时不发起任何网络请求，也不加载远程资源。

- 桌面框架：Tauri 2.x（Rust + 系统 WebView2）
- 界面：Vue 3 + Vite + TypeScript
- 存储：本地 JSON 文件（无 SQLite、无后端服务）

## 功能一览

| 模块 | 功能 | 关键能力 |
| --- | --- | --- |
| 文档 | PDF 合并 | 多选、列表排序/删除、显示页数与体积、输出新文件、加密与损坏文件拦截 |
| 文档 | PDF 拆分 | 页码范围 `1-3,5,8-10` 与「每页一个文件」两种模式，逐字符定位错误 |
| 文档 | PDF 提取文字 | 导出 UTF-8 的 `.txt`；无文字层时提示并可确认生成提示文件 |
| 文档 | docx 转 PDF | 保留段落/标题/列表/基础表格，长文档按页切分 |
| 图片 | 图片取色器 | 画布取色（原图坐标映射）、放大镜、HEX/RGB 复制、最近取色 |
| 图片 | 图片压缩 | 质量 1–100（默认 80）、实时体积预估与压缩率 |
| 图片 | 格式转换 | jpg / png / webp 互转，PNG→JPG 透明区填充色可调 |
| 图片 | 渐变配色 | 2–5 个色标、角度可调、复制 CSS、方案本地保存/载入/删除 |
| 通用 | 转换记录 | 最近 10 条记录（类型/源/输出/时间/状态/说明），可清空 |
| 通用 | 设置 | 默认输出目录（自定义/恢复默认/持久化）、数据目录查看 |

## 界面预览

| PDF 合并 | PDF 拆分 |
| --- | --- |
| ![PDF 合并](screenshots/01-pdf-merge.png) | ![PDF 拆分](screenshots/02-pdf-split.png) |

| 图片取色器 | 图片压缩 |
| --- | --- |
| ![图片取色器](screenshots/03-color-picker.png) | ![图片压缩](screenshots/04-image-compress.png) |

| 格式转换 | 渐变配色 |
| --- | --- |
| ![格式转换](screenshots/05-image-convert.png) | ![渐变配色](screenshots/06-gradient.png) |

| docx 转 PDF | 转换记录 |
| --- | --- |
| ![docx 转 PDF](screenshots/07-docx-to-pdf.png) | ![转换记录](screenshots/08-records.png) |

| 设置 | 长文档分页 |
| --- | --- |
| ![设置](screenshots/09-settings.png) | ![长文档分页](screenshots/10-long-docx.png) |

> 截图由 `scripts/e2e-demo.mjs` 在浏览器预览模式（演示数据）下自动生成，界面与桌面端一致。

## 技术栈与依赖

### 运行时

| 组件 | 版本 | 许可证 |
| --- | --- | --- |
| Tauri | 2.13.0 | MIT OR Apache-2.0 |
| tauri-plugin-dialog | 2.9.0 | MIT OR Apache-2.0 |
| tauri-plugin-opener | 2.7.3 | MIT OR Apache-2.0 |
| lopdf（PDF 解析/合并/拆分） | 0.48.0 | MIT |
| pdf-extract（文本提取） | 0.12.1 | MIT |
| serde / serde_json | 1.0.230 / 1.0.157 | MIT OR Apache-2.0 |
| base64 | 0.22.1 | MIT OR Apache-2.0 |

### 前端

| 组件 | 版本 | 许可证 |
| --- | --- | --- |
| Vue | 3.5.47 | MIT |
| @tauri-apps/api | 2.13.0 | Apache-2.0 OR MIT |
| @tauri-apps/plugin-dialog | 2.9.0 | MIT OR Apache-2.0 |
| @tauri-apps/plugin-opener | 2.7.3 | MIT OR Apache-2.0 |
| docx-preview（docx 渲染） | 0.4.1 | Apache-2.0 |
| html2canvas | 1.4.1 | MIT |
| jsPDF | 4.2.1 | MIT |
| Vite | 6.4.6 | MIT |
| @vitejs/plugin-vue | 5.2.4 | MIT |
| TypeScript | 5.9.3 | Apache-2.0 |
| vue-tsc | 2.2.12 | MIT |

> 文档处理选择说明：PDF 合并/拆分/文本提取在 Rust 侧用 lopdf + pdf-extract 完成，避免把大文件读入前端；
> docx 转 PDF 采用 docx-preview 渲染 + html2canvas 光栅化 + jsPDF 组页，优点是中文与表格还原稳定、完全离线，
> 代价是输出为图像型 PDF（文字不可选中），详见「已知限制」。

## 开发环境要求

| 项目 | 要求 | 本次验证环境 |
| --- | --- | --- |
| 操作系统 | Windows 10/11 x64 | Windows（x64） |
| Node.js | ≥ 20 | 22.23.2 |
| Rust | ≥ 1.77（MSVC 工具链） | 1.100.1 |
| C++ 生成工具 | Visual Studio Build Tools（含 MSVC + Windows SDK） | MSVC 14.52 / SDK 10.0.26100 |
| WebView2 Runtime | 系统自带或单独安装 | 158.0.4370.61 |

首次安装依赖需要网络（npm 源与 crates.io）；**应用运行与打包产物均不需要联网**。

## 启动开发环境

```bash
npm install
npm run app:dev        # 启动 Vite + Tauri 窗口（热更新）
```

仅预览界面（浏览器，无文件系统能力）：

```bash
npm run dev            # http://127.0.0.1:1420
```

## 打包

### 1. 便携版（最快）

```bash
npm run build:portable
```

产物：`src-tauri/target/release/desktop-toolbox.exe`（单文件，双击即可运行）。

### 2. Windows 安装包（离线方案，推荐）

```bash
npm run build:installer
```

该命令先构建发布版，再用 `installer/` 下的安装程序把 exe 内嵌进去，产物：

| 产物 | 路径 | 说明 |
| --- | --- | --- |
| 安装程序 | `dist-installer/桌面工具箱_安装程序_v1.0.0.exe` | 双击安装，无需管理员权限 |
| 便携 exe | `dist-installer/DesktopToolbox.exe` | 与安装包同版本 |

安装行为：释放到 `%LOCALAPPDATA%\Programs\DesktopToolbox`，创建开始菜单与桌面快捷方式，
写入 HKCU 卸载项（系统「应用」列表可见），支持 `--silent`、`--no-launch` 参数。
卸载：系统设置 → 应用 → 桌面工具箱，或运行安装目录下的 `uninstall.ps1`（本地设置与记录会保留）。

### 3. 官方 NSIS 安装包（需要访问 GitHub）

```bash
npm run build:win      # → src-tauri/target/release/bundle/nsis/*.exe
```

Tauri 官方打包器会从 GitHub 下载 NSIS 与 `nsis_tauri_utils` 插件。
若网络无法访问 GitHub（例如企业代理拦截），该步骤会失败，请改用上面的「离线方案」。
本机验证时 GitHub 不可达，故 CI/发布流程默认使用离线方案。

### 常见打包问题

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| `link.exe not found` / `cargo build` 失败 | 未安装 MSVC 生成工具，或未在 “x64 Native Tools” 环境 | 安装 VS Build Tools 的「使用 C++ 的桌面开发」 |
| NSIS 下载失败 / 连接 github.com 超时 | 网络无法访问 GitHub | 使用 `npm run build:installer` |
| 构建后界面空白 | `dist/` 未生成 | 先执行 `npm run build`（`tauri build` 会自动执行） |
| 安装包被 SmartScreen 拦截 | 未做代码签名 | 选择「更多信息 → 仍要运行」；正式发布建议签名 |

## 目录结构

```
.
├─ src/                    前端（Vue 3 + TS）
│  ├─ App.vue              侧边栏导航与页面容器
│  ├─ views/               各功能页面（文档 4 个 + 图片 4 个 + 记录 + 设置）
│  ├─ components/          通用组件（图标、状态提示、Toast）
│  ├─ lib/                 桥接层（Tauri 命令）、错误目录、范围解析、持久化
│  └─ styles/global.css    设计变量与组件样式
├─ src-tauri/              Rust 侧
│  ├─ src/pdf.rs           PDF 合并/拆分/文本提取（含单元级校验与回读验证）
│  ├─ src/fsio.rs          文件统计、原子写入、路径处理、默认目录
│  ├─ src/store.rs         settings/history/gradients 的 JSON 读写
│  ├─ src/error.rs         统一错误码（code / message / detail）
│  └─ tests/pdf_pipeline.rs 18 项集成测试
├─ installer/              离线安装程序（自包含 exe + 快捷方式 + 卸载项）
├─ scripts/                构建与自动化脚本
├─ tools/make-testdata.py  测试素材生成（中文 PDF、加密/损坏 PDF、docx、图片）
├─ testdata/               测试素材（不含产物）
├─ screenshots/            界面截图
└─ docs/USAGE.md           使用文档
```

## 自动化验证

```bash
npm run test:rust                      # 18 项 Rust 集成测试（PDF 处理与错误码）
npm run test:e2e                       # 浏览器端到端 + 截图（需先 npm run dev -- --port 4173）
node scripts/e2e-desktop.mjs           # 桌面端可执行文件验证（需先 npm run build:portable）
```

本机验证结果详见 [docs/USAGE.md](docs/USAGE.md#验证记录) 与下节。

### 已验证（自动化）

- Rust 集成测试 18 项全部通过：合并页数 6+3+2=11、合并后可再提取中文文本、加密/损坏/伪 PDF 拦截、
  覆盖源文件拦截、输出目录缺失、拆分页数与标签、`5-2` 倒置提示修正、`1-99` 越界、`1-3,a` 字符定位、
  中文文本提取、无文字层提示且不生成空文件。
- 浏览器端到端 10 步：合并列表、拆分校验、取色、压缩（85.4 KB → 32.4 KB）、PNG→WebP、
  docx→PDF（1 页）、长文档→PDF（2 页且不在行内截断）、渐变保存、记录页、设置页；产物用 pypdf / Pillow 复核格式与尺寸。
- 生产版 exe 启动验证：窗口正常创建、WebView2 进程正常（4 个），无白屏。

### 需要人工确认的部分

- 原生文件对话框的实际交互（自动化中通过替换保存/打开回调实现，未真实点击系统对话框）。
- 打印质量与 Word 原生排版的像素级差异。

## 已知限制

1. **docx 转 PDF 是页面渲染方案**：输出为图像型 PDF，文字不可选中/检索；体积大于原 docx。
2. 复杂排版（分栏、文本框、艺术字、公式、宏、OLE 对象、批注修订）不做保证；仅保证段落、标题、列表、基础表格、页眉页脚与内嵌图片。
3. 分页规则：按 A4 比例切片，切点优先落在空白像素行，**可能把长段落分到两页**，但不会把单行文字切成两半。
4. `.doc` 不支持，会提示另存为 `.docx`。
5. **无 OCR**：扫描件/图片型 PDF 提取不到文字，只给出提示。
6. 加密 PDF（含权限密码）不支持，需先用阅读器去除密码。
7. PNG「压缩」是无损重编码（去除元数据、统一编码参数），像素不变但不保证体积下降。
8. 取色器对超过 4000 万像素的图片按比例降采样取样，颜色为近似值（坐标仍按原图换算）。
9. 转换记录仅保留最近 10 条；记录读写失败不影响主流程，仅提示。
10. 安装包未签名，首次运行可能触发 SmartScreen 提示。
11. 图片预览依赖 Tauri 资产协议（scope 为 `**`，仅本机文件，应用不加载任何远程资源）。

## 隐私与安全

- 运行时不发起网络请求：CSP 仅允许 `self`、`ipc:`、`asset:`，无远程 CDN、无字体外链。
- 除用户主动选择的文件外不访问磁盘；写入仅发生在用户确认的保存路径与应用数据目录。
- 数据全部为明文 JSON，位于 `%APPDATA%\com.desktoptoolbox.app\store`，可直接备份或删除。

## 许可

本项目代码用于交付演示。第三方依赖遵循各自许可证（见上表）。
