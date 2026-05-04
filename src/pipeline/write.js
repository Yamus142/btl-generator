// Stage 3: Viết từng section bằng Gemini Pro với long-context (toàn bộ bài giảng).

import { generateText, modelWrite } from '../ai.js';
import { filePart, lecturesToParts } from './extract.js';
import { SECTION_PROMPTS } from '../prompts/sections.js';

// Build base parts: bài giảng + đề (luôn gửi kèm để bám sát).
function basePartsRefs(extracted) {
    const parts = [{ text: '=== BÀI GIẢNG (tham chiếu) ===' }];
    parts.push(...lecturesToParts(extracted.lectures));

    if (extracted.problemText) {
        parts.push({ text: `\n=== ĐỀ BÀI ===\n${extracted.problemText}` });
    } else if (extracted.problemFile) {
        parts.push({ text: '\n=== ĐỀ BÀI ===' });
        parts.push(filePart(extracted.problemFile));
    }
    return parts;
}

export async function writeSection({ key, context, extracted, onProgress }) {
    const def = SECTION_PROMPTS[key];
    if (!def) throw new Error(`Unknown section key: ${key}`);
    if (def.skipForBody) return null;
    if (!def.userPrompt) throw new Error(`Section ${key} chưa có userPrompt`);

    const userText = def.userPrompt(context);
    const parts = [
        ...basePartsRefs(extracted),
        { text: '\n=== YÊU CẦU SECTION ===\n' + userText },
    ];

    onProgress?.({ stage: 'write', section: key, status: 'start' });

    const { text, finishReason } = await generateText({
        model: modelWrite(),
        system: def.system,
        parts,
        temperature: 0.55,
        maxOutputTokens: 4000,
    });

    if (!text) {
        throw new Error(`Section ${key} không có nội dung trả về (finishReason=${finishReason})`);
    }

    onProgress?.({ stage: 'write', section: key, status: 'done', length: text.length });
    return text;
}

// Viết tuần tự để giữ nhất quán giữa các section (section sau có thể tham chiếu trước).
export async function writeAllSections({ outline, problem, extracted, codeContext, onProgress }) {
    const sections = {};

    for (const item of outline) {
        const { key, heading, level, notes } = item;
        if (!SECTION_PROMPTS[key] || SECTION_PROMPTS[key].skipForBody) continue;

        const context = {
            problemSummary: problem.problemSummary,
            language: problem.language,
            topics: problem.topics,
            lectureNames: extracted.lectures.map(l => l.displayName),
            codeContext,
            testCases: null, // có thể fill sau từ test runner
            notes,
        };

        const text = await writeSection({ key, context, extracted, onProgress });
        sections[key] = { heading, level, text };
    }

    return sections;
}
