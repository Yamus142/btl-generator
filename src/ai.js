// Gemini wrapper cho BTL-Generator.
// Port pattern từ AgentUniversity (server-nodejs/src/ai.js).
//
// 3 capabilities chính:
//   - uploadFile(buffer, mimeType, displayName) → Gemini File API (cho PDF/PPTX/DOCX/ảnh)
//   - generateText({ model, system, parts, temperature }) → wrapper sinh text
//   - friendlyGeminiError(err) → format lỗi tiếng Việt cho UI

import { GoogleGenAI } from '@google/genai';

function getClient() {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error('GEMINI_API_KEY is not set in environment');
    return new GoogleGenAI({ apiKey: key });
}

export function modelWrite() {
    return process.env.GEMINI_MODEL_WRITE || 'gemini-2.5-pro';
}
export function modelFast() {
    return process.env.GEMINI_MODEL_FAST || 'gemini-2.5-flash';
}

// ---------- File API ----------
// Upload file để dùng làm reference trong nhiều prompt sau (avoid re-upload).
// Trả về file object có .uri, .mimeType — dùng làm part trong contents.
export async function uploadFile(buffer, mimeType, displayName) {
    const client = getClient();
    const blob = new Blob([buffer], { type: mimeType });
    const file = await client.files.upload({
        file: blob,
        config: { displayName, mimeType },
    });
    // Đợi file ACTIVE (PDF/PPTX cần process)
    let fresh = file;
    for (let i = 0; i < 30 && fresh.state !== 'ACTIVE'; i++) {
        await new Promise(r => setTimeout(r, 1000));
        fresh = await client.files.get({ name: fresh.name });
        if (fresh.state === 'FAILED') {
            throw new Error(`Gemini không xử lý được file "${displayName}"`);
        }
    }
    if (fresh.state !== 'ACTIVE') {
        throw new Error(`File "${displayName}" timeout chờ Gemini xử lý`);
    }
    return fresh;
}

export async function deleteFile(fileName) {
    const client = getClient();
    try {
        await client.files.delete({ name: fileName });
    } catch (e) {
        // best-effort cleanup
        console.warn(`[ai] cleanup file ${fileName}:`, e?.message);
    }
}

// ---------- Generate ----------
// parts: array of { text } | { fileData: { fileUri, mimeType } }
// Trả về { text, finishReason, usage }
export async function generateText({ model, system, parts, temperature = 0.4, maxOutputTokens = 8000, thinkingBudget }) {
    const client = getClient();
    const config = {
        systemInstruction: system,
        temperature,
        maxOutputTokens,
    };
    if (typeof thinkingBudget === 'number') {
        config.thinkingConfig = { thinkingBudget };
    }
    const resp = await client.models.generateContent({
        model: model || modelWrite(),
        contents: [{ role: 'user', parts }],
        config,
    });
    const text = (resp.text || '').trim();
    return {
        text,
        finishReason: resp.candidates?.[0]?.finishReason,
        usage: resp.usageMetadata,
    };
}

// JSON-mode generate: ép Gemini trả về JSON object hợp lệ.
export async function generateJSON({ model, system, parts, schema, temperature = 0.2 }) {
    const client = getClient();
    const config = {
        systemInstruction: system,
        temperature,
        maxOutputTokens: 8000,
        responseMimeType: 'application/json',
    };
    if (schema) config.responseSchema = schema;
    const resp = await client.models.generateContent({
        model: model || modelFast(),
        contents: [{ role: 'user', parts }],
        config,
    });
    const text = (resp.text || '').trim();
    try {
        return JSON.parse(text);
    } catch {
        // fallback: tìm JSON object đầu tiên trong text
        const m = text.match(/\{[\s\S]*\}/);
        if (m) return JSON.parse(m[0]);
        throw new Error('Gemini không trả về JSON hợp lệ: ' + text.slice(0, 200));
    }
}

// ---------- Error mapping ----------
export function friendlyGeminiError(err) {
    const s = String(err?.message || err || '');
    if (/429|RESOURCE_EXHAUSTED|quota/i.test(s)) {
        const retry = s.match(/retryDelay":"(\d+s?)/)?.[1];
        return {
            code: 429,
            message: `Đã vượt hạn mức Gemini hôm nay. ${retry ? `Thử lại sau ${retry}.` : 'Thử lại vào mai hoặc upgrade paid tier.'}`,
        };
    }
    if (/API_KEY/i.test(s)) {
        return { code: 503, message: 'Chưa cấu hình GEMINI_API_KEY trong .env' };
    }
    if (/timeout|ETIMEDOUT/i.test(s)) {
        return { code: 504, message: 'AI đang chậm — thử lại sau vài giây.' };
    }
    if (/network|ENOTFOUND|ECONNREFUSED/i.test(s)) {
        return { code: 502, message: 'Không kết nối được Gemini. Kiểm tra mạng.' };
    }
    return { code: 500, message: 'Lỗi AI: ' + s.slice(0, 200) };
}
