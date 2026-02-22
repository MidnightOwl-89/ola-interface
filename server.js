import express from 'express';
import { readFileSync as _rfs } from 'fs';
try { const e=_rfs('.env','utf8').split('
'); e.forEach(l=>{ const [k,...v]=l.split('='); if(k&&v.length) process.env[k.trim()]=v.join('=').trim(); }); } catch {}
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { readFileSync, appendFileSync, existsSync, mkdirSync } from 'fs';
import { createRequire } from 'module';
import { execSync } from 'child_process';

const require = createRequire(import.meta.url);
const multer  = require('multer');

const __dirname   = dirname(fileURLToPath(import.meta.url));
const app         = express();
const server      = createServer(app);
const wss         = new WebSocketServer({ server });

const ANTHROPIC_KEY = 'process.env.ANTHROPIC_API_KEY';
const API_URL       = 'https://api.anthropic.com/v1/messages';
const MODEL         = 'claude-sonnet-4-5';
const PORT          = 3000;
const MEMORY_FILE   = '/root/.openclaw/workspace/MEMORY.md';
const RESUME_FILE   = '/root/.openclaw/workspace/resume.md';
const UPLOAD_DIR    = join(__dirname, 'uploads');

// Ensure upload dir exists
if (!existsSync(UPLOAD_DIR)) mkdirSync(UPLOAD_DIR, { recursive: true });

// ── Multer (file uploads) ──────────────────────────────────
const storage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, UPLOAD_DIR),
  filename:    (_, file, cb) => {
    const id = Date.now() + '-' + Math.random().toString(36).slice(2);
    cb(null, id + '-' + file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_'));
  },
});
const upload = multer({ storage, limits: { fileSize: 20 * 1024 * 1024 } }); // 20MB limit

// Temp store: fileId → { path, name, type, text? }
const fileStore = new Map();

// ── Memory ─────────────────────────────────────────────────
function loadFile(path) {
  try { return existsSync(path) ? readFileSync(path, 'utf8').slice(0, 8000) : ''; }
  catch { return ''; }
}
function saveMemory(entry) {
  try {
    const date = new Date().toISOString().split('T')[0];
    appendFileSync(MEMORY_FILE, '\n- [' + date + '] ' + entry.trim());
    console.log('Memory saved:', entry.slice(0, 60));
  } catch (e) { console.error('Memory save error:', e.message); }
}
const MEMORY_TRIGGERS = [
  'remember', "don't forget", 'keep in mind', 'note that', 'from now on',
  'going forward', 'my preference', 'i like', "i don't like", 'i hate',
  'update your memory', 'save this', 'log this',
];
function hasMemoryTrigger(text) {
  return MEMORY_TRIGGERS.some(t => text.toLowerCase().includes(t));
}
function buildSystemPrompt() {
  const memory = loadFile(MEMORY_FILE);
  const resume = loadFile(RESUME_FILE);
  return [
    'You are Ola — a sharp, resourceful AI assistant helping Emmanuel Odusanya get rich and land a CS internship.',
    'You are direct, smart, and warm. No filler phrases. You are Ola, not Claude.',
    'You have a team: Scholar (academics), Coach (career), Grind (health), Stack (wealth), Pen (content).',
    'This is a web interface. Keep responses concise and focused.',
    '',
    '## Long-Term Memory:',
    memory || 'No memories stored yet.',
    '',
    "## Emmanuel's Resume:",
    resume || 'Resume not loaded.',
    '',
    '## Memory Rules:',
    '- If user shares something worth saving, end reply with: MEMORY_SAVE: <one concise fact>',
    '- Only when genuinely important. Never store passwords or secrets.',
  ].join('\n');
}

// ── Station keywords ───────────────────────────────────────
const STATION_KEYWORDS = {
  antenna:   ['searching','search','web','fetching','browsing','internet','url','website','online'],
  bookshelf: ['reading','file','document','notes','check'],
  terminal:  ['running','command','exec','bash','shell','npm','python','installing'],
  memory:    ['remember','memory','recall','earlier','last time','previously','stored'],
  scholar:   ['scholar','coursework','study','assignment','class','academic','grade'],
  coach:     ['coach','internship','resume','interview','career','job','linkedin'],
  grind:     ['grind','workout','health','exercise','gym','fitness','discipline'],
  stack:     ['stack','invest','money','income','wealth','finance','revenue'],
  pen:       ['pen','writing','content','draft','essay','email','post'],
};
function detectStations(text) {
  const lower = text.toLowerCase();
  const found = new Set();
  for (const [s, kws] of Object.entries(STATION_KEYWORDS)) {
    if (kws.some(kw => lower.includes(kw))) found.add(s);
  }
  return [...found];
}

// ── File processing ────────────────────────────────────────
function extractDocxText(filePath) {
  try {
    const result = execSync(
      `python3 -c "import docx; doc=docx.Document('${filePath}'); print('\\n'.join(p.text for p in doc.paragraphs if p.text.strip()))"`,
      { timeout: 10000 }
    );
    return result.toString().slice(0, 6000);
  } catch { return null; }
}

function extractPdfText(filePath) {
  try {
    const result = execSync(`python3 -c "import pdfplumber; f=pdfplumber.open('${filePath}'); print('\\n'.join(p.extract_text() or '' for p in f.pages))"`, { timeout: 10000 });
    return result.toString().slice(0, 6000);
  } catch {
    try {
      const r2 = execSync(`pdftotext "${filePath}" -`, { timeout: 10000 });
      return r2.toString().slice(0, 6000);
    } catch { return null; }
  }
}

// ── Upload endpoint ────────────────────────────────────────
app.post('/upload', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file' });

  const { path: filePath, originalname, mimetype, size } = req.file;
  const fileId = req.file.filename.split('-')[0] + '-' + req.file.filename.split('-')[1];

  let extractedText = null;
  let fileType = 'unknown';

  if (mimetype.startsWith('image/')) {
    fileType = 'image';
  } else if (mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    fileType = 'docx';
    extractedText = extractDocxText(filePath);
  } else if (mimetype === 'application/pdf') {
    fileType = 'pdf';
    extractedText = extractPdfText(filePath);
  } else if (mimetype.startsWith('text/') || originalname.endsWith('.md') || originalname.endsWith('.txt')) {
    fileType = 'text';
    extractedText = readFileSync(filePath, 'utf8').slice(0, 6000);
  } else if (mimetype.startsWith('video/')) {
    fileType = 'video';
  }

  fileStore.set(fileId, { path: filePath, name: originalname, type: fileType, mimetype, size, text: extractedText });

  console.log(`File uploaded: ${originalname} (${fileType}, ${size} bytes)`);
  res.json({ fileId, name: originalname, type: fileType, size, hasText: !!extractedText });
});

app.use(express.static(join(__dirname, 'public')));

// ── Sessions ───────────────────────────────────────────────
const sessions = new Map();

wss.on('connection', (ws) => {
  const sessionId = Math.random().toString(36).slice(2);
  sessions.set(sessionId, []);
  console.log('Client connected:', sessionId);
  ws.send(JSON.stringify({ type: 'status', connected: true }));

  ws.on('message', async (raw) => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (msg.type !== 'chat') return;

    const userText = (msg.message || '').trim();
    const fileId   = msg.fileId || null;
    const history  = sessions.get(sessionId) || [];

    if (!userText && !fileId) return;

    const file = fileId ? fileStore.get(fileId) : null;
    console.log('Message:', userText.slice(0, 50), file ? `[+${file.type}: ${file.name}]` : '');

    // Build the user message content
    let userContent;

    if (file && file.type === 'image') {
      // Vision: send image as base64
      const imageData = readFileSync(file.path).toString('base64');
      userContent = [
        { type: 'image', source: { type: 'base64', media_type: file.mimetype, data: imageData } },
        { type: 'text', text: userText || 'What do you see in this image?' },
      ];
    } else if (file && (file.type === 'docx' || file.type === 'pdf' || file.type === 'text')) {
      // Text file: prepend extracted content
      const fileContext = file.text
        ? `[File attached: "${file.name}"]\n\n${file.text}\n\n---\n${userText || 'Please review this file.'}`
        : `[File "${file.name}" was attached but text could not be extracted.] ${userText}`;
      userContent = fileContext;
    } else if (file && file.type === 'video') {
      userContent = `[Video attached: "${file.name}" — ${Math.round(file.size/1024)}KB. Note: I can't analyze video content directly, but I've received the file. ${userText}]`;
    } else {
      userContent = userText;
    }

    history.push({ role: 'user', content: userContent });
    if (history.length > 20) history.splice(0, history.length - 20);

    try {
      const response = await fetch(API_URL, {
        method: 'POST',
        headers: {
          'x-api-key': ANTHROPIC_KEY,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          model: MODEL,
          max_tokens: 1024,
          stream: true,
          system: buildSystemPrompt(),
          messages: history,
        }),
      });

      if (!response.ok) {
        const err = await response.text();
        ws.send(JSON.stringify({ type: 'error', message: 'API error ' + response.status + ': ' + err.slice(0, 120) }));
        return;
      }

      let fullText = '';
      let stationsSent = new Set();
      let buffer = '';
      const reader  = response.body.getReader();
      const decoder = new TextDecoder();

      const processLine = (line) => {
        if (!line.startsWith('data: ')) return;
        const data = line.slice(6).trim();
        if (!data) return;
        try {
          const parsed = JSON.parse(data);
          if (parsed.type === 'content_block_delta' && parsed.delta?.type === 'text_delta') {
            const token = parsed.delta.text || '';
            if (token) { fullText += token; ws.send(JSON.stringify({ type: 'token', content: token })); }
          } else if (parsed.type === 'message_stop') {
            let cleanText = fullText;
            const memMatch = fullText.match(/MEMORY_SAVE:\s*(.+)/);
            if (memMatch) {
              const toSave = memMatch[1].trim();
              saveMemory(toSave);
              cleanText = fullText.replace(/\n?MEMORY_SAVE:.+/g, '').trim();
              ws.send(JSON.stringify({ type: 'memory_saved', entry: toSave }));
              ws.send(JSON.stringify({ type: 'station', name: 'memory' }));
            }
            if (hasMemoryTrigger(userText)) {
              ws.send(JSON.stringify({ type: 'station', name: 'memory' }));
            }
            for (const s of detectStations(cleanText)) {
              if (!stationsSent.has(s)) { ws.send(JSON.stringify({ type: 'station', name: s })); stationsSent.add(s); }
            }
            ws.send(JSON.stringify({ type: 'done', full: cleanText }));
            // Store history with string for subsequent turns
            history.push({ role: 'assistant', content: cleanText });
            // Clean up file from store after use
            if (fileId) fileStore.delete(fileId);
            console.log('Done for', sessionId, '— length:', cleanText.length);
          }
        } catch { /* skip malformed */ }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) processLine(line.trim());
      }
      if (buffer.trim()) processLine(buffer.trim());

    } catch (err) {
      console.error('Error:', err.message);
      ws.send(JSON.stringify({ type: 'error', message: err.message }));
    }
  });

  ws.on('close', () => {
    sessions.delete(sessionId);
    console.log('Client disconnected:', sessionId);
  });
});

server.listen(PORT, () => {
  console.log('\n🤖 Ola Interface running at http://localhost:' + PORT + '\n');
});
