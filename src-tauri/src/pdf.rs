use crate::error::{ensure_parent_dir, file_name_of, io_error, same_path, AppError, AppResult};
use crate::fsio::{unique_path, write_atomic};
use lopdf::{dictionary, Document, Object, ObjectId};
use serde::Serialize;
use std::collections::BTreeSet;
use std::path::Path;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PdfInfo {
    pub path: String,
    pub name: String,
    pub pages: usize,
    pub size: u64,
    pub encrypted: bool,
    pub version: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MergeResult {
    pub out: String,
    pub pages: usize,
    pub size: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SplitFile {
    pub out: String,
    pub pages: usize,
    pub label: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SplitResult {
    pub files: Vec<SplitFile>,
    pub total_pages: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractResult {
    pub out: String,
    pub chars: usize,
    pub pages: usize,
    pub empty: bool,
}

fn load_pdf(path: &str) -> AppResult<Document> {
    let meta = std::fs::metadata(path).map_err(|e| io_error(path, e))?;
    if meta.is_dir() {
        return Err(AppError::new("FILE_UNSUPPORTED", "选择的是文件夹，请选择具体的 PDF 文件"));
    }
    if meta.len() == 0 {
        return Err(AppError::new("PDF_INVALID", format!("{} 内容为空（0 字节）", file_name_of(path))));
    }
    Document::load(path).map_err(|e| {
        AppError::new(
            "PDF_INVALID",
            format!("{} 无法解析为 PDF：{e}", file_name_of(path)),
        )
        .detail(path.to_string())
    })
}

fn is_encrypted(doc: &Document) -> bool {
    doc.trailer.get(b"Encrypt").is_ok()
}

fn ensure_plain(doc: &Document, path: &str) -> AppResult<()> {
    if is_encrypted(doc) {
        return Err(AppError::new(
            "PDF_ENCRYPTED",
            format!("{} 已加密，v1 无法处理", file_name_of(path)),
        )
        .detail(path.to_string()));
    }
    Ok(())
}

#[tauri::command]
pub fn pdf_inspect(path: String) -> AppResult<PdfInfo> {
    let size = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    let doc = load_pdf(&path)?;
    let pages = doc.get_pages().len();
    if pages == 0 && !is_encrypted(&doc) {
        return Err(AppError::new(
            "PDF_INVALID",
            format!("{} 中没有可读取的页面", file_name_of(&path)),
        ));
    }
    Ok(PdfInfo {
        path: path.clone(),
        name: file_name_of(&path),
        pages,
        size,
        encrypted: is_encrypted(&doc),
        version: doc.version.clone(),
    })
}

fn remap_refs(obj: &mut Object, offset: u32) {
    match obj {
        Object::Reference(id) => {
            id.0 = id.0.saturating_add(offset);
        }
        Object::Array(items) => items.iter_mut().for_each(|item| remap_refs(item, offset)),
        Object::Dictionary(dict) => dict
            .iter_mut()
            .for_each(|(_, value)| remap_refs(value, offset)),
        Object::Stream(stream) => stream
            .dict
            .iter_mut()
            .for_each(|(_, value)| remap_refs(value, offset)),
        _ => {}
    }
}

/// 沿 Parent 链查找可继承的 Resources / MediaBox，保证合并后的页面自包含
fn inherited_attr(doc: &Document, page: ObjectId, key: &[u8]) -> Option<Object> {
    let mut current = page;
    for _ in 0..32 {
        let dict = match doc.get_object(current) {
            Ok(Object::Dictionary(dict)) => dict,
            _ => return None,
        };
        if let Ok(value) = dict.get(key) {
            return Some(value.clone());
        }
        match dict.get(b"Parent") {
            Ok(Object::Reference(parent)) => current = *parent,
            _ => return None,
        }
    }
    None
}

#[tauri::command]
pub fn pdf_merge(paths: Vec<String>, out: String) -> AppResult<MergeResult> {
    if paths.len() < 2 {
        return Err(AppError::new("VALIDATION", "请至少选择 2 个 PDF 文件再合并"));
    }
    for source in &paths {
        if same_path(source, &out) {
            return Err(AppError::new(
                "OUT_SAME_AS_SOURCE",
                format!("输出文件不能与源文件同名：{}", file_name_of(source)),
            ));
        }
    }
    ensure_parent_dir(&out)?;

    let mut merged = Document::with_version("1.7");
    merged.max_id = 1;
    let mut page_refs: Vec<Object> = Vec::new();

    for (index, path) in paths.iter().enumerate() {
        let doc = load_pdf(path)?;
        ensure_plain(&doc, path)?;
        let pages = doc.get_pages();
        if pages.is_empty() {
            return Err(AppError::new(
                "PDF_INVALID",
                format!("第 {} 个文件（{}）没有可读取的页面", index + 1, file_name_of(path)),
            )
            .detail(path.to_string()));
        }

        let offset = merged.max_id;
        let mut local_max = 0u32;
        for (id, obj) in doc.objects.iter() {
            let mut copied = obj.clone();
            remap_refs(&mut copied, offset);
            merged.objects.insert((id.0 + offset, id.1), copied);
            if id.0 > local_max {
                local_max = id.0;
            }
        }
        merged.max_id = offset + local_max + 1;

        for (_, page_id) in pages.iter() {
            page_refs.push(Object::Reference((page_id.0 + offset, page_id.1)));
        }
    }

    let pages_id = merged.new_object_id();
    let catalog_id = merged.new_object_id();
    let count = page_refs.len() as i64;

    // 把继承属性落到页面对象本身，再挂到新的扁平页树上
    for page in page_refs.iter() {
        if let Object::Reference(id) = page {
            let resources = inherited_attr(&merged, *id, b"Resources");
            let media_box = inherited_attr(&merged, *id, b"MediaBox");
            if let Ok(Object::Dictionary(dict)) = merged.get_object_mut(*id) {
                if !dict.has(b"Resources") {
                    if let Some(res) = resources {
                        dict.set("Resources", res);
                    }
                }
                if !dict.has(b"MediaBox") {
                    let box_obj = media_box
                        .unwrap_or_else(|| Object::Array(vec![0.into(), 0.into(), 595.into(), 842.into()]));
                    dict.set("MediaBox", box_obj);
                }
                dict.set("Parent", Object::Reference(pages_id));
            }
        }
    }

    merged.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Kids" => Object::Array(page_refs.clone()),
            "Count" => count,
        }),
    );
    merged.objects.insert(
        catalog_id,
        Object::Dictionary(dictionary! {
            "Type" => "Catalog",
            "Pages" => Object::Reference(pages_id),
        }),
    );
    merged.trailer.set("Root", Object::Reference(catalog_id));
    merged.compress();

    let mut buffer = Vec::new();
    merged
        .save_to(&mut buffer)
        .map_err(|e| AppError::new("INTERNAL", format!("生成合并 PDF 失败：{e}")))?;

    // 回读校验：页数不一致则不落盘，避免产生残缺文件
    let check = Document::load_mem(&buffer)
        .map_err(|e| AppError::new("INTERNAL", format!("合并结果校验失败：{e}")))?;
    let check_pages = check.get_pages().len();
    if check_pages != count as usize {
        return Err(AppError::new(
            "INTERNAL",
            format!("合并结果页数异常（期望 {count}，实际 {check_pages}），已放弃输出"),
        ));
    }
    let size = write_atomic(&out, &buffer)?;

    Ok(MergeResult {
        out,
        pages: check_pages,
        size,
    })
}

fn parse_spec(spec: &str, total: usize) -> AppResult<Vec<(String, Vec<u32>)>> {
    if spec.trim().is_empty() {
        return Err(AppError::new("RANGE_EMPTY", "页码范围为空，请输入如 1-3,5 的内容"));
    }
    let mut groups: Vec<(String, Vec<u32>)> = Vec::new();
    let mut cursor = 0usize;

    for chunk in spec.split(',') {
        let start = cursor;
        cursor += chunk.chars().count() + 1;
        let text = chunk.trim();
        let leading = chunk.chars().count() - chunk.trim_start().chars().count();
        let pos = start + leading + 1;

        if text.is_empty() {
            return Err(AppError::new(
                "RANGE_SYNTAX",
                format!("第 {pos} 个字符处存在多余的分隔符（空片段），请删除重复的逗号"),
            ));
        }

        for (i, ch) in text.chars().enumerate() {
            if !ch.is_ascii_digit() && ch != '-' {
                return Err(AppError::new(
                    "RANGE_SYNTAX",
                    format!("第 {} 个字符「{ch}」不合法，只允许数字、逗号与连字符", pos + i),
                ));
            }
        }

        let parts: Vec<&str> = text.split('-').collect();
        if parts.len() > 2 || parts.iter().any(|p| p.is_empty()) {
            return Err(AppError::new(
                "RANGE_SYNTAX",
                format!("第 {pos} 个字符处的「{text}」格式不正确，应为 3 或 3-5"),
            ));
        }
        let from: u32 = parts[0]
            .parse()
            .map_err(|_| AppError::new("RANGE_SYNTAX", format!("第 {pos} 个字符处的「{text}」页码无效")))?;
        let to: u32 = if parts.len() == 2 {
            parts[1]
                .parse()
                .map_err(|_| AppError::new("RANGE_SYNTAX", format!("第 {pos} 个字符处的「{text}」页码无效")))?
        } else {
            from
        };

        if from == 0 || to == 0 {
            return Err(AppError::new(
                "RANGE_SYNTAX",
                format!("第 {pos} 个字符处的「{text}」包含 0，页码从 1 开始"),
            ));
        }
        if from > to {
            return Err(AppError::new(
                "RANGE_REVERSED",
                format!("第 {pos} 个字符处的「{text}」起止倒置，应写作 {to}-{from}"),
            ));
        }
        if to as usize > total {
            return Err(AppError::new(
                "PDF_PAGE_OOB",
                format!("第 {pos} 个字符处的「{text}」超出范围，该文档共 {total} 页"),
            ));
        }

        let pages: Vec<u32> = (from..=to).collect();
        let label = if from == to {
            format!("p{from}")
        } else {
            format!("p{from}-{to}")
        };
        groups.push((label, pages));
    }

    if groups.is_empty() {
        return Err(AppError::new("RANGE_EMPTY", "没有可导出的页面"));
    }
    Ok(groups)
}

#[tauri::command]
pub fn pdf_split(path: String, out_dir: String, mode: String, spec: String) -> AppResult<SplitResult> {
    let doc = load_pdf(&path)?;
    ensure_plain(&doc, &path)?;
    let total = doc.get_pages().len();
    if total == 0 {
        return Err(AppError::new("PDF_INVALID", "该 PDF 没有可读取的页面"));
    }

    let groups = if mode == "per_page" {
        (1..=total as u32)
            .map(|p| (format!("p{p}"), vec![p]))
            .collect::<Vec<(String, Vec<u32>)>>()
    } else {
        parse_spec(&spec, total)?
    };

    if !Path::new(&out_dir).exists() {
        std::fs::create_dir_all(&out_dir).map_err(|e| io_error(&out_dir, e))?;
    }

    let stem = Path::new(&path)
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "output".into());

    let mut files: Vec<SplitFile> = Vec::new();
    let mut created: Vec<String> = Vec::new();

    for (label, pages) in groups {
        let mut part = doc.clone();
        let keep: BTreeSet<u32> = pages.iter().copied().collect();
        let remove: Vec<u32> = (1..=total as u32).filter(|p| !keep.contains(p)).collect();
        if !remove.is_empty() {
            part.delete_pages(&remove);
        }

        let target_name = format!("{stem}_{label}.pdf");
        let target = unique_path(out_dir.clone(), target_name)?;
        part.save(&target).map_err(|e| {
            for item in &created {
                let _ = std::fs::remove_file(item);
            }
            AppError::new("INTERNAL", format!("保存拆分文件失败：{e}"))
        })?;

        // 校验页数，异常时清理已生成文件，避免留下残缺结果
        let produced = Document::load(&target)
            .map(|d| d.get_pages().len())
            .unwrap_or(0);
        if produced != pages.len() {
            let _ = std::fs::remove_file(&target);
            for item in &created {
                let _ = std::fs::remove_file(item);
            }
            return Err(AppError::new(
                "INTERNAL",
                format!("第 {label} 段拆分结果页数异常（期望 {}，实际 {produced}）", pages.len()),
            ));
        }

        created.push(target.clone());
        files.push(SplitFile {
            out: target,
            pages: pages.len(),
            label,
        });
    }

    let total_pages = files.iter().map(|f| f.pages).sum();
    Ok(SplitResult { files, total_pages })
}

#[tauri::command]
pub fn pdf_extract_text(path: String, out: String, allow_empty: bool) -> AppResult<ExtractResult> {
    let doc = load_pdf(&path)?;
    ensure_plain(&doc, &path)?;
    let pages = doc.get_pages().len();
    drop(doc);

    let text = pdf_extract::extract_text(&path).map_err(|e| {
        AppError::new("PDF_INVALID", format!("文本提取失败：{e:?}")).detail(path.to_string())
    })?;

    let empty = text.trim().is_empty();
    if empty && !allow_empty {
        return Err(AppError::new(
            "PDF_EMPTY_TEXT",
            format!("{} 未检测到可提取文本", file_name_of(&path)),
        ));
    }

    ensure_parent_dir(&out)?;
    let payload = if empty {
        "（本文件未检测到可提取文本：原 PDF 可能为扫描件或图片型 PDF）\r\n".to_string()
    } else {
        text.replace("\r\n", "\n").replace('\n', "\r\n")
    };

    write_atomic(&out, payload.as_bytes())?;
    Ok(ExtractResult {
        out,
        chars: payload.chars().count(),
        pages,
        empty,
    })
}
