// Fastify server: upload files → run pipeline → stream progress (SSE) → download .docx

import 'dotenv/config';
import Fastify from 'fastify';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';

import { runPipeline } from './pipeline/index.js';
import { friendlyGeminiError } from './ai.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// Ensure runtime dirs exist (sau khi clone repo trống)
await fs.mkdir(path.join(ROOT, 'uploads'), { recursive: true });
await fs.mkdir(path.join(ROOT, 'output'), { recursive: true });

const fastify = Fastify({ logger: { level: 'info' } });

await fastify.register(multipart, {
    limits: {
        fileSize: (Number(process.env.MAX_UPLOAD_MB) || 50) * 1024 * 1024,
        files: (Number(process.env.MAX_LECTURE_FILES) || 20) + 5,
    },
});

await fastify.register(fastifyStatic, {
    root: path.join(ROOT, 'web'),
    prefix: '/',
});

// In-memory job store (single-user MVP).
// jobId → { status, events: [{ts, event}], result?: { buffer, filename } }
const jobs = new Map();

function newJobId() {
    return crypto.randomBytes(8).toString('hex');
}

// ---------------- Upload + start job ----------------
fastify.post('/api/generate', async (req, reply) => {
    const lectureBuffers = [];
    let templateFile = null;
    let problemText = null;
    let problemFile = null;
    const meta = {};

    for await (const part of req.parts()) {
        if (part.type === 'file') {
            const buffer = await part.toBuffer();
            const file = {
                buffer,
                mimeType: part.mimetype,
                originalName: part.filename,
            };
            if (part.fieldname === 'lectures') {
                lectureBuffers.push(file);
            } else if (part.fieldname === 'template') {
                templateFile = file;
            } else if (part.fieldname === 'problem') {
                problemFile = file;
            }
        } else {
            // text field
            if (part.fieldname === 'problemText') {
                problemText = part.value;
            } else if (part.fieldname.startsWith('meta.')) {
                meta[part.fieldname.slice(5)] = part.value;
            }
        }
    }

    if (lectureBuffers.length === 0) {
        return reply.code(400).send({ error: 'Cần ít nhất 1 file bài giảng' });
    }
    if (!problemText && !problemFile) {
        return reply.code(400).send({ error: 'Cần đề bài (text hoặc file)' });
    }

    const jobId = newJobId();
    const job = {
        status: 'running',
        events: [],
        result: null,
        error: null,
        createdAt: Date.now(),
    };
    jobs.set(jobId, job);

    // Run async, không await — client poll qua /events
    (async () => {
        try {
            const inputs = {
                lectureFiles: lectureBuffers,
                templateFile,
                problemFile: problemFile || (problemText ? { text: problemText } : null),
            };
            const result = await runPipeline({
                inputs,
                meta,
                onProgress: ev => {
                    job.events.push({ ts: Date.now(), ...ev });
                },
            });

            // Save .docx to output/
            const safeName = (result.problem.problemSummary || 'BTL').slice(0, 60).replace(/[\\/:*?"<>|]/g, '_');
            const filename = `BTL_${safeName}_${jobId}.docx`;
            const filepath = path.join(ROOT, 'output', filename);
            await fs.writeFile(filepath, result.docxBuffer);

            job.status = 'done';
            job.result = {
                filename,
                size: result.docxBuffer.length,
                problem: result.problem,
                downloadUrl: `/api/download/${jobId}`,
            };
            job.events.push({ ts: Date.now(), stage: 'done', status: 'done' });
        } catch (err) {
            fastify.log.error(err);
            const friendly = friendlyGeminiError(err);
            job.status = 'error';
            job.error = friendly.message;
            job.events.push({ ts: Date.now(), stage: 'error', status: 'error', message: friendly.message });
        }
    })();

    return { jobId };
});

// ---------------- Poll progress ----------------
fastify.get('/api/jobs/:id', async (req, reply) => {
    const job = jobs.get(req.params.id);
    if (!job) return reply.code(404).send({ error: 'Job not found' });
    return {
        status: job.status,
        events: job.events,
        result: job.result,
        error: job.error,
    };
});

// ---------------- Download ----------------
fastify.get('/api/download/:id', async (req, reply) => {
    const job = jobs.get(req.params.id);
    if (!job || !job.result) return reply.code(404).send({ error: 'Job chưa xong hoặc không tồn tại' });
    const filepath = path.join(ROOT, 'output', job.result.filename);
    const buffer = await fs.readFile(filepath);
    reply
        .header('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
        .header('Content-Disposition', `attachment; filename="${encodeURIComponent(job.result.filename)}"`)
        .send(buffer);
});

// ---------------- Health ----------------
fastify.get('/api/health', async () => ({ ok: true, jobs: jobs.size }));

// ---------------- Start ----------------
const port = Number(process.env.PORT) || 8002;
const host = process.env.HOST || '0.0.0.0';

const VERSION = '0.2.0-docx-via-mammoth';

try {
    await fastify.listen({ port, host });
    fastify.log.info(`========================================`);
    fastify.log.info(`BTL-Generator v${VERSION}`);
    fastify.log.info(`Routing: PDF/image → Gemini File API; DOCX → mammoth; PPTX → officeparser`);
    fastify.log.info(`Listening: http://localhost:${port}`);
    fastify.log.info(`========================================`);
} catch (err) {
    fastify.log.error(err);
    process.exit(1);
}
