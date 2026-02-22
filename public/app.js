// ============================================================
//  OLA INTERFACE — GTA Movement System
// ============================================================

const WS_URL = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`;

// ── DOM ────────────────────────────────────────────────────
const $ = id => document.getElementById(id);
const msgs       = $('messages');
const chatInput  = $('chat-input');
const sendBtn    = $('send-btn');
const olaChar    = $('ola-char');
const plumbob    = olaChar.querySelector('.plumbob');
const speechBub  = $('speech-bubble');
const speechText = $('speech-text');
const thoughtDots= $('thought-dots');
const actFeed    = $('activity-feed');
const hudAction  = $('hud-action');
const olaLoc     = $('ola-location');
const moodIcon   = $('mood-icon');
const moodText   = $('mood-text');
const pathCanvas = $('path-canvas');
const statusDot  = $('status-dot');
const statusLbl  = $('status-label');
const minimapCanvas = $('minimap-canvas');
const world      = $('world');

// ── Station definitions (% of world size) ─────────────────
const STATIONS = {
  command:   { px: 0.46, py: 0.42, label: 'Command Center', speech: '⚡ Ready for orders…' },
  memory:    { px: 0.14, py: 0.40, label: 'Memory Palace',  speech: '🧠 Accessing memory…' },
  antenna:   { px: 0.46, py: 0.10, label: 'Web Intel',      speech: '📡 Scanning the web…' },
  terminal:  { px: 0.46, py: 0.74, label: 'Terminal',       speech: '💻 Running command…' },
  bookshelf: { px: 0.28, py: 0.16, label: 'Files',          speech: '📖 Reading files…' },
  scholar:   { px: 0.16, py: 0.12, label: "Scholar's Zone", speech: '📚 Scholar, on it!' },
  coach:     { px: 0.74, py: 0.12, label: "Coach's Office", speech: '🎯 Coach, move!' },
  grind:     { px: 0.14, py: 0.70, label: "Grind's Gym",    speech: '💪 Grind, get up!' },
  stack:     { px: 0.74, py: 0.70, label: "Stack's Floor",  speech: '💹 Stack, run it!' },
  pen:       { px: 0.82, py: 0.40, label: "Pen's Studio",   speech: '✍️ Pen, write this!' },
};

// ── Character state ────────────────────────────────────────
let charPos    = { px: 0.46, py: 0.42 }; // current %
let targetPos  = null;
let currentStation = 'command';
let isMoving   = false;
let moveTimeout = null;
let speechTimeout = null;
let ws;
let streamBubble = null;

// Path trail points
let pathTrail = [];

// ── Resize observer for world size ─────────────────────────
let worldW = 0, worldH = 0;
function updateWorldSize() {
  const r = world.getBoundingClientRect();
  worldW = r.width; worldH = r.height;
  pathCanvas.width  = worldW;
  pathCanvas.height = worldH;
  // Reposition character
  positionChar(charPos.px, charPos.py, false);
}
const ro = new ResizeObserver(updateWorldSize);
ro.observe(world);

// ── Position character immediately (no transition) ─────────
function positionChar(px, py, animate = true) {
  const x = px * worldW;
  const y = py * worldH;
  if (animate) {
    olaChar.style.transition = 'left 0.8s linear, top 0.8s linear';
  } else {
    olaChar.style.transition = 'none';
  }
  olaChar.style.left = x + 'px';
  olaChar.style.top  = y + 'px';
}

// ── Move to station ────────────────────────────────────────
function moveToStation(name) {
  const station = STATIONS[name];
  if (!station) return;
  if (currentStation === name && !isMoving) {
    // Already here — just do interaction
    doInteraction(name);
    return;
  }

  // Deactivate old station
  deactivateAllStations();

  isMoving = true;
  olaChar.classList.remove('idle', 'working', 'celebrate');
  olaChar.classList.add('walking');
  plumbob.classList.add('active');

  // Calculate direction & face it
  const dx = station.px - charPos.px;
  const dy = station.py - charPos.py;
  const dist = Math.sqrt(dx*dx + dy*dy);
  const duration = Math.max(0.6, dist * 3.5); // speed based on distance

  // Flip character based on horizontal movement
  const olaS = $('ola-svg');
  if (dx < -0.05) olaS.style.transform = 'scaleX(-1)';
  else if (dx > 0.05) olaS.style.transform = 'scaleX(1)';

  // Add to path trail
  pathTrail.push({ x: charPos.px * worldW, y: charPos.py * worldH });

  // Move
  charPos = { px: station.px, py: station.py };
  olaChar.style.transition = `left ${duration}s linear, top ${duration}s linear`;
  olaChar.style.left = station.px * worldW + 'px';
  olaChar.style.top  = station.py * worldH + 'px';

  // Add destination to trail
  setTimeout(() => {
    pathTrail.push({ x: station.px * worldW, y: station.py * worldH });
    drawTrail();
    // Trim trail
    if (pathTrail.length > 20) pathTrail = pathTrail.slice(-20);
  }, duration * 1000 * 0.5);

  // On arrival
  clearTimeout(moveTimeout);
  moveTimeout = setTimeout(() => {
    isMoving = false;
    currentStation = name;
    olaChar.classList.remove('walking');
    olaChar.classList.add('working');
    olaLoc.textContent = station.label;
    hudAction.textContent = station.speech.replace(/[^\x20-\x7E]/g, '').trim() || station.label;
    activateStation(name);
    doInteraction(name);
    updateMinimap();
  }, duration * 1000 + 100);
}

// ── Station activation ─────────────────────────────────────
function activateStation(name) {
  deactivateAllStations();
  const el = $('st-' + name);
  if (el) el.classList.add('active');
}
function deactivateAllStations() {
  document.querySelectorAll('.station').forEach(s => s.classList.remove('active'));
}

// ── Interaction at station ─────────────────────────────────
const INTERACTION_DURATION = 4000;
function doInteraction(name) {
  const station = STATIONS[name];
  showSpeech(station.speech);

  // Wake agent if agent station
  const agentStations = ['scholar','coach','grind','stack','pen'];
  if (agentStations.includes(name)) {
    wakeAgent(name);
    setTimeout(() => sleepAgent(name), INTERACTION_DURATION);
  }

  // Return to command after interaction (if not command)
  if (name !== 'command') {
    clearTimeout(speechTimeout);
    speechTimeout = setTimeout(() => {
      hideSpeech();
      if (!isMoving) returnToCommand();
    }, INTERACTION_DURATION);
  }
}

function returnToCommand() {
  if (currentStation === 'command') return;
  olaChar.classList.remove('working');
  moveToStation('command');
}

// ── Speech bubble ──────────────────────────────────────────
function showSpeech(text) {
  speechText.textContent = text;
  speechBub.classList.remove('hidden');
  thoughtDots.classList.add('hidden');
}
function hideSpeech() {
  speechBub.classList.add('hidden');
}
function showThinking() {
  speechBub.classList.add('hidden');
  thoughtDots.classList.remove('hidden');
}
function hideThinking() {
  thoughtDots.classList.add('hidden');
}

// ── Path trail (canvas) ────────────────────────────────────
function drawTrail() {
  const ctx = pathCanvas.getContext('2d');
  ctx.clearRect(0, 0, worldW, worldH);
  if (pathTrail.length < 2) return;

  ctx.beginPath();
  ctx.moveTo(pathTrail[0].x, pathTrail[0].y);
  for (let i = 1; i < pathTrail.length; i++) {
    ctx.lineTo(pathTrail[i].x, pathTrail[i].y);
  }
  ctx.strokeStyle = 'rgba(245, 197, 24, 0.25)';
  ctx.lineWidth = 2;
  ctx.setLineDash([4, 8]);
  ctx.stroke();

  // Fade trail over time
  setTimeout(() => {
    if (pathTrail.length > 0) {
      pathTrail.shift();
      drawTrail();
    } else {
      ctx.clearRect(0, 0, worldW, worldH);
    }
  }, 800);
}

// ── Minimap ────────────────────────────────────────────────
function updateMinimap() {
  const ctx = minimapCanvas.getContext('2d');
  const w = minimapCanvas.width, h = minimapCanvas.height;
  ctx.clearRect(0, 0, w, h);

  // Background
  ctx.fillStyle = '#080a0f';
  ctx.fillRect(0, 0, w, h);

  // Grid
  ctx.strokeStyle = '#1a2035';
  ctx.lineWidth = 0.5;
  for (let x = 0; x < w; x += 14) { ctx.beginPath(); ctx.moveTo(x,0); ctx.lineTo(x,h); ctx.stroke(); }
  for (let y = 0; y < h; y += 14) { ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(w,y); ctx.stroke(); }

  // Stations
  const colors = { command:'#f5c518', memory:'#c084fc', antenna:'#4fc3f7', terminal:'#4ade80',
    bookshelf:'#f59e0b', scholar:'#26c6da', coach:'#4fc3f7', grind:'#4ade80', stack:'#fbbf24', pen:'#c084fc' };
  Object.entries(STATIONS).forEach(([name, st]) => {
    const x = st.px * w, y = st.py * h;
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI*2);
    ctx.fillStyle = colors[name] || '#666';
    ctx.fill();
  });

  // Ola position
  const cx = charPos.px * w, cy = charPos.py * h;
  ctx.beginPath();
  ctx.arc(cx, cy, 5, 0, Math.PI*2);
  ctx.fillStyle = '#f5c518';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, 8, 0, Math.PI*2);
  ctx.strokeStyle = 'rgba(245,197,24,0.4)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

// ── Mood ───────────────────────────────────────────────────
const MOODS = {
  confident: ['😎', 'Confident'],
  focused:   ['🎯', 'Focused'],
  excited:   ['✨', 'Excited'],
  thinking:  ['💭', 'Thinking'],
};
function setMood(key) {
  const [icon, label] = MOODS[key] || MOODS.confident;
  moodIcon.textContent = icon;
  moodText.textContent = label;
}

// ── Agent card wake/sleep ──────────────────────────────────
function wakeAgent(name) {
  const card = $('acard-' + name);
  const status = $('astatus-' + name);
  if (card) card.classList.add('working');
  if (status) status.textContent = '● Working';
  addActivity(`→ ${name.charAt(0).toUpperCase() + name.slice(1)} is on it`);
}
function sleepAgent(name) {
  const card = $('acard-' + name);
  const status = $('astatus-' + name);
  if (card) card.classList.remove('working');
  if (status) status.textContent = '○ Idle';
}

// ── Activity log ───────────────────────────────────────────
function addActivity(text) {
  const el = document.createElement('div');
  el.className = 'act-item';
  el.textContent = text;
  actFeed.appendChild(el);
  actFeed.scrollTop = actFeed.scrollHeight;
  while (actFeed.children.length > 25) actFeed.removeChild(actFeed.firstChild);
}

// ── Messages ───────────────────────────────────────────────
function renderMarkdown(text) {
  if (typeof marked !== 'undefined') {
    return marked.parse(text, { breaks: true, gfm: true });
  }
  // Fallback: basic inline formatting
  return text
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`(.+?)`/g, '<code>$1</code>')
    .replace(/\n/g, '<br>');
}

function createMsg(who, text) {
  const wrap = document.createElement('div');
  wrap.className = `message ${who}`;
  const who2 = document.createElement('div');
  who2.className = 'msg-who';
  who2.textContent = who === 'ola' ? 'Ola' : 'You';
  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';
  if (who === 'ola' && text) {
    bubble.innerHTML = renderMarkdown(text);
  } else {
    bubble.textContent = text;
  }
  wrap.appendChild(who2); wrap.appendChild(bubble);
  msgs.appendChild(wrap);
  msgs.scrollTop = msgs.scrollHeight;
  return wrap;
}

// Raw text accumulator for streaming (render on done)
const streamRaw = new Map();

function appendToken(wrap, token) {
  const bubble = wrap.querySelector('.msg-bubble');
  const id = wrap.dataset.id;
  const current = (streamRaw.get(id) || '') + token;
  streamRaw.set(id, current);
  // Show raw while streaming (fast, no re-render lag)
  bubble.textContent = current;
  msgs.scrollTop = msgs.scrollHeight;
}

function finalizeMsg(wrap) {
  const bubble = wrap.querySelector('.msg-bubble');
  const id = wrap.dataset.id;
  const raw = streamRaw.get(id) || bubble.textContent;
  bubble.innerHTML = renderMarkdown(raw);
  streamRaw.delete(id);
  msgs.scrollTop = msgs.scrollHeight;
}

// ── Station keyword detection ──────────────────────────────
const KEYWORDS = {
  antenna:   ['searching','web','fetching','browsing','internet','url','website','online'],
  bookshelf: ['reading','file','document','note'],
  terminal:  ['running','command','exec','bash','shell','npm','python','installing'],
  memory:    ['remember','memory','recall','stored','earlier','last time'],
  scholar:   ['scholar','coursework','study','assignment','class','academic'],
  coach:     ['coach','internship','resume','interview','career','job'],
  grind:     ['grind','workout','health','exercise','gym','fitness'],
  stack:     ['stack','invest','money','income','wealth','finance'],
  pen:       ['pen','writing','content','draft','essay','email'],
};

// ── WebSocket ──────────────────────────────────────────────
function connect() {
  ws = new WebSocket(WS_URL);
  ws.onopen = () => {
    statusDot.className = 'dot online';
    statusLbl.textContent = 'Connected';
    addActivity('🔗 Connected to Ola');
  };
  ws.onclose = () => {
    statusDot.className = 'dot offline';
    statusLbl.textContent = 'Reconnecting…';
    setTimeout(connect, 3000);
  };
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    switch (msg.type) {
      case 'status':
        statusDot.className = 'dot online';
        statusLbl.textContent = 'Connected';
        break;
      case 'token':
        if (!streamBubble) {
          streamBubble = createMsg('ola', '');
          streamBubble.dataset.id = Math.random().toString(36).slice(2);
          streamBubble.querySelector('.msg-bubble').classList.add('streaming');
        }
        appendToken(streamBubble, msg.content);
        break;
      case 'done':
        if (streamBubble) {
          streamBubble.querySelector('.msg-bubble').classList.remove('streaming');
          finalizeMsg(streamBubble);
          streamBubble = null;
        }
        onResponseDone(msg.full);
        break;
      case 'station':
        triggerStation(msg.name);
        break;
      case 'memory_saved':
        addActivity(`🧠 Memory saved: "${msg.entry.slice(0, 50)}${msg.entry.length > 50 ? '…' : ''}"`);
        break;
      case 'error':
        createMsg('ola', `⚠️ ${msg.message}`);
        onResponseDone('');
        break;
    }
  };
}

function triggerStation(name) {
  addActivity((STATIONS[name]?.speech || name));
  moveToStation(name);
}

function onResponseDone(text) {
  sendBtn.disabled = false;
  chatInput.disabled = false;
  hideThinking();
  plumbob.classList.remove('active');
  olaChar.classList.remove('working');

  // Detect mood
  if (/done|complete|finished|built|created|ready/i.test(text)) {
    setMood('excited');
    olaChar.classList.add('celebrate');
    setTimeout(() => { olaChar.classList.remove('celebrate'); setMood('confident'); }, 2000);
  } else {
    setMood('confident');
    olaChar.classList.add('idle');
  }

  hudAction.textContent = 'Idle';
  showSpeech("Done 💰");
  setTimeout(hideSpeech, 2000);
}

// ── Send message ───────────────────────────────────────────
function sendMessage() {
  const text = chatInput.value.trim();
  if ((!text && !pendingFileId) || !ws || ws.readyState !== 1) return;

  // Build display text for chat
  let displayText = text;
  if (pendingFileName) displayText = (text ? text + '\n' : '') + `📎 ${pendingFileName}`;
  createMsg('user', displayText || `📎 ${pendingFileName}`);

  const fileId = pendingFileId;
  chatInput.value = '';
  sendBtn.disabled = true;
  chatInput.disabled = true;
  clearFile();

  setMood('focused');
  hudAction.textContent = 'Thinking…';
  olaChar.classList.remove('idle','celebrate');
  plumbob.classList.add('active');
  moveToStation('command');
  setTimeout(() => { olaChar.classList.add('working'); showThinking(); }, 600);

  ws.send(JSON.stringify({ type: 'chat', message: text, fileId }));
  addActivity(`You: "${(displayText).slice(0, 40)}…"`);
}

// ── File upload ────────────────────────────────────────────
let pendingFileId   = null;
let pendingFileName = null;

const fileInput   = $('file-input');
const filePreview = $('file-preview');
const fileNameEl  = $('file-name');
const fileIconEl  = $('file-icon');
const fileRemove  = $('file-remove');
const uploadBtn   = $('upload-btn');
const dropZone    = $('drop-zone');
const chatPanel   = $('chat-panel');

function getFileIcon(type, name) {
  if (type.startsWith('image/')) return '🖼️';
  if (type.startsWith('video/')) return '🎬';
  if (name.endsWith('.pdf'))  return '📄';
  if (name.endsWith('.docx')) return '📝';
  return '📎';
}

async function handleFile(file) {
  if (!file) return;
  addActivity(`📎 Uploading: ${file.name}…`);

  const formData = new FormData();
  formData.append('file', file);

  try {
    const res  = await fetch('/upload', { method: 'POST', body: formData });
    const data = await res.json();
    if (data.error) { addActivity(`❌ Upload failed: ${data.error}`); return; }

    pendingFileId   = data.fileId;
    pendingFileName = data.name;

    fileIconEl.textContent = getFileIcon(file.type, file.name);
    fileNameEl.textContent = file.name;
    filePreview.classList.remove('hidden');
    uploadBtn.classList.add('has-file');

    addActivity(`✅ ${data.name} ready to send`);
    if (data.type === 'video') addActivity('⚠️ Video stored but I cannot analyze content yet');

    chatInput.placeholder = `Ask about ${file.name}…`;
    chatInput.focus();
  } catch (e) {
    addActivity(`❌ Upload error: ${e.message}`);
  }
}

function clearFile() {
  pendingFileId = null;
  pendingFileName = null;
  filePreview.classList.add('hidden');
  uploadBtn.classList.remove('has-file');
  fileInput.value = '';
  chatInput.placeholder = 'Talk to Ola…';
}

fileInput.addEventListener('change', e => handleFile(e.target.files[0]));
fileRemove.addEventListener('click', clearFile);

// Drag & drop
chatPanel.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.remove('hidden'); });
chatPanel.addEventListener('dragleave', e => { if (!chatPanel.contains(e.relatedTarget)) dropZone.classList.add('hidden'); });
chatPanel.addEventListener('drop', e => {
  e.preventDefault();
  dropZone.classList.add('hidden');
  const file = e.dataTransfer.files[0];
  if (file) handleFile(file);
});

// ── Input events ───────────────────────────────────────────
sendBtn.addEventListener('click', sendMessage);
chatInput.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
});

// ── Intro ──────────────────────────────────────────────────
function init() {
  updateWorldSize();
  positionChar(STATIONS.command.px, STATIONS.command.py, false);
  charPos = { px: STATIONS.command.px, py: STATIONS.command.py };
  olaChar.classList.add('idle');
  activateStation('command');
  updateMinimap();
  connect();

  setTimeout(() => {
    createMsg('ola', "Hey Emmanuel 💰 — I'm in the house. Watch me move between stations as we work. What are we doing?");
    showSpeech("Ready for orders…");
  }, 1000);
}

window.addEventListener('load', init);
