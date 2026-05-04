// Stage 5: Render .docx output theo style của template.
//
// Strategy:
// - Đọc template .docx bằng mammoth để extract style hints (font name, size).
// - Build .docx mới bằng `docx` package, áp default styles.
// - Mỗi section: heading (level từ outline) + body (parse markdown nhẹ → paragraphs).
// - Code blocks → Courier New font, paragraph có border.
// - Tables → docx Table.
//
// Lưu ý: KHÔNG cố gắng "copy đúng layout" template (quá phức tạp với docx package).
// Thay vào đó: dùng heading style mặc định + font size hợp lý — đủ "đúng format" cho BTL CNTT.

import {
    Document, Packer, Paragraph, TextRun, HeadingLevel,
    AlignmentType, Table, TableRow, TableCell, WidthType,
    PageBreak, BorderStyle,
} from 'docx';
import mammoth from 'mammoth';

const FONT_BODY = 'Times New Roman';
const FONT_CODE = 'Consolas';

// ---------- Inline parsing ----------
// Hỗ trợ **bold**, *italic*, `code` trong 1 đoạn.
function parseInline(line) {
    const runs = [];
    let i = 0;
    while (i < line.length) {
        // **bold**
        if (line.startsWith('**', i)) {
            const end = line.indexOf('**', i + 2);
            if (end > i + 2) {
                runs.push(new TextRun({ text: line.slice(i + 2, end), bold: true, font: FONT_BODY, size: 26 }));
                i = end + 2;
                continue;
            }
        }
        // *italic* (không phải bullet)
        if (line[i] === '*' && line[i + 1] !== ' ' && line[i + 1] !== '*') {
            const end = line.indexOf('*', i + 1);
            if (end > i + 1) {
                runs.push(new TextRun({ text: line.slice(i + 1, end), italics: true, font: FONT_BODY, size: 26 }));
                i = end + 1;
                continue;
            }
        }
        // `code`
        if (line[i] === '`') {
            const end = line.indexOf('`', i + 1);
            if (end > i + 1) {
                runs.push(new TextRun({ text: line.slice(i + 1, end), font: FONT_CODE, size: 22 }));
                i = end + 1;
                continue;
            }
        }
        // plain char — gom lại
        let j = i;
        while (j < line.length && !line.startsWith('**', j) && line[j] !== '`'
            && !(line[j] === '*' && line[j + 1] !== ' ' && line[j + 1] !== '*')) {
            j++;
        }
        runs.push(new TextRun({ text: line.slice(i, j), font: FONT_BODY, size: 26 }));
        i = j;
    }
    return runs.length ? runs : [new TextRun({ text: line, font: FONT_BODY, size: 26 })];
}

// ---------- Block parsing ----------
// Convert markdown-lite text → array of docx Paragraph/Table.
function blocksFromText(text) {
    const blocks = [];
    const lines = text.split('\n');
    let i = 0;

    while (i < lines.length) {
        const line = lines[i];

        // Code block ```lang\n...\n```
        if (line.trim().startsWith('```')) {
            const lang = line.trim().slice(3);
            const codeLines = [];
            i++;
            while (i < lines.length && !lines[i].trim().startsWith('```')) {
                codeLines.push(lines[i]);
                i++;
            }
            i++; // skip closing ```
            blocks.push(...codeBlock(codeLines.join('\n'), lang));
            continue;
        }

        // Table
        if (line.trim().startsWith('|') && lines[i + 1]?.trim().match(/^\|[-:\s|]+\|$/)) {
            const tableLines = [line];
            i += 2; // skip header + separator
            while (i < lines.length && lines[i].trim().startsWith('|')) {
                tableLines.push(lines[i]);
                i++;
            }
            blocks.push(buildTable(tableLines));
            continue;
        }

        // Bullet list
        if (line.trim().startsWith('- ')) {
            const text = line.trim().slice(2);
            blocks.push(new Paragraph({
                children: parseInline(text),
                bullet: { level: 0 },
                spacing: { after: 80 },
            }));
            i++;
            continue;
        }

        // Empty line
        if (line.trim() === '') {
            i++;
            continue;
        }

        // Regular paragraph
        blocks.push(new Paragraph({
            children: parseInline(line),
            spacing: { after: 120, line: 360 },
            alignment: AlignmentType.JUSTIFIED,
        }));
        i++;
    }

    return blocks;
}

function codeBlock(code, _lang) {
    return code.split('\n').map(line =>
        new Paragraph({
            children: [new TextRun({ text: line || ' ', font: FONT_CODE, size: 20 })],
            spacing: { after: 0, line: 280 },
            shading: { fill: 'F5F5F5' },
            border: {
                left: { style: BorderStyle.SINGLE, size: 6, color: 'CCCCCC' },
            },
        })
    );
}

function buildTable(tableLines) {
    const rows = tableLines.map(line => {
        const cells = line.trim().slice(1, -1).split('|').map(c => c.trim());
        return new TableRow({
            children: cells.map(c => new TableCell({
                children: [new Paragraph({ children: parseInline(c) })],
                width: { size: Math.floor(9000 / cells.length), type: WidthType.DXA },
            })),
        });
    });
    return new Table({
        rows,
        width: { size: 100, type: WidthType.PERCENTAGE },
    });
}

// ---------- Heading ----------
function headingParagraph(text, level) {
    const heading = level === 1 ? HeadingLevel.HEADING_1
        : level === 2 ? HeadingLevel.HEADING_2
        : HeadingLevel.HEADING_3;
    const size = level === 1 ? 32 : level === 2 ? 28 : 26;
    return new Paragraph({
        heading,
        children: [new TextRun({ text, bold: true, font: FONT_BODY, size })],
        spacing: { before: 240, after: 120 },
    });
}

// ---------- Cover page ----------
function buildCover({ title, studentName, studentId, className, subject, instructor, school }) {
    const center = (text, opts = {}) => new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ text, font: FONT_BODY, size: opts.size || 26, bold: opts.bold })],
        spacing: { after: opts.after ?? 120 },
    });

    return [
        center(school || 'TRƯỜNG ĐẠI HỌC', { size: 26, bold: true }),
        center('—————', { after: 480 }),
        center('BÁO CÁO BÀI TẬP LỚN', { size: 36, bold: true, after: 240 }),
        center(`Môn: ${subject || ''}`, { size: 28 }),
        center(`Đề tài: ${title || ''}`, { size: 28, bold: true, after: 600 }),
        new Paragraph({
            alignment: AlignmentType.LEFT,
            children: [new TextRun({ text: `Sinh viên thực hiện: ${studentName || ''}`, font: FONT_BODY, size: 26 })],
            spacing: { after: 80 },
        }),
        new Paragraph({
            children: [new TextRun({ text: `MSSV: ${studentId || ''}`, font: FONT_BODY, size: 26 })],
            spacing: { after: 80 },
        }),
        new Paragraph({
            children: [new TextRun({ text: `Lớp: ${className || ''}`, font: FONT_BODY, size: 26 })],
            spacing: { after: 80 },
        }),
        new Paragraph({
            children: [new TextRun({ text: `Giảng viên: ${instructor || ''}`, font: FONT_BODY, size: 26 })],
            spacing: { after: 480 },
        }),
        new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({
                text: new Date().toLocaleDateString('vi-VN', { month: 'long', year: 'numeric' }),
                font: FONT_BODY, size: 26, italics: true,
            })],
        }),
        new Paragraph({ children: [new PageBreak()] }),
    ];
}

// ---------- Main ----------
export async function renderDocx({ outline, sections, code, problem, meta, templateBuffer }) {
    // Optional: parse template để biết font ưu tiên (best-effort, không bắt buộc thành công)
    let preferredFont = FONT_BODY;
    if (templateBuffer) {
        try {
            const { value: html } = await mammoth.convertToHtml({ buffer: templateBuffer });
            // Heuristic: nếu template có nhắc "Times" → giữ; ngược lại để Times mặc định.
            if (/calibri/i.test(html)) preferredFont = 'Calibri';
        } catch (e) {
            console.warn('[render] không đọc được template, dùng default:', e.message);
        }
    }

    const children = [];

    // Cover
    children.push(...buildCover({
        title: problem.problemSummary,
        subject: meta?.subject || 'Lập trình hướng đối tượng / CTDL & GT',
        studentName: meta?.studentName || '',
        studentId: meta?.studentId || '',
        className: meta?.className || '',
        instructor: meta?.instructor || '',
        school: meta?.school || '',
    }));

    // Sections theo outline
    for (const item of outline) {
        const sec = sections[item.key];
        if (!sec || !sec.text) continue;
        children.push(headingParagraph(item.heading || sec.heading || item.key, item.level || 1));
        children.push(...blocksFromText(sec.text));
    }

    // Phụ lục code (nếu có)
    if (code) {
        children.push(headingParagraph('Phụ lục: Mã nguồn', 1));
        children.push(new Paragraph({
            children: [new TextRun({
                text: `Ngôn ngữ: ${problem.language}`,
                font: FONT_BODY, size: 26, italics: true,
            })],
            spacing: { after: 120 },
        }));
        children.push(...codeBlock(code));
    }

    const doc = new Document({
        creator: 'BTL-Generator',
        title: problem.problemSummary,
        styles: {
            default: {
                document: { run: { font: preferredFont, size: 26 } },
            },
        },
        sections: [{
            properties: {
                page: {
                    margin: { top: 1440, right: 1080, bottom: 1440, left: 1440 }, // 2.54cm/2cm
                },
            },
            children,
        }],
    });

    return await Packer.toBuffer(doc);
}
