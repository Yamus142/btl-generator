// Stage 4: Sinh code minh hoạ chạy được (Java/C++/Python).

import { generateText, modelWrite } from '../ai.js';
import { filePart, lecturesToParts } from './extract.js';
import { CODE_PROMPT } from '../prompts/sections.js';

export async function generateCode({ problem, extracted, onProgress }) {
    const parts = [{ text: '=== BÀI GIẢNG (tham chiếu) ===' }];
    parts.push(...lecturesToParts(extracted.lectures));

    if (extracted.problemText) {
        parts.push({ text: `\n=== ĐỀ BÀI ===\n${extracted.problemText}` });
    } else if (extracted.problemFile) {
        parts.push({ text: '\n=== ĐỀ BÀI ===' });
        parts.push(filePart(extracted.problemFile));
    }

    parts.push({
        text: '\n=== YÊU CẦU ===\n' + CODE_PROMPT.userPrompt({
            problemSummary: problem.problemSummary,
            language: problem.language,
        }),
    });

    onProgress?.({ stage: 'code', status: 'start' });

    const { text } = await generateText({
        model: modelWrite(),
        system: CODE_PROMPT.system,
        parts,
        temperature: 0.4,
        maxOutputTokens: 6000,
    });

    // Strip code fence nếu Gemini lỡ thêm
    const cleaned = stripCodeFence(text);

    onProgress?.({ stage: 'code', status: 'done', length: cleaned.length });
    return cleaned;
}

function stripCodeFence(text) {
    let t = (text || '').trim();
    // ```java\n...\n```  hoặc ```\n...\n```
    const m = t.match(/^```\w*\n([\s\S]*?)\n```\s*$/);
    if (m) return m[1].trim();
    // ```java\n... (no closing)
    t = t.replace(/^```\w*\n/, '').replace(/\n```\s*$/, '');
    return t.trim();
}
