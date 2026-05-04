// Stage 2: Hiểu đề + parse template → outline có heading khớp template.

import { generateJSON, modelFast } from '../ai.js';
import { filePart, lecturesToParts } from './extract.js';
import { UNDERSTAND_PROMPT } from '../prompts/sections.js';

export async function understandProblem({ extracted }) {
    const parts = [];

    // Đề bài
    if (extracted.problemText) {
        parts.push({ text: `=== ĐỀ BÀI ===\n${extracted.problemText}` });
    } else if (extracted.problemFile) {
        parts.push({ text: '=== ĐỀ BÀI (file) ===' });
        parts.push(filePart(extracted.problemFile));
    } else {
        throw new Error('Thiếu đề bài');
    }

    // Template (đã extract ra text bằng mammoth)
    if (extracted.templateText) {
        parts.push({ text: `\n=== TEMPLATE BÁO CÁO ===\n${extracted.templateText}` });
    }

    // Bài giảng (mix file + text)
    parts.push({ text: '\n=== BÀI GIẢNG ===' });
    parts.push(...lecturesToParts(extracted.lectures));

    parts.push({
        text:
            '\n=== NHIỆM VỤ ===\n' +
            'Phân tích đề bài, đối chiếu với template báo cáo và nội dung bài giảng. ' +
            'Output JSON theo schema đã yêu cầu trong system instruction. ' +
            'Output JSON thuần, không markdown fence.',
    });

    const result = await generateJSON({
        model: modelFast(),
        system: UNDERSTAND_PROMPT.system,
        parts,
        temperature: 0.2,
    });

    // Sanity check
    if (!result.problemSummary || !Array.isArray(result.outline)) {
        throw new Error('Outline trả về không hợp lệ: ' + JSON.stringify(result).slice(0, 200));
    }

    // Default values
    if (!result.language) result.language = 'Java';
    if (!Array.isArray(result.topics)) result.topics = [];

    return result;
}
