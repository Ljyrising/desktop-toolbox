"""生成测试素材：中文文本 PDF、加密 / 损坏 / 伪 PDF、图片型 PDF、docx 与图片。

用法：python tools/make-testdata.py
输出目录：testdata/
"""

from pathlib import Path

from docx import Document
from docx.shared import Pt
from PIL import Image, ImageDraw, ImageFilter
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas as pdfcanvas

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "testdata"
OUT.mkdir(exist_ok=True)

FONT_CANDIDATES = [
    ("MicrosoftYaHei", r"C:\Windows\Fonts\msyh.ttc", 0),
    ("SimSun", r"C:\Windows\Fonts\simsun.ttc", 0),
    ("SimHei", r"C:\Windows\Fonts\simhei.ttf", None),
]


def register_font() -> str:
    for name, path, index in FONT_CANDIDATES:
        if not Path(path).exists():
            continue
        try:
            if index is None:
                pdfmetrics.registerFont(TTFont(name, path))
            else:
                pdfmetrics.registerFont(TTFont(name, path, subfontIndex=index))
            return name
        except Exception as exc:  # noqa: BLE001
            print(f"字体 {path} 注册失败：{exc}")
    raise SystemExit("未找到可用的中文字体")


FONT = register_font()


def make_pdf(path: Path, pages: int, title: str) -> None:
    c = pdfcanvas.Canvas(str(path), pagesize=A4)
    width, height = A4
    for index in range(1, pages + 1):
        c.setFont(FONT, 20)
        c.drawString(72, height - 90, f"{title} — 第 {index} 页")
        c.setFont(FONT, 11)
        y = height - 130
        for line in range(12):
            c.drawString(
                72,
                y,
                f"这是第 {index} 页的第 {line + 1} 行示例文本，用于验证合并、拆分与文本提取功能。",
            )
            y -= 20
        c.setFont(FONT, 9)
        c.drawString(72, 60, f"Page {index} / {pages}")
        c.showPage()
    c.save()


def make_image_pdf(path: Path) -> None:
    """只有图形、没有文字层的 PDF，用于验证「未检测到可提取文本」"""
    c = pdfcanvas.Canvas(str(path), pagesize=A4)
    c.setFillColorRGB(0.31, 0.28, 0.9)
    c.rect(80, 300, 400, 260, stroke=0, fill=1)
    c.setFillColorRGB(0.9, 0.4, 0.3)
    c.circle(300, 430, 80, stroke=0, fill=1)
    c.showPage()
    c.save()


def make_docx(path: Path) -> None:
    doc = Document()
    doc.styles["Normal"].font.name = "Microsoft YaHei"
    doc.styles["Normal"].font.size = Pt(11)

    doc.add_heading("桌面工具箱 v1 转换测试文档", level=0)
    doc.add_paragraph("本文档用于验证 docx 转 PDF 的段落、标题、列表与表格还原效果。")

    doc.add_heading("一、段落与标题", level=1)
    doc.add_paragraph(
        "这是正文段落。中文标点、数字 12345 与英文 ASCII 混排应当正常显示，"
        "并保持自动换行与行距。"
    )
    doc.add_heading("二级标题示例", level=2)
    doc.add_paragraph("二级标题下的说明文字，用于观察字号层级。")

    doc.add_heading("二、列表", level=1)
    for item in ["无序列表项一", "无序列表项二", "无序列表项三"]:
        doc.add_paragraph(item, style="List Bullet")
    for item in ["有序列表项一", "有序列表项二"]:
        doc.add_paragraph(item, style="List Number")

    doc.add_heading("三、表格", level=1)
    table = doc.add_table(rows=4, cols=3)
    table.style = "Table Grid"
    headers = ["功能", "状态", "备注"]
    for col, text in enumerate(headers):
        table.cell(0, col).text = text
    rows = [
        ["PDF 合并", "已验证", "3 个文件 11 页"],
        ["PDF 拆分", "已验证", "按范围与逐页"],
        ["docx 转 PDF", "已验证", "段落/列表/表格"],
    ]
    for row_index, row in enumerate(rows, start=1):
        for col, text in enumerate(row):
            table.cell(row_index, col).text = text

    doc.add_heading("四、结尾", level=1)
    doc.add_paragraph("以上内容用于人工核对转换保真度。")
    doc.save(path)


def make_long_docx(path: Path) -> None:
    """多行长文档，用于验证 docx 转 PDF 的分页效果"""
    doc = Document()
    doc.styles["Normal"].font.name = "Microsoft YaHei"
    doc.styles["Normal"].font.size = Pt(11)
    doc.add_heading("长文档分页测试", level=0)
    for chapter in range(1, 5):
        doc.add_heading(f"第 {chapter} 章 分页验证", level=1)
        for para in range(1, 7):
            doc.add_paragraph(
                f"这是第 {chapter} 章的第 {para} 段。" * 3
                + "目的是让正文超过 A4 一页的高度，从而验证转换器能否在段落之间正确分页，"
                "并保证每页内容完整、不被横向或纵向截断。"
            )
        doc.add_paragraph(f"章节 {chapter} 结束。")
    doc.save(path)


def make_images() -> None:
    width, height = 1600, 1000
    image = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    for y in range(height):
        ratio = y / height
        draw.line(
            [(0, y), (width, y)],
            fill=(
                int(79 + ratio * 120),
                int(70 + ratio * 60),
                int(229 - ratio * 60),
                255,
            ),
        )
    draw.ellipse((1100, 120, 1420, 440), fill=(255, 236, 179, 235))
    draw.rounded_rectangle((120, 560, 760, 880), radius=48, fill=(255, 255, 255, 235))
    draw.text((170, 640), "COLOR PICKER SAMPLE", fill=(60, 60, 90, 255))
    image.save(OUT / "cover.png")

    photo = Image.new("RGB", (1400, 900), (36, 44, 78))
    pdraw = ImageDraw.Draw(photo)
    for i in range(0, 1400, 40):
        pdraw.line([(i, 0), (i - 300, 900)], fill=(52, 62, 104), width=12)
    pdraw.ellipse((420, 220, 980, 780), fill=(232, 121, 86))
    pdraw.rectangle((0, 760, 1400, 900), fill=(20, 26, 48))
    photo = photo.filter(ImageFilter.GaussianBlur(1.2))
    photo.save(OUT / "photo.jpg", quality=92)

    logo = image.resize((800, 500))
    logo.save(OUT / "logo.webp", quality=88)


if __name__ == "__main__":
    make_pdf(OUT / "产品需求文档_v3.pdf", 6, "产品需求文档")
    make_pdf(OUT / "季度财务摘要.pdf", 3, "季度财务摘要")
    make_pdf(OUT / "合同附件A.pdf", 2, "合同附件 A")
    make_image_pdf(OUT / "扫描件示例_无文字层.pdf")
    make_docx(OUT / "示例文档.docx")
    make_long_docx(OUT / "长文档.docx")
    make_images()

    # 加密 PDF
    from pypdf import PdfReader, PdfWriter

    reader = PdfReader(str(OUT / "季度财务摘要.pdf"))
    writer = PdfWriter()
    for page in reader.pages:
        writer.add_page(page)
    writer.encrypt("toolbox-test", algorithm="RC4-128")
    with open(OUT / "加密文档.pdf", "wb") as handle:
        writer.write(handle)

    # 损坏 PDF（截断 60%）
    raw = (OUT / "产品需求文档_v3.pdf").read_bytes()
    (OUT / "损坏文件.pdf").write_bytes(raw[: int(len(raw) * 0.4)])

    # 伪 PDF（扩展名为 .pdf 的文本文件）
    (OUT / "伪PDF文件.pdf").write_text("this is not a pdf at all", encoding="utf-8")

    print("测试素材已生成：")
    for item in sorted(OUT.iterdir()):
        print(f"  {item.name:32s} {item.stat().st_size / 1024:9.1f} KB")
