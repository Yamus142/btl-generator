# BTL Generator

Sinh viên CNTT đưa **bài giảng + cấu trúc báo cáo + đề bài** → output **bài tập lớn .docx đúng format**.

Backend Node.js + Fastify, AI Gemini 2.5 (long context, không cần RAG).

## Cài đặt

```bash
cd D:\agents\Projects\BTL-Generator
npm install
```

`.env` đã có sẵn key Gemini dùng chung với AgentUniversity. Nếu muốn đổi, chỉnh:

```env
GEMINI_API_KEY=...
GEMINI_MODEL_WRITE=gemini-2.5-pro
GEMINI_MODEL_FAST=gemini-2.5-flash
PORT=8002
```

## Chạy

```bash
npm start
```

Mở http://localhost:8002 → upload → sinh BTL.

## Pipeline

```
[Bài giảng PDF/PPTX/DOCX] ──┐
[Template báo cáo .docx]   ──┼──► Gemini File API
[Đề bài text/file]         ──┘            │
                                          ▼
            ┌─── Stage 2: Hiểu đề + outline (gemini-flash, JSON)
            │
            ├─── Stage 4: Sinh code Java/C++/Python (gemini-pro)
            │
            ├─── Stage 3: Viết từng section bám sát bài giảng (gemini-pro)
            │       - Lời mở đầu, Cơ sở lý thuyết, Phân tích/Thiết kế,
            │         Cài đặt, Kết quả, Kết luận, Tài liệu tham khảo
            │
            └─── Stage 5: Render .docx (cover + heading + tables + code)
```

## Cấu trúc

```
BTL-Generator/
├── src/
│   ├── ai.js                  # Gemini wrapper (upload, generate, JSON)
│   ├── server.js              # Fastify + multipart + static
│   ├── pipeline/
│   │   ├── index.js           # Orchestrator
│   │   ├── extract.js         # Upload files → Gemini File API
│   │   ├── understand.js      # Phân tích đề → outline JSON
│   │   ├── write.js           # Viết từng section
│   │   ├── code.js            # Sinh code minh hoạ
│   │   └── render.js          # Build .docx
│   └── prompts/
│       └── sections.js        # Template prompts cho từng section
├── web/
│   ├── index.html             # Upload form
│   ├── app.js                 # Frontend logic
│   └── style.css
├── samples/                   # (đặt sample test ở đây)
├── uploads/                   # tạm — không commit
├── output/                    # .docx đã sinh — không commit
└── .env                       # GEMINI_API_KEY (KHÔNG commit)
```

## API endpoints

- `POST /api/generate` — multipart: `lectures` (multi), `template`, `problem` hoặc `problemText`, `meta.*` → `{ jobId }`
- `GET /api/jobs/:id` — poll progress: `{ status, events, result, error }`
- `GET /api/download/:id` — tải về .docx

## Giới hạn MVP hiện tại

- Single-user, in-memory job store (restart server → mất job).
- Render .docx dùng style mặc định (Times New Roman 13, heading bold) — chưa parse exact style từ template (best-effort: detect Calibri).
- Code sinh ra là 1 file đơn (không multi-file project).
- Chưa có auth, chưa có lịch sử.

## Phase 2 (tương lai)

- Multi-user + lưu lịch sử.
- Edit/regenerate từng section riêng.
- Parse template chính xác hơn (copy header/footer/page numbering).
- Test runner thật (chạy code Java/C++ trong sandbox và dán Actual vào bảng test).

## Style guide (cho prompt)

Tất cả section prompt thừa hưởng `SYSTEM_BASE` ở [src/prompts/sections.js](src/prompts/sections.js):

- Vai trò sinh viên CNTT năm 2-3.
- Chỉ dùng kiến thức từ bài giảng đã upload.
- Tránh cụm AI-detect: "Hơn nữa", "Bên cạnh đó", "Tóm lại", "Nhìn chung".
- Không emoji, không markdown decorative.
- Không heading markdown — heading sẽ áp từ template.

## Reference

Pattern Gemini wrapper port từ [AgentUniversity/server-nodejs/src/ai.js](../../AgentUniversity/server-nodejs/src/ai.js).
