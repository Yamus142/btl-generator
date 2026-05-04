const form = document.getElementById('form');
const lecturesInput = document.getElementById('lectures');
const lecturesList = document.getElementById('lecturesList');
const submitBtn = document.getElementById('submitBtn');
const progressEl = document.getElementById('progress');
const eventsEl = document.getElementById('events');
const resultEl = document.getElementById('result');
const errorEl = document.getElementById('error');

lecturesInput.addEventListener('change', () => {
    lecturesList.innerHTML = '';
    Array.from(lecturesInput.files).forEach(f => {
        const div = document.createElement('div');
        div.className = 'file';
        div.textContent = `${f.name} (${(f.size / 1024 / 1024).toFixed(1)} MB)`;
        lecturesList.appendChild(div);
    });
});

const STAGE_LABEL = {
    extract: 'Đọc bài giảng',
    understand: 'Phân tích đề + outline',
    code: 'Sinh code minh hoạ',
    write: 'Viết section',
    render: 'Render .docx',
    done: 'Hoàn thành',
    error: 'Lỗi',
};

const SECTION_LABEL = {
    intro: 'Lời mở đầu',
    theory: 'Cơ sở lý thuyết',
    analysis: 'Phân tích & thiết kế',
    implementation: 'Cài đặt',
    results: 'Kết quả thử nghiệm',
    conclusion: 'Kết luận',
    references: 'Tài liệu tham khảo',
};

function renderEvent(ev) {
    const li = document.createElement('li');
    li.className = ev.status || '';
    const stageText = STAGE_LABEL[ev.stage] || ev.stage;
    const sectionText = ev.section ? ` — ${SECTION_LABEL[ev.section] || ev.section}` : '';
    const stageSpan = document.createElement('span');
    stageSpan.className = 'stage';
    stageSpan.textContent = `${stageText}${sectionText}`;

    let detail = '';
    if (ev.status === 'start') detail = 'đang chạy…';
    else if (ev.status === 'done') {
        if (ev.count) detail = `${ev.count} file`;
        else if (ev.length) detail = `${ev.length} ký tự`;
        else if (ev.bytes) detail = `${(ev.bytes / 1024).toFixed(0)} KB`;
        else if (ev.outline) detail = ev.outline.length + ' section';
        else detail = 'xong';
    } else if (ev.status === 'error') detail = ev.message || 'lỗi';

    const detailSpan = document.createElement('span');
    detailSpan.className = 'detail';
    detailSpan.textContent = detail;

    li.appendChild(stageSpan);
    li.appendChild(detailSpan);
    return li;
}

async function pollJob(jobId) {
    let lastSeen = 0;
    while (true) {
        const resp = await fetch(`/api/jobs/${jobId}`);
        const data = await resp.json();

        // render new events
        for (let i = lastSeen; i < data.events.length; i++) {
            eventsEl.appendChild(renderEvent(data.events[i]));
        }
        lastSeen = data.events.length;

        if (data.status === 'done') return data;
        if (data.status === 'error') throw new Error(data.error);
        await new Promise(r => setTimeout(r, 1000));
    }
}

form.addEventListener('submit', async e => {
    e.preventDefault();
    submitBtn.disabled = true;
    submitBtn.textContent = 'Đang xử lý…';
    progressEl.classList.remove('hidden');
    resultEl.classList.add('hidden');
    errorEl.classList.add('hidden');
    eventsEl.innerHTML = '';

    try {
        const fd = new FormData(form);
        const resp = await fetch('/api/generate', { method: 'POST', body: fd });
        if (!resp.ok) {
            const err = await resp.json().catch(() => ({ error: 'Lỗi server' }));
            throw new Error(err.error || 'Lỗi khi tạo job');
        }
        const { jobId } = await resp.json();

        const result = await pollJob(jobId);

        document.getElementById('resultSummary').textContent =
            `Đề: ${result.result.problem.problemSummary} — File: ${result.result.filename} (${(result.result.size / 1024).toFixed(0)} KB)`;
        const link = document.getElementById('downloadLink');
        link.href = result.result.downloadUrl;
        link.textContent = `Tải về ${result.result.filename}`;
        resultEl.classList.remove('hidden');
    } catch (err) {
        document.getElementById('errorMsg').textContent = err.message || String(err);
        errorEl.classList.remove('hidden');
    } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Tạo bài tập lớn';
    }
});
