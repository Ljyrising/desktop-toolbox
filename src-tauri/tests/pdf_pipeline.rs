//! PDF 处理链路的集成测试：直接调用与前端一致的命令函数。
//! 依赖 testdata/ 目录（由 tools/make-testdata.py 生成）。

use desktop_toolbox_lib::pdf::{pdf_extract_text, pdf_inspect, pdf_merge, pdf_split};
use std::path::{Path, PathBuf};

fn testdata(name: &str) -> String {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("testdata")
        .join(name)
        .to_string_lossy()
        .to_string()
}

fn outdir(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("toolbox-test-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("创建临时目录失败");
    dir
}

#[test]
fn inspect_reports_page_count() {
    let info = pdf_inspect(testdata("产品需求文档_v3.pdf")).expect("读取 PDF 信息失败");
    assert_eq!(info.pages, 6);
    assert!(!info.encrypted);
    assert!(info.size > 0);
}

#[test]
fn inspect_rejects_fake_pdf() {
    let err = pdf_inspect(testdata("伪PDF文件.pdf")).expect_err("伪 PDF 应当报错");
    assert_eq!(err.code, "PDF_INVALID");
}

#[test]
fn inspect_rejects_truncated_pdf() {
    let err = pdf_inspect(testdata("损坏文件.pdf")).expect_err("损坏文件应当报错");
    assert_eq!(err.code, "PDF_INVALID");
}

#[test]
fn inspect_flags_encrypted_pdf() {
    let info = pdf_inspect(testdata("加密文档.pdf")).expect("加密 PDF 仍应能读出基本信息");
    assert!(info.encrypted, "应识别为加密文件");
}

#[test]
fn merge_three_files_keeps_all_pages() {
    let dir = outdir("merge");
    let out = dir.join("合并结果.pdf").to_string_lossy().to_string();
    let result = pdf_merge(
        vec![
            testdata("产品需求文档_v3.pdf"),
            testdata("季度财务摘要.pdf"),
            testdata("合同附件A.pdf"),
        ],
        out.clone(),
    )
    .expect("合并失败");
    assert_eq!(result.pages, 11, "6+3+2 页");
    assert!(Path::new(&out).exists(), "输出文件应存在");
}

#[test]
fn merged_pdf_keeps_readable_text() {
    let dir = outdir("merge-text");
    let out = dir.join("合并校验.pdf").to_string_lossy().to_string();
    pdf_merge(
        vec![testdata("产品需求文档_v3.pdf"), testdata("合同附件A.pdf")],
        out.clone(),
    )
    .expect("合并失败");

    let text_out = dir.join("合并校验.txt").to_string_lossy().to_string();
    let extracted = pdf_extract_text(out, text_out.clone(), false).expect("合并后文本提取失败");
    let content = std::fs::read_to_string(&text_out).expect("读取文本失败");
    assert!(extracted.chars > 200, "文本量异常：{}", extracted.chars);
    assert!(content.contains("产品需求文档"), "缺少第一个文件的文本");
    assert!(content.contains("合同附件 A"), "缺少第二个文件的文本");
}

#[test]
fn merge_requires_at_least_two_files() {
    let dir = outdir("merge-single");
    let out = dir.join("only.pdf").to_string_lossy().to_string();
    let err = pdf_merge(vec![testdata("产品需求文档_v3.pdf")], out).expect_err("单个文件应报错");
    assert_eq!(err.code, "VALIDATION");
}

#[test]
fn merge_rejects_encrypted_source() {
    let dir = outdir("merge-enc");
    let out = dir.join("enc.pdf").to_string_lossy().to_string();
    let err = pdf_merge(
        vec![testdata("产品需求文档_v3.pdf"), testdata("加密文档.pdf")],
        out,
    )
    .expect_err("加密文件应报错");
    assert_eq!(err.code, "PDF_ENCRYPTED");
}

#[test]
fn merge_refuses_to_overwrite_source() {
    let source = testdata("季度财务摘要.pdf");
    let err = pdf_merge(vec![testdata("产品需求文档_v3.pdf"), source.clone()], source)
        .expect_err("覆盖源文件应被拒绝");
    assert_eq!(err.code, "OUT_SAME_AS_SOURCE");
}

#[test]
fn merge_reports_missing_output_dir() {
    let dir = outdir("merge-missing");
    let out = dir.join("不存在的子目录").join("x.pdf").to_string_lossy().to_string();
    let err = pdf_merge(
        vec![testdata("产品需求文档_v3.pdf"), testdata("季度财务摘要.pdf")],
        out,
    )
    .expect_err("输出目录不存在应报错");
    assert_eq!(err.code, "OUT_DIR_MISSING");
}

#[test]
fn split_by_ranges_produces_expected_pages() {
    let dir = outdir("split-range");
    let result = pdf_split(
        testdata("产品需求文档_v3.pdf"),
        dir.to_string_lossy().to_string(),
        "ranges".into(),
        "1-3,5".into(),
    )
    .expect("拆分失败");
    assert_eq!(result.files.len(), 2);
    assert_eq!(result.total_pages, 4);
    assert!(result.files[0].label == "p1-3");
    assert_eq!(result.files[0].pages, 3);
    assert_eq!(result.files[1].pages, 1);
    let info = pdf_inspect(result.files[1].out.clone()).expect("拆分结果应可再次打开");
    assert_eq!(info.pages, 1);
}

#[test]
fn split_per_page_creates_one_file_per_page() {
    let dir = outdir("split-page");
    let result = pdf_split(
        testdata("合同附件A.pdf"),
        dir.to_string_lossy().to_string(),
        "per_page".into(),
        String::new(),
    )
    .expect("逐页拆分失败");
    assert_eq!(result.files.len(), 2);
    assert_eq!(result.total_pages, 2);
}

#[test]
fn split_rejects_reversed_range() {
    let dir = outdir("split-reversed");
    let err = pdf_split(
        testdata("产品需求文档_v3.pdf"),
        dir.to_string_lossy().to_string(),
        "ranges".into(),
        "5-2".into(),
    )
    .expect_err("倒置区间应报错");
    assert_eq!(err.code, "RANGE_REVERSED");
    assert!(err.message.contains("2-5"), "提示应给出修正写法：{}", err.message);
}

#[test]
fn split_rejects_out_of_bounds() {
    let dir = outdir("split-oob");
    let err = pdf_split(
        testdata("产品需求文档_v3.pdf"),
        dir.to_string_lossy().to_string(),
        "ranges".into(),
        "1-99".into(),
    )
    .expect_err("越界页码应报错");
    assert_eq!(err.code, "PDF_PAGE_OOB");
}

#[test]
fn split_rejects_illegal_characters() {
    let dir = outdir("split-syntax");
    let err = pdf_split(
        testdata("产品需求文档_v3.pdf"),
        dir.to_string_lossy().to_string(),
        "ranges".into(),
        "1-3,a".into(),
    )
    .expect_err("非法字符应报错");
    assert_eq!(err.code, "RANGE_SYNTAX");
    assert!(err.message.contains("第 5 个字符"), "应给出位置：{}", err.message);
}

#[test]
fn extract_text_outputs_utf8_chinese() {
    let dir = outdir("extract");
    let out = dir.join("文本.txt").to_string_lossy().to_string();
    let result = pdf_extract_text(testdata("产品需求文档_v3.pdf"), out.clone(), false)
        .expect("文本提取失败");
    assert!(!result.empty);
    assert!(result.chars > 300);
    let content = std::fs::read_to_string(&out).expect("读取文本失败");
    assert!(content.contains("产品需求文档"), "中文文本应正确解码");
    assert!(content.contains("第 6 页") || content.contains("Page 6"), "应包含最后一页内容");
}

#[test]
fn extract_text_detects_empty_text_layer() {
    let dir = outdir("extract-empty");
    let out = dir.join("空文本.txt").to_string_lossy().to_string();
    let err = pdf_extract_text(
        testdata("扫描件示例_无文字层.pdf"),
        out.clone(),
        false,
    )
    .expect_err("无文字层应给出提示");
    assert_eq!(err.code, "PDF_EMPTY_TEXT");
    assert!(!Path::new(&out).exists(), "不应生成空文件");

    let allowed = pdf_extract_text(testdata("扫描件示例_无文字层.pdf"), out.clone(), true)
        .expect("确认后应允许生成提示文件");
    assert!(allowed.empty);
    assert!(Path::new(&out).exists(), "确认后应生成文件");
}

#[test]
fn extract_text_rejects_encrypted_pdf() {
    let dir = outdir("extract-enc");
    let out = dir.join("enc.txt").to_string_lossy().to_string();
    let err = pdf_extract_text(testdata("加密文档.pdf"), out, false).expect_err("加密文件应报错");
    assert_eq!(err.code, "PDF_ENCRYPTED");
}
