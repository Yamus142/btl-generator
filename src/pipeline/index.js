// Orchestrator: chạy toàn bộ pipeline và emit progress events.

import { extractAll } from './extract.js';
import { understandProblem } from './understand.js';
import { writeAllSections } from './write.js';
import { generateCode } from './code.js';
import { renderDocx } from './render.js';
import { deleteFile } from '../ai.js';

export async function runPipeline({ inputs, meta, onProgress = () => {} }) {
    const cleanup = [];
    try {
        // Stage 1
        onProgress({ stage: 'extract', status: 'start' });
        const extracted = await extractAll(inputs);
        cleanup.push(...extracted.uploadedNames);
        onProgress({ stage: 'extract', status: 'done', count: extracted.lectures.length });

        // Stage 2
        onProgress({ stage: 'understand', status: 'start' });
        const problem = await understandProblem({ extracted });
        onProgress({
            stage: 'understand', status: 'done',
            outline: problem.outline.map(o => o.key),
            language: problem.language,
            topics: problem.topics,
        });

        // Stage 4 (code) chạy trước Stage 3 để section "Cài đặt" có context code.
        onProgress({ stage: 'code', status: 'start' });
        const code = await generateCode({ problem, extracted, onProgress });

        // Stage 3
        const sections = await writeAllSections({
            outline: problem.outline,
            problem,
            extracted,
            codeContext: code,
            onProgress,
        });

        // Stage 5
        onProgress({ stage: 'render', status: 'start' });
        const docxBuffer = await renderDocx({
            outline: problem.outline,
            sections,
            code,
            problem,
            meta,
            templateBuffer: inputs.templateFile?.buffer,
        });
        onProgress({ stage: 'render', status: 'done', bytes: docxBuffer.length });

        return {
            docxBuffer,
            problem,
            sections,
            code,
        };
    } finally {
        // Cleanup uploaded files (best-effort)
        await Promise.all(cleanup.map(name => deleteFile(name).catch(() => {})));
    }
}
