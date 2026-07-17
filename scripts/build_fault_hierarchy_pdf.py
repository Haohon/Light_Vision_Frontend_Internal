#!/usr/bin/env python3
from html import escape
from pathlib import Path
import re

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    KeepTogether,
    ListFlowable,
    ListItem,
    PageBreak,
    Paragraph,
    Preformatted,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "FAULT_HIERARCHY_DETAILED.md"
OUTPUT = ROOT / "FAULT_HIERARCHY_DETAILED.pdf"


def clean_inline(text):
    text = escape(text)
    text = re.sub(r"`([^`]+)`", r"<font name='Courier'>\1</font>", text)
    text = re.sub(r"\*\*([^*]+)\*\*", r"<b>\1</b>", text)
    return text


def make_styles():
    base = getSampleStyleSheet()
    base.add(ParagraphStyle(
        name="DocTitle",
        parent=base["Title"],
        fontName="Helvetica-Bold",
        fontSize=22,
        leading=27,
        alignment=TA_CENTER,
        textColor=colors.HexColor("#0f172a"),
        spaceAfter=12,
    ))
    base.add(ParagraphStyle(
        name="H1x",
        parent=base["Heading1"],
        fontName="Helvetica-Bold",
        fontSize=15,
        leading=19,
        textColor=colors.HexColor("#0f172a"),
        spaceBefore=12,
        spaceAfter=7,
    ))
    base.add(ParagraphStyle(
        name="H2x",
        parent=base["Heading2"],
        fontName="Helvetica-Bold",
        fontSize=12,
        leading=15,
        textColor=colors.HexColor("#1e293b"),
        spaceBefore=9,
        spaceAfter=5,
    ))
    base.add(ParagraphStyle(
        name="BodyX",
        parent=base["BodyText"],
        fontName="Helvetica",
        fontSize=9.2,
        leading=12.4,
        textColor=colors.HexColor("#111827"),
        spaceAfter=5,
    ))
    base.add(ParagraphStyle(
        name="SmallX",
        parent=base["BodyText"],
        fontName="Helvetica",
        fontSize=7.6,
        leading=9.5,
        textColor=colors.HexColor("#111827"),
    ))
    base.add(ParagraphStyle(
        name="BulletX",
        parent=base["BodyText"],
        fontName="Helvetica",
        fontSize=9.1,
        leading=12,
        leftIndent=8,
    ))
    base.add(ParagraphStyle(
        name="CodeX",
        fontName="Courier",
        fontSize=7.7,
        leading=9.8,
        textColor=colors.HexColor("#e5e7eb"),
        backColor=colors.HexColor("#0f172a"),
        borderPadding=7,
        leftIndent=0,
        rightIndent=0,
        spaceBefore=5,
        spaceAfter=7,
    ))
    return base


def table_from_lines(lines, styles):
    rows = []
    for line in lines:
        if re.match(r"^\|\s*-", line):
            continue
        cells = [cell.strip() for cell in line.strip().strip("|").split("|")]
        rows.append([Paragraph(clean_inline(cell), styles["SmallX"]) for cell in cells])

    if not rows:
        return []

    table = Table(rows, repeatRows=1, hAlign="LEFT")
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#f1f5f9")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#0f172a")),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#cbd5e1")),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 4),
        ("RIGHTPADDING", (0, 0), (-1, -1), 4),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
    ]))
    return [table, Spacer(1, 6)]


def flush_paragraph(buffer, story, styles):
    if not buffer:
        return
    text = " ".join(item.strip() for item in buffer if item.strip())
    if text:
        story.append(Paragraph(clean_inline(text), styles["BodyX"]))
    buffer.clear()


def flush_bullets(buffer, story, styles):
    if not buffer:
        return
    items = [ListItem(Paragraph(clean_inline(item), styles["BulletX"])) for item in buffer]
    story.append(ListFlowable(items, bulletType="bullet", start="circle", leftIndent=15, bulletFontSize=6))
    story.append(Spacer(1, 3))
    buffer.clear()


def build_story(markdown, styles):
    story = []
    paragraph = []
    bullets = []
    table_lines = []
    code_lines = []
    in_code = False
    first_title = True

    def flush_table():
        nonlocal table_lines
        if table_lines:
            story.extend(table_from_lines(table_lines, styles))
            table_lines = []

    for raw in markdown.splitlines():
        line = raw.rstrip()

        if line.strip().startswith("```"):
            flush_paragraph(paragraph, story, styles)
            flush_bullets(bullets, story, styles)
            flush_table()
            if in_code:
                story.append(Preformatted("\n".join(code_lines), styles["CodeX"]))
                code_lines = []
                in_code = False
            else:
                in_code = True
            continue

        if in_code:
            code_lines.append(line)
            continue

        if line.startswith("|"):
            flush_paragraph(paragraph, story, styles)
            flush_bullets(bullets, story, styles)
            table_lines.append(line)
            continue
        else:
            flush_table()

        if not line.strip():
            flush_paragraph(paragraph, story, styles)
            flush_bullets(bullets, story, styles)
            continue

        if line.startswith("# "):
            flush_paragraph(paragraph, story, styles)
            flush_bullets(bullets, story, styles)
            if not first_title:
                story.append(PageBreak())
            story.append(Paragraph(clean_inline(line[2:].strip()), styles["DocTitle"]))
            story.append(Paragraph(
                "Operational definitions, trigger rules, assumptions, and evidence requirements",
                styles["BodyX"],
            ))
            story.append(Spacer(1, 8))
            first_title = False
            continue

        if line.startswith("## "):
            flush_paragraph(paragraph, story, styles)
            flush_bullets(bullets, story, styles)
            story.append(Paragraph(clean_inline(line[3:].strip()), styles["H1x"]))
            continue

        if line.startswith("### "):
            flush_paragraph(paragraph, story, styles)
            flush_bullets(bullets, story, styles)
            story.append(Paragraph(clean_inline(line[4:].strip()), styles["H2x"]))
            continue

        if line.startswith("- "):
            flush_paragraph(paragraph, story, styles)
            bullets.append(line[2:].strip())
            continue

        flush_bullets(bullets, story, styles)
        paragraph.append(line)

    flush_paragraph(paragraph, story, styles)
    flush_bullets(bullets, story, styles)
    flush_table()

    return story


def add_page_number(canvas, doc):
    canvas.saveState()
    canvas.setFont("Helvetica", 7.5)
    canvas.setFillColor(colors.HexColor("#64748b"))
    canvas.drawString(18 * mm, 10 * mm, "KL Lantern Grid - Node and Lantern Fault Hierarchy")
    canvas.drawRightString(192 * mm, 10 * mm, f"Page {doc.page}")
    canvas.restoreState()


def main():
    styles = make_styles()
    story = build_story(SOURCE.read_text(encoding="utf-8"), styles)
    doc = SimpleDocTemplate(
        str(OUTPUT),
        pagesize=A4,
        rightMargin=16 * mm,
        leftMargin=16 * mm,
        topMargin=16 * mm,
        bottomMargin=18 * mm,
        title="Node and Lantern Fault Hierarchy",
        author="KL Lantern Grid",
    )
    doc.build(story, onFirstPage=add_page_number, onLaterPages=add_page_number)
    print(OUTPUT)


if __name__ == "__main__":
    main()
