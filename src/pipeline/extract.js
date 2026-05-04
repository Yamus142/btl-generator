// Stage 1: Chuẩn bị input cho Gemini.
//
// Gemini File API CHỈ nhận: PDF, TXT, image, audio, video.
// → DOCX/PPTX phải extract text LOCAL (mammoth/officeparser) rồi gửi inline text.
//
// Routing:
//   PDF, image           → uploadFile (Gemini File API, dùng multimodal)
//   DOCX                 → mammoth → inline text
//   PPTX                 → officeparser → inline text
//   TXT                  → buffer.toString → inline text
//   .doc/.ppt cũ         → reject (báo user convert)
//
// Output:
//   {
//     lectures: [
//       { kind: 'file', uri, mimeType, name, displayName }   // PDF/image
//       | { kind: 'text', text, displayName }                // DOCX/PPTX/TXT
//     ],
//     templateText: string | null,           // mammoth ra text (cho understand)
//     problemText: string | null,
//     problemFile: { uri, mimeType, name } | null,   // chỉ nếu PDF
//     uploadedNames: string[],               // để cleanup
//   }

import { uploadFile } from '../ai.js';
import mammoth from 'mammoth';
import { parseOffice } from 'officeparser';

const FILE_API_MIME = new Set([
    'application/pdf',
    'text/plain',
    'image/png', 'image/jpeg', 'image/webp',
]);

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

const LEGACY_HINT = {
    'application/msword':
        'File .doc cũ (Office 97-2003) — Save As sang .docx, hoặc xuất PDF.',
    'application/vnd.ms-powerpoint':
        'File .ppt cũ (Office 97-2003) — Save As sang .pptx, hoặc xuất PDF.',
};

const SUPPORTED = new Set([...FILE_API_MIME, DOCX_MIME, PPTX_MIME]);

async function extractDocxText(buffer) {
    const { value } = await mammoth.extractRawText({ buffer });
    return value || '';
}

async function extractPptxText(buffer) {
    const ast = await parseOffice(buffer);
    return ast.toText();
}

// Convert 1 file → input cho Gemini.
// Trả về { lectureItem, uploadedName? }
async function processFile(f) {
    if (FILE_API_MIME.has(f.mimeType)) {
        const file = await uploadFile(f.buffer, f.mimeType, f.originalName);
        console.log(`[extract] "${f.originalName}" (${f.mimeType}) → Gemini File API`);
        return {
            lectureItem: {
                kind: 'file',
                uri: file.uri,
                mimeType: file.mimeType,
                name: file.name,
                displayName: f.originalName,
            },
            uploadedName: file.name,
        };
    }
    if (f.mimeType === DOCX_MIME) {
        const text = await extractDocxText(f.buffer);
        console.log(`[extract] "${f.originalName}" (docx) → mammoth ${text.length} chars`);
        return { lectureItem: { kind: 'text', text, displayName: f.originalName } };
    }
    if (f.mimeType === PPTX_MIME) {
        const text = await extractPptxText(f.buffer);
        console.log(`[extract] "${f.originalName}" (pptx) → officeparser ${text.length} chars`);
        return { lectureItem: { kind: 'text', text, displayName: f.originalName } };
    }
    throw new Error(`Không hỗ trợ ${f.mimeType}`);
}

export async function extractAll({ lectureFiles, templateFile, problemFile }) {
    const out = {
        lectures: [],
        templateText: null,
        problemText: null,
        problemFile: null,
        uploadedNames: [],
    };

    // Validate format
    const unsupported = lectureFiles.filter(f => !SUPPORTED.has(f.mimeType));
    if (unsupported.length > 0) {
        const msgs = unsupported.map(f => {
            const hint = LEGACY_HINT[f.mimeType] || `định dạng không hỗ trợ (${f.mimeType})`;
            return `- "${f.originalName}": ${hint}`;
        });
        throw new Error(
            `Có ${unsupported.length} file bài giảng không hỗ trợ:\n${msgs.join('\n')}\n\n` +
            `Định dạng hỗ trợ: PDF, DOCX, PPTX, TXT, PNG/JPG.`
        );
    }

    // Process bài giảng song song
    const results = await Promise.all(lectureFiles.map(processFile));
    for (const r of results) {
        out.lectures.push(r.lectureItem);
        if (r.uploadedName) out.uploadedNames.push(r.uploadedName);
    }

    // Template báo cáo: mammoth → text (chỉ dùng để Gemini hiểu cấu trúc heading)
    if (templateFile) {
        if (templateFile.mimeType !== DOCX_MIME) {
            throw new Error('Template báo cáo phải là file .docx');
        }
        out.templateText = await extractDocxText(templateFile.buffer);
    }

    // Đề bài
    if (problemFile?.text) {
        out.problemText = problemFile.text;
    } else if (problemFile?.buffer) {
        if (problemFile.mimeType === 'application/pdf' || problemFile.mimeType === 'text/plain') {
            if (problemFile.mimeType === 'text/plain') {
                out.problemText = problemFile.buffer.toString('utf8');
            } else {
                const file = await uploadFile(problemFile.buffer, problemFile.mimeType, problemFile.originalName);
                out.problemFile = {
                    uri: file.uri, mimeType: file.mimeType, name: file.name,
                    displayName: problemFile.originalName,
                };
                out.uploadedNames.push(file.name);
            }
        } else if (problemFile.mimeType === DOCX_MIME) {
            out.problemText = await extractDocxText(problemFile.buffer);
        } else {
            throw new Error(`Đề bài định dạng không hỗ trợ: ${problemFile.mimeType}. Dùng PDF, DOCX, hoặc paste text.`);
        }
    }

    return out;
}

// Helper: build part cho Gemini từ uploaded file.
export function filePart(file) {
    return { fileData: { fileUri: file.uri, mimeType: file.mimeType } };
}

// Build parts array từ danh sách lectures (mix file + text).
export function lecturesToParts(lectures) {
    const parts = [];
    let textBuf = '';
    for (const lec of lectures) {
        if (lec.kind === 'file') {
            // Flush text buffer trước khi thêm file part
            if (textBuf) {
                parts.push({ text: textBuf });
                textBuf = '';
            }
            parts.push({ text: `\n--- File: ${lec.displayName} ---` });
            parts.push(filePart(lec));
        } else {
            textBuf += `\n--- File: ${lec.displayName} ---\n${lec.text}\n`;
        }
    }
    if (textBuf) parts.push({ text: textBuf });
    return parts;
}
