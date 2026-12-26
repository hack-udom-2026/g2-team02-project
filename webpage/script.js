async function api(url, options = {}) {
  const opts = { method: options.method || "GET", headers: {} };
  if (options.body !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(options.body);
  }
  const response = await fetch(url, opts);
  let data = null;
  if (response.status !== 204) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const error = new Error((data && data.error) || "คำขอไม่สำเร็จ");
    error.status = response.status;
    throw error;
  }
  return data;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function noticeCard(text) {
  const card = el("div", "card");
  card.textContent = text;
  return card;
}

function formatDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso || "";
  return date.toLocaleString("th-TH", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

let currentUser = null;
let challenges = [];
let currentMissions = [];
let missionCompletedCount = 0;
let missionPoolSize = 0;
let missionTimerIds = [];
let leaderboardStudents = [];
let publicStats = {
  approvedItems: 0,
  totalPoints: 0,
  topType: "ยังไม่มีข้อมูล",
  participants: 0,
  recent: [],
};
let mySubmissions = [];
let currentScan = {
  items: [],
  checks: { sameItem: null, correctBin: null, thrownInBin: null },
  demo: false,
  uncertain: false,
  reason: "",
  decision: "",
  points: 0,
  calculatedPoints: 0,
  totalPoints: 0,
  cooldownSeconds: 0,
};

const SOUND_PREF_KEY = "ecoschool_sound_enabled";
const SOUND_PATTERNS = {
  scanComplete: [
    { freq: 659.25, delay: 0, duration: 0.14, type: "sine", gain: 0.06 },
    { freq: 987.77, delay: 0.09, duration: 0.16, type: "sine", gain: 0.055 },
  ],
  submissionSuccess: [
    { freq: 523.25, delay: 0, duration: 0.16, type: "sine", gain: 0.055 },
    { freq: 783.99, delay: 0.11, duration: 0.18, type: "sine", gain: 0.05 },
  ],
  teacherApproval: [
    { freq: 783.99, delay: 0, duration: 0.14, type: "triangle", gain: 0.05 },
    { freq: 987.77, delay: 0.08, duration: 0.14, type: "triangle", gain: 0.05 },
    { freq: 1174.66, delay: 0.16, duration: 0.2, type: "triangle", gain: 0.05 },
  ],
  achievementUnlocked: [
    { freq: 523.25, delay: 0, duration: 0.18, type: "triangle", gain: 0.05 },
    { freq: 659.25, delay: 0.08, duration: 0.18, type: "triangle", gain: 0.05 },
    { freq: 783.99, delay: 0.16, duration: 0.18, type: "triangle", gain: 0.05 },
    { freq: 1046.5, delay: 0.24, duration: 0.28, type: "triangle", gain: 0.05 },
  ],
};
let soundEnabled = readSoundPreference();
let audioContext = null;
const lastSoundPlayed = {};

function readSoundPreference() {
  try {
    return window.localStorage.getItem(SOUND_PREF_KEY) === "true";
  } catch {
    return false;
  }
}

function saveSoundPreference() {
  try {
    window.localStorage.setItem(
      SOUND_PREF_KEY,
      soundEnabled ? "true" : "false"
    );
  } catch {
  }
}

function getAudioContext() {
  if (audioContext !== null) return audioContext;
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return null;
  try {
    audioContext = new AudioCtor();
  } catch {
    audioContext = null;
  }
  return audioContext;
}

function unlockAudio() {
  if (!soundEnabled) return;
  const ctx = getAudioContext();
  if (ctx && ctx.state === "suspended") {
    ctx.resume().catch(() => {});
  }
}

function scheduleSound(ctx, notes) {
  const baseTime = ctx.currentTime + 0.015;
  notes.forEach((note) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const start = baseTime + note.delay;
    const end = start + note.duration;
    osc.type = note.type;
    osc.frequency.setValueAtTime(note.freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(note.gain, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(end + 0.03);
  });
}

function playSound(name, delayMs = 0) {
  if (!soundEnabled) return;
  const notes = SOUND_PATTERNS[name];
  if (!notes) return;
  const now = Date.now();
  if (lastSoundPlayed[name] && now - lastSoundPlayed[name] < 180) return;
  lastSoundPlayed[name] = now;
  const play = () => {
    if (!soundEnabled) return;
    const ctx = getAudioContext();
    if (!ctx || ctx.state !== "running") return;
    try {
      scheduleSound(ctx, notes);
    } catch {
    }
  };
  if (delayMs > 0) setTimeout(play, delayMs);
  else play();
}

function renderSoundSetting() {
  const toggle = document.getElementById("soundToggle");
  const status = document.getElementById("soundStatus");
  if (toggle) toggle.checked = soundEnabled;
  if (status) {
    status.textContent = soundEnabled
      ? "เปิดเสียงแจ้งเตือนอยู่"
      : "ปิดเสียงอยู่ (ค่าเริ่มต้น)";
  }
}

function setSoundEnabled(value) {
  soundEnabled = Boolean(value);
  saveSoundPreference();
  renderSoundSetting();
  if (soundEnabled) unlockAudio();
}

function syncAchievements(userId, badges) {
  if (!userId) return;
  const key = "ecoschool_achievements_" + userId;
  let stored = null;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) stored = parsed;
    }
  } catch {
    stored = null;
  }
  const earnedIds = badges.filter((b) => b.earned).map((b) => b.id);
  if (stored === null) {
    try {
      window.localStorage.setItem(key, JSON.stringify(earnedIds));
    } catch {
    }
    return;
  }
  const newIds = earnedIds.filter((id) => !stored.includes(id));
  if (newIds.length === 0) return;
  const merged = Array.from(new Set([...stored, ...earnedIds]));
  try {
    window.localStorage.setItem(key, JSON.stringify(merged));
  } catch {
  }
  playSound("achievementUnlocked", 280);
}

const RECYCLE_GOAL = 1000;
const wasteCategories = {
  recycle: { label: "รีไซเคิล", bin: "ถังสีเหลือง", color: "#eab308", points: 5 },
  hazardous: { label: "อันตราย", bin: "ถังสีแดง", color: "#dc2626", points: 8 },
  organic: { label: "อินทรีย์", bin: "ถังสีเขียว", color: "#16a34a", points: 3 },
  general: { label: "ทั่วไป", bin: "ถังสีน้ำเงิน", color: "#2563eb", points: 2 },
};

const legacyWasteLabels = {
  "plastic-bottle": "ขวดพลาสติก",
  "plastic-bag": "ถุงพลาสติก",
  "aluminum-can": "กระป๋องอะลูมิเนียม",
  "paper": "กระดาษ",
  "cardboard": "กล่องกระดาษ",
  "glass-bottle": "ขวดแก้ว",
  "metal-container": "ภาชนะโลหะ",
};

function categoryInfo(category) {
  return (
    wasteCategories[category] || {
      label: category || "ไม่ทราบประเภท",
      bin: "ไม่ทราบสีถัง",
      color: "#888888",
      points: 0,
    }
  );
}

function itemCategory(item) {
  if (item && wasteCategories[item.category]) return item.category;
  if (item && item.type && legacyWasteLabels[item.type]) return "recycle";
  return item ? item.category : "";
}

function itemLabel(item) {
  if (item && item.name) return item.name;
  if (item && item.type && legacyWasteLabels[item.type]) {
    return legacyWasteLabels[item.type];
  }
  return item && (item.type || item.category) ? String(item.type || item.category) : "ขยะ";
}

function initFallingLeaves() {
  const field = document.getElementById("leafField");
  if (!field || field.children.length > 0) return;
  if (
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return;
  }
  const leaves = [
    { left: "3%", size: "20px", duration: "19s", delay: "-2s", drift: "70px", spin: "360deg", sway: "3.4s", color: "#1fa45c", opacity: "0.18" },
    { left: "11%", size: "14px", duration: "23s", delay: "-11s", drift: "-50px", spin: "420deg", sway: "4.1s", color: "#47d183", opacity: "0.22" },
    { left: "19%", size: "26px", duration: "21s", delay: "-6s", drift: "90px", spin: "300deg", sway: "3.8s", color: "#157a41", opacity: "0.14" },
    { left: "28%", size: "17px", duration: "25s", delay: "-16s", drift: "-70px", spin: "480deg", sway: "4.6s", color: "#1fa45c", opacity: "0.16" },
    { left: "37%", size: "22px", duration: "20s", delay: "-9s", drift: "55px", spin: "360deg", sway: "3.1s", color: "#8fd6ae", opacity: "0.24" },
    { left: "46%", size: "15px", duration: "24s", delay: "-19s", drift: "-80px", spin: "450deg", sway: "4.4s", color: "#157a41", opacity: "0.15" },
    { left: "55%", size: "24px", duration: "22s", delay: "-4s", drift: "75px", spin: "330deg", sway: "3.6s", color: "#23b765", opacity: "0.17" },
    { left: "63%", size: "18px", duration: "26s", delay: "-13s", drift: "-60px", spin: "510deg", sway: "4.8s", color: "#47d183", opacity: "0.2" },
    { left: "72%", size: "21px", duration: "20s", delay: "-8s", drift: "65px", spin: "390deg", sway: "3.3s", color: "#1fa45c", opacity: "0.16" },
    { left: "80%", size: "14px", duration: "27s", delay: "-22s", drift: "-45px", spin: "450deg", sway: "4.2s", color: "#8fd6ae", opacity: "0.22" },
    { left: "88%", size: "25px", duration: "23s", delay: "-14s", drift: "85px", spin: "300deg", sway: "3.9s", color: "#157a41", opacity: "0.14" },
    { left: "95%", size: "17px", duration: "21s", delay: "-5s", drift: "-55px", spin: "480deg", sway: "3.5s", color: "#23b765", opacity: "0.19" },
  ];
  const leafSvg =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
    '<path fill="currentColor" d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/>' +
    '<path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" fill="none" stroke="rgba(255,255,255,0.55)" stroke-width="1.5" stroke-linecap="round"/>' +
    "</svg>";
  leaves.forEach((leaf) => {
    const span = document.createElement("span");
    span.className = "falling-leaf";
    span.style.setProperty("--leaf-left", leaf.left);
    span.style.setProperty("--leaf-size", leaf.size);
    span.style.setProperty("--leaf-duration", leaf.duration);
    span.style.setProperty("--leaf-delay", leaf.delay);
    span.style.setProperty("--leaf-drift", leaf.drift);
    span.style.setProperty("--leaf-spin", leaf.spin);
    span.style.setProperty("--leaf-sway", leaf.sway);
    span.style.setProperty("--leaf-color", leaf.color);
    span.style.setProperty("--leaf-opacity", leaf.opacity);
    span.innerHTML = leafSvg;
    field.appendChild(span);
  });
}

function itemsPoints(items) {
  return items.reduce((sum, item) => {
    const category = itemCategory(item);
    const info = categoryInfo(category);
    const points = Number.isFinite(item.points)
      ? item.points
      : item.count * info.points;
    return sum + (Number.isFinite(points) ? points : 0);
  }, 0);
}

function summaryText(items) {
  return items
    .map((item) => {
      const info = categoryInfo(itemCategory(item));
      return itemLabel(item) + " (" + info.label + ") " + item.count;
    })
    .join(", ");
}

function activitySummary(activity) {
  if (activity.kind === "challenge" || activity.challengeTitle) {
    return "ภารกิจ: " + activity.challengeTitle;
  }
  return summaryText(activity.items || []);
}

function clearMissionTimer() {
  missionTimerIds.forEach((id) => clearInterval(id));
  missionTimerIds = [];
}

function formatRemaining(totalSeconds) {
  let seconds = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(seconds / 86400);
  seconds %= 86400;
  const hours = Math.floor(seconds / 3600);
  seconds %= 3600;
  const minutes = Math.floor(seconds / 60);
  const secs = seconds % 60;
  const clock =
    String(hours).padStart(2, "0") +
    ":" +
    String(minutes).padStart(2, "0") +
    ":" +
    String(secs).padStart(2, "0");
  return days > 0 ? days + " วัน " + clock : clock;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("อ่านไฟล์รูปไม่สำเร็จ"));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("เปิดรูปไม่สำเร็จ"));
    img.src = src;
  });
}

function dataUrlBytes(dataUrl) {
  const comma = dataUrl.indexOf(",");
  if (comma === -1) return 0;
  return Math.floor(((dataUrl.length - comma - 1) * 3) / 4);
}

async function compressImageFile(file, maxBytes) {
  const original = await readFileAsDataUrl(file);
  const img = await loadImageElement(original);
  let maxSide = 1600;
  let quality = 0.85;
  let result = original;
  let bytes = dataUrlBytes(result);

  for (let attempt = 0; attempt < 16; attempt++) {
    const longest = Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height);
    const scale = Math.min(1, maxSide / (longest || maxSide));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round((img.naturalWidth || img.width || maxSide) * scale));
    canvas.height = Math.max(1, Math.round((img.naturalHeight || img.height || maxSide) * scale));
    const ctx = canvas.getContext && canvas.getContext("2d");
    if (!ctx) break;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    result = canvas.toDataURL("image/jpeg", quality);
    bytes = dataUrlBytes(result);
    if (bytes <= maxBytes) break;
    if (quality > 0.5) {
      quality -= 0.12;
    } else if (maxSide > 480) {
      maxSide = Math.round(maxSide * 0.8);
    } else {
      quality = Math.max(0.3, quality - 0.08);
    }
  }
  if (bytes > maxBytes) {
    throw new Error("รูปมีขนาดใหญ่เกิน 500 KB กรุณาเลือกรูปอื่น");
  }
  return { dataUrl: result, bytes };
}

function statusBadge(status, points, reason) {
  const badge = el("span");
  if (status === "approved") {
    badge.className = "badge-done";
    badge.textContent = "อนุมัติ +" + points + " คะแนน";
  } else if (status === "rejected") {
    badge.className = "badge-rejected";
    badge.textContent = "ปฏิเสธ";
    if (reason) badge.title = "เหตุผล: " + reason;
  } else {
    badge.className = "badge";
    badge.textContent = "รอตรวจ";
  }
  return badge;
}

function svgWrap(inner) {
  return (
    '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    inner +
    "</svg>"
  );
}

const ICONS = {
  leaf: svgWrap('<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/>'),
  camera: svgWrap('<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>'),
  image: svgWrap('<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>'),
  scan: svgWrap('<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/>'),
  trash: svgWrap('<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/>'),
  send: svgWrap('<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>'),
  droplet: svgWrap('<path d="M12 2.7 5.66 8.34a8 8 0 1 0 11.31 0Z"/>'),
  bag: svgWrap('<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>'),
  disc: svgWrap('<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/>'),
  file: svgWrap('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/>'),
  package: svgWrap('<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>'),
  wine: svgWrap('<path d="M8 22h8"/><path d="M7 10h10"/><path d="M12 15v7"/><path d="M12 15a5 5 0 0 0 5-5c0-2-.5-4-2-8H9c-1.5 4-2 6-2 8a5 5 0 0 0 5 5Z"/>'),
  box: svgWrap('<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>'),
  recycle: svgWrap('<path d="M7 19H4.815a1.83 1.83 0 0 1-1.57-.881 1.785 1.785 0 0 1-.004-1.784L7.196 9.5"/><path d="M11 19h8.203a1.83 1.83 0 0 0 1.556-.89 1.784 1.784 0 0 0 0-1.775l-1.226-2.12"/><path d="m14 16-3 3 3 3"/><path d="M8.293 13.596 7.196 9.5 3.1 10.598"/><path d="m9.344 5.811 1.093-1.892A1.83 1.83 0 0 1 11.985 3a1.784 1.784 0 0 1 1.546.888l3.943 6.843"/><path d="m13.378 9.633 4.096 1.098 1.097-4.096"/>'),
  alert: svgWrap('<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>'),
};

function iconEl(name) {
  const span = document.createElement("span");
  span.innerHTML = ICONS[name] || ICONS.box;
  return span;
}

const categoryIcons = {
  recycle: "recycle",
  organic: "leaf",
  general: "trash",
  hazardous: "alert",
};

function leaderboardRows() {
  const rows = leaderboardStudents.map((s) => ({
    name: s.name,
    points: s.points,
    activities: s.activities,
    me: Boolean(s.me),
  }));
  rows.sort(
    (a, b) =>
      (b.points || 0) - (a.points || 0) ||
      String(a.name).localeCompare(String(b.name), "th")
  );
  return rows;
}

function renderLeaderboard() {
  const body = document.getElementById("leaderBody");
  if (!body) return;
  body.innerHTML = "";
  const allRows = leaderboardRows();
  const searchInput = document.getElementById("leaderSearch");
  const query = (searchInput ? searchInput.value : "").trim().toLowerCase();
  const rankedRows = allRows.map((student, i) => ({
    ...student,
    rank: i + 1,
  }));
  const rows = query
    ? rankedRows.filter((student) =>
        String(student.name).toLowerCase().includes(query)
      )
    : rankedRows;
  if (allRows.length === 0) {
    const row = document.createElement("tr");
    const cell = el("td", "empty", "ยังไม่มีนักเรียนบนกระดานคะแนน");
    cell.colSpan = 4;
    row.appendChild(cell);
    body.appendChild(row);
    return;
  }
  if (rows.length === 0) {
    const row = document.createElement("tr");
    const cell = el("td", "empty", "ไม่พบชื่อนี้");
    cell.colSpan = 4;
    row.appendChild(cell);
    body.appendChild(row);
    return;
  }
  rows.forEach((student) => {
    const row = document.createElement("tr");
    if (student.me) row.className = "me";
    const nameCell = el("td");
    nameCell.appendChild(el("span", "", student.name));
    row.append(
      el("td", "rank", String(student.rank)),
      nameCell,
      el("td", "", student.activities + " ครั้ง"),
      el("td", "", String(student.points))
    );
    body.appendChild(row);
  });
}

const leaderSearchInput = document.getElementById("leaderSearch");
if (leaderSearchInput) {
  leaderSearchInput.addEventListener("input", renderLeaderboard);
}

const deleteAccountModal = document.getElementById("deleteAccountModal");
const deleteAccountName = document.getElementById("deleteAccountName");
const deleteAccountMsg = document.getElementById("deleteAccountMsg");
const deleteAccountConfirmBtn = document.getElementById("deleteAccountConfirm");
let deleteAccountBusy = false;

function openDeleteAccountModal(name) {
  deleteAccountBusy = false;
  deleteAccountName.textContent = name;
  deleteAccountMsg.textContent = "";
  deleteAccountMsg.className = "msg";
  deleteAccountConfirmBtn.disabled = false;
  deleteAccountModal.hidden = false;
}

function closeDeleteAccountModal() {
  if (deleteAccountBusy) return;
  deleteAccountModal.hidden = true;
}

document.getElementById("deleteAccountCancel").addEventListener("click", () => {
  closeDeleteAccountModal();
});
deleteAccountModal.addEventListener("click", (e) => {
  if (e.target === deleteAccountModal) closeDeleteAccountModal();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !deleteAccountModal.hidden) closeDeleteAccountModal();
});
deleteAccountConfirmBtn.addEventListener("click", async () => {
  if (deleteAccountBusy) return;
  deleteAccountBusy = true;
  deleteAccountConfirmBtn.disabled = true;
  deleteAccountMsg.textContent = "กำลังลบชื่อและข้อมูลบัญชี...";
  deleteAccountMsg.className = "msg";
  try {
    await api("/api/auth/account", { method: "DELETE" });
    deleteAccountBusy = false;
    deleteAccountConfirmBtn.disabled = false;
    deleteAccountModal.hidden = true;
    currentUser = null;
    mySubmissions = [];
    teacherData = null;
    renderAuthArea();
    renderScanner();
    await Promise.all([loadChallenges(), loadLeaderboard(), loadStats()]);
    renderProfile();
    renderTeacher();
    showPage("leaderboard");
    const msg = document.getElementById("leaderboardMsg");
    msg.textContent = "ลบชื่อและบัญชีของคุณเรียบร้อยแล้ว";
    msg.className = "msg ok";
  } catch (err) {
    deleteAccountBusy = false;
    deleteAccountConfirmBtn.disabled = false;
    deleteAccountMsg.textContent = err.message;
    deleteAccountMsg.className = "msg error";
  }
});

async function refreshMe() {
  const data = await api("/api/auth/me");
  currentUser = data.user;
}

async function loadLeaderboard() {
  try {
    const data = await api("/api/leaderboard");
    leaderboardStudents = data.students || [];
  } catch {
    leaderboardStudents = [];
  }
  renderLeaderboard();
}

async function loadStats() {
  try {
    publicStats = await api("/api/stats");
  } catch {
    publicStats = {
      approvedItems: 0,
      totalPoints: 0,
      topType: "ยังไม่มีข้อมูล",
      participants: 0,
      recent: [],
    };
  }
  renderHomeStats();
}

async function loadChallenges() {
  clearMissionTimer();
  if (currentUser !== null && currentUser.role === "student") {
    try {
      await refreshMe();
    } catch {
    }
    if (currentUser === null) {
      renderAuthArea();
      renderScanner();
    }
  }
  if (currentUser !== null && currentUser.role === "student") {
    try {
      const data = await api("/api/missions/current");
      currentMissions = data.missions || (data.mission ? [data.mission] : []);
      missionCompletedCount = data.completedCount || 0;
      missionPoolSize = data.poolSize || 0;
    } catch (err) {
      currentMissions = [];
      missionCompletedCount = 0;
      missionPoolSize = 0;
      const notice = document.getElementById("challengeMsg");
      notice.textContent = err.message;
      notice.className = "msg error";
    }
    renderChallenges();
    return;
  }
  currentMissions = [];
  try {
    challenges = await api("/api/items");
  } catch {
    challenges = [];
  }
  renderChallenges();
}

async function loadMySubmissions() {
  if (currentUser === null || currentUser.role !== "student") {
    mySubmissions = [];
    return;
  }
  try {
    const data = await api("/api/submissions/mine");
    mySubmissions = data.submissions || [];
  } catch {
    mySubmissions = [];
  }
}

function showPage(name) {
  if (currentUser !== null && (name === "login" || name === "signup")) {
    name = currentUser.role === "teacher" ? "teacher" : "challenges";
  }
  if (name === "teacher" && (currentUser === null || currentUser.role !== "teacher")) {
    name = currentUser === null ? "login" : "challenges";
  }
  if (name === "signup") showSignupStep("choice");
  document.querySelectorAll(".page").forEach((section) => {
    section.classList.toggle("active", section.id === name);
  });
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.goto === name);
  });
  document.querySelectorAll(".bottom-nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.goto === name);
  });
  closeMobileMenu();
  if (name === "leaderboard") loadLeaderboard();
  if (name === "profile") renderProfile();
  if (name === "teacher") renderTeacher();
  if (name === "challenges") loadChallenges();
  if (name === "home") loadStats();
  if (name === "settings") renderSoundSetting();
  window.scrollTo(0, 0);
}

function closeMobileMenu() {
  const menu = document.getElementById("mobileMenu");
  const btn = document.getElementById("mobileMenuBtn");
  if (menu) menu.hidden = true;
  if (btn) btn.setAttribute("aria-expanded", "false");
}

function renderMobileAuth() {
  const area = document.getElementById("mobileAuthArea");
  if (!area) return;
  area.innerHTML = "";
  if (currentUser === null) {
    const loginBtn = el("button", "mobile-menu-item primary", "เข้าสู่ระบบ");
    loginBtn.type = "button";
    loginBtn.addEventListener("click", () => showPage("login"));
    area.appendChild(loginBtn);
  } else {
    const prefix = currentUser.role === "teacher" ? "ครู " : "";
    area.appendChild(
      el("p", "mobile-menu-user", "สวัสดี " + prefix + currentUser.name)
    );
    const logoutBtn = el("button", "mobile-menu-item danger", "ออกจากระบบ");
    logoutBtn.type = "button";
    logoutBtn.addEventListener("click", () => {
      closeMobileMenu();
      logout();
    });
    area.appendChild(logoutBtn);
  }
}

function renderAuthArea() {
  const area = document.getElementById("authArea");
  if (!area) return;
  area.innerHTML = "";
  if (currentUser === null) {
    const loginBtn = el("button", "nav-btn", "เข้าสู่ระบบ");
    loginBtn.addEventListener("click", () => showPage("login"));
    area.appendChild(loginBtn);
  } else {
    const prefix = currentUser.role === "teacher" ? "ครู " : "";
    const chip = el("span", "user-chip", "สวัสดี " + prefix + currentUser.name);
    const logoutBtn = el("button", "nav-btn logout-btn", "ออกจากระบบ");
    logoutBtn.addEventListener("click", logout);
    area.append(chip, logoutBtn);
  }
  const isTeacher = currentUser !== null && currentUser.role === "teacher";
  document.querySelectorAll("[data-teacher-only]").forEach((node) => {
    node.hidden = !isTeacher;
  });
  renderMobileAuth();
}

function renderScanner() {
  const note = document.getElementById("scannerLoginNote");
  const area = document.getElementById("scannerArea");
  if (currentUser === null) {
    note.textContent =
      "ต้องล็อกอินก่อนถึงจะสแกนได้ — กดปุ่ม \"เข้าสู่ระบบ\" ที่มุมขวาบนได้เลย";
    note.hidden = false;
    area.hidden = true;
    return;
  }
  if (currentUser.role !== "student") {
    note.textContent =
      "หน้านี้สำหรับบัญชีนักเรียนเท่านั้น บัญชีครูใช้หน้าตรวจและจัดการงานนักเรียนได้เลย";
    note.hidden = false;
    area.hidden = true;
    return;
  }
  note.hidden = true;
  area.hidden = false;
}

async function afterAuthChange() {
  renderAuthArea();
  renderScanner();
  await Promise.all([loadChallenges(), loadLeaderboard(), loadStats()]);
  if (currentUser !== null && currentUser.role === "student") {
    await renderProfile();
  }
}

function showSignupStep(step) {
  document.getElementById("signupRoleChoice").hidden = step !== "choice";
  document.getElementById("studentSignupForm").hidden = step !== "student";
  document.getElementById("teacherSignupForm").hidden = step !== "teacher";
  document.getElementById("studentSignupMsg").textContent = "";
  document.getElementById("studentSignupMsg").className = "msg";
  document.getElementById("teacherSignupMsg").textContent = "";
  document.getElementById("teacherSignupMsg").className = "msg";
}

function finishSignup(email) {
  document.getElementById("loginEmail").value = email;
  const loginMsg = document.getElementById("loginMsg");
  loginMsg.textContent = "สร้างบัญชีเรียบร้อย กรอกรหัสผ่านแล้วเข้าสู่ระบบได้เลย";
  loginMsg.className = "msg ok";
  showSignupStep("choice");
  showPage("login");
}

document.getElementById("chooseStudentSignup").addEventListener("click", () => {
  showSignupStep("student");
});
document.getElementById("chooseTeacherSignup").addEventListener("click", () => {
  showSignupStep("teacher");
});
document.getElementById("studentSignupBack").addEventListener("click", () => {
  showSignupStep("choice");
});
document.getElementById("teacherSignupBack").addEventListener("click", () => {
  showSignupStep("choice");
});

document.getElementById("studentSignupSubmit").addEventListener("click", async () => {
  const name = document.getElementById("studentSignupName").value.trim();
  const studentId = document.getElementById("studentSignupId").value.trim();
  const email = document.getElementById("studentSignupEmail").value.trim().toLowerCase();
  const password = document.getElementById("studentSignupPassword").value;
  const msg = document.getElementById("studentSignupMsg");
  const button = document.getElementById("studentSignupSubmit");

  if (name === "" || studentId === "" || email === "" || password === "") {
    msg.textContent = "กรุณากรอกข้อมูลให้ครบทุกช่อง";
    msg.className = "msg error";
    return;
  }
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    msg.textContent = "รูปแบบอีเมลไม่ถูกต้อง";
    msg.className = "msg error";
    return;
  }
  if (password.length < 6) {
    msg.textContent = "รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร";
    msg.className = "msg error";
    return;
  }

  button.disabled = true;
  try {
    await api("/api/auth/signup/student", {
      method: "POST",
      body: { name, studentId, email, password },
    });
    document.getElementById("studentSignupName").value = "";
    document.getElementById("studentSignupId").value = "";
    document.getElementById("studentSignupEmail").value = "";
    document.getElementById("studentSignupPassword").value = "";
    finishSignup(email);
  } catch (err) {
    msg.textContent = err.message;
    msg.className = "msg error";
  } finally {
    button.disabled = false;
  }
});

document.getElementById("teacherSignupSubmit").addEventListener("click", async () => {
  const name = document.getElementById("teacherSignupName").value.trim();
  const email = document.getElementById("teacherSignupEmail").value.trim().toLowerCase();
  const password = document.getElementById("teacherSignupPassword").value;
  const teacherId = document.getElementById("teacherSignupCode").value.trim();
  const msg = document.getElementById("teacherSignupMsg");
  const button = document.getElementById("teacherSignupSubmit");

  if (name === "" || email === "" || password === "" || teacherId === "") {
    msg.textContent = "กรุณากรอกข้อมูลให้ครบทุกช่อง";
    msg.className = "msg error";
    return;
  }
  if (!/^\d{13}$/.test(teacherId)) {
    msg.textContent = "เลขบัตรประชาชนต้องเป็นตัวเลข 13 หลัก";
    msg.className = "msg error";
    return;
  }
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    msg.textContent = "รูปแบบอีเมลไม่ถูกต้อง";
    msg.className = "msg error";
    return;
  }
  if (password.length < 6) {
    msg.textContent = "รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร";
    msg.className = "msg error";
    return;
  }

  button.disabled = true;
  try {
    const data = await api("/api/auth/signup/teacher", {
      method: "POST",
      body: { name, email, password, teacherId },
    });
    document.getElementById("teacherSignupName").value = "";
    document.getElementById("teacherSignupEmail").value = "";
    document.getElementById("teacherSignupPassword").value = "";
    document.getElementById("teacherSignupCode").value = "";
    currentUser = data.user;
    msg.textContent = "";
    msg.className = "msg";
    await afterAuthChange();
    showPage("teacher");
  } catch (err) {
    msg.textContent = err.message;
    msg.className = "msg error";
  } finally {
    button.disabled = false;
  }
});

document.getElementById("loginSubmit").addEventListener("click", async () => {
  const email = document.getElementById("loginEmail").value.trim().toLowerCase();
  const password = document.getElementById("loginPassword").value;
  const msg = document.getElementById("loginMsg");
  const button = document.getElementById("loginSubmit");

  if (email === "" || password === "") {
    msg.textContent = "กรุณากรอกอีเมลและรหัสผ่าน";
    msg.className = "msg error";
    return;
  }

  button.disabled = true;
  try {
    const data = await api("/api/auth/login", {
      method: "POST",
      body: { email, password },
    });
    currentUser = data.user;
    document.getElementById("loginPassword").value = "";
    msg.textContent = "";
    msg.className = "msg";
    await afterAuthChange();
    showPage(currentUser.role === "teacher" ? "teacher" : "challenges");
  } catch (err) {
    msg.textContent = err.message;
    msg.className = "msg error";
  } finally {
    button.disabled = false;
  }
});

async function logout() {
  try {
    await api("/api/auth/logout", { method: "POST" });
  } catch {
  }
  currentUser = null;
  mySubmissions = [];
  teacherData = null;
  renderAuthArea();
  renderScanner();
  await Promise.all([loadChallenges(), loadLeaderboard(), loadStats()]);
  renderTeacher();
  renderProfile();
  showPage("home");
}

function renderHomeStats() {
  document.getElementById("homeRecycledCount").textContent = publicStats.approvedItems || 0;
}

function renderChallenges() {
  clearMissionTimer();
  const list = document.getElementById("challengeList");
  if (!list) return;
  list.innerHTML = "";
  const pointsText = document.getElementById("myPointsText");

  if (currentUser !== null && currentUser.role === "student") {
    pointsText.textContent = "คะแนนสะสมของคุณ: " + currentUser.points + " คะแนน";
    list.classList.add("mission-grid");
    if (currentMissions.length === 0) {
      const card = el("div", "card mission-card");
      card.append(
        el("h2", "", "ทำภารกิจครบทุกอย่างแล้ว"),
        el(
          "p",
          "challenge-desc",
          "คุณทำครบ " + missionCompletedCount + " จาก " + missionPoolSize + " ภารกิจแล้ว ขอบคุณที่ช่วยดูแลโรงเรียน"
        )
      );
      list.appendChild(card);
      return;
    }
    currentMissions.forEach((mission) => {
      list.appendChild(renderMissionCard(mission));
    });
    return;
  }

  list.classList.remove("mission-grid");
  if (currentUser !== null) {
    pointsText.textContent = "บัญชีครูดูคะแนนและภารกิจของนักเรียนได้ที่หน้าตารางนักเรียน";
    list.appendChild(
      noticeCard("หน้าภารกิจสำหรับบัญชีนักเรียน — ครูสามารถดูข้อมูลนักเรียนได้ที่หน้า \"ตารางนักเรียน\"")
    );
    return;
  }

  pointsText.textContent = "เข้าสู่ระบบเพื่อรับภารกิจและสะสมคะแนน";
  if (challenges.length === 0) {
    list.appendChild(
      el("p", "empty", "ยังไม่มีภารกิจจากเซิร์ฟเวอร์ — ตรวจว่ารัน npm run dev ไว้แล้วลองรีเฟรชหน้า")
    );
  }
  challenges.forEach((c) => {
    const card = el("div", "card");
    card.append(el("h2", "", c.title), el("p", "challenge-desc", c.desc));
    const bottom = el("div", "challenge-bottom");
    const points = el(
      "span",
      "challenge-points",
      "+" + c.points + " คะแนน • " + c.durationDays + " วัน"
    );
    const btn = el("button", "btn-primary", "เข้าสู่ระบบก่อน");
    btn.addEventListener("click", () => showPage("login"));
    bottom.append(btn, points);
    card.appendChild(bottom);
    list.appendChild(card);
  });
}

function renderMissionCard(mission) {
  const list = document.getElementById("challengeList");
  const card = el("div", "card mission-card");
  const head = el("div", "mission-head");
  head.append(
    el("h2", "", mission.title),
    el(
      "span",
      "mission-reward",
      "+" + mission.points + " คะแนน • " + mission.durationDays + " วัน"
    )
  );
  card.appendChild(head);
  card.appendChild(el("p", "challenge-desc", mission.desc));
  card.appendChild(
    el(
      "p",
      "mission-progress",
      "ทำแล้ว " + missionCompletedCount + " / " + missionPoolSize + " ภารกิจ"
    )
  );

  if (mission.status === "pending") {
    const statusRow = el("div", "mission-status-row");
    statusRow.append(
      el("span", "badge", "รอตรวจ"),
      el("span", "mission-note", "ส่งงานแล้ว รอครูตรวจ ภารกิจนี้จะยังอยู่ที่เดิม")
    );
    card.appendChild(statusRow);
    if (mission.reason) {
      card.appendChild(
        el("p", "chart-note", "หมายเหตุจาก AI: " + mission.reason)
      );
    }
  } else if (mission.status === "rejected") {
    const statusRow = el("div", "mission-status-row");
    statusRow.append(
      el("span", "badge-rejected", "ไม่ผ่าน"),
      el("span", "mission-note", "ภารกิจนี้ยังอยู่ที่เดิม")
    );
    card.appendChild(statusRow);
    if (mission.reason) {
      card.appendChild(
        el("p", "challenge-reason", "เหตุผลที่ไม่ผ่าน: " + mission.reason)
      );
    }
    const btn = el("button", "btn-primary mission-action", "เริ่มภารกิจอีกครั้ง");
    btn.addEventListener("click", () => startMission(mission.id));
    card.appendChild(btn);
  } else if (mission.status === "active") {
    const timer = el("p", "mission-timer");
    card.appendChild(timer);
    const deadline = Date.now() + (mission.remainingSeconds || 0) * 1000;
    const drawTimer = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      timer.textContent = "เหลือเวลา " + formatRemaining(remaining);
      if (remaining <= 0) {
        clearMissionTimer();
        loadChallenges();
      }
    };
    drawTimer();
    missionTimerIds.push(setInterval(drawTimer, 1000));
    const btn = el("button", "btn-primary mission-action", "อัดวิดีโอส่งภารกิจ");
    btn.addEventListener("click", () => openChallengeModal(mission));
    card.appendChild(btn);
  } else if (mission.status === "expired") {
    const statusRow = el("div", "mission-status-row");
    statusRow.append(
      el("span", "badge-rejected", "หมดเวลา"),
      el("span", "mission-note", "ภารกิจยังอยู่ กดรับภารกิจใหม่ได้")
    );
    card.appendChild(statusRow);
    const btn = el("button", "btn-primary mission-action", "รับภารกิจใหม่");
    btn.addEventListener("click", () => startMission(mission.id));
    card.appendChild(btn);
  } else {
    card.appendChild(
      el(
        "p",
        "mission-note",
        "กดรับภารกิจแล้ว ระบบจะเริ่มนับเวลาจากเซิร์ฟเวอร์ทันที"
      )
    );
    const btn = el("button", "btn-primary mission-action", "รับภารกิจ");
    btn.addEventListener("click", () => startMission(mission.id));
    card.appendChild(btn);
  }
  return card;
}

async function startMission(id) {
  const notice = document.getElementById("challengeMsg");
  notice.textContent = "กำลังเริ่มภารกิจ...";
  notice.className = "msg";
  try {
    const data = await api("/api/missions/" + id + "/start", { method: "POST" });
    currentMissions = data.missions || (data.mission ? [data.mission] : []);
    missionCompletedCount = data.completedCount || 0;
    missionPoolSize = data.poolSize || 0;
    renderChallenges();
    notice.textContent = "รับภารกิจแล้ว เริ่มนับเวลา";
    notice.className = "msg ok";
  } catch (err) {
    notice.textContent = err.message;
    notice.className = "msg error";
    await loadChallenges();
  }
}

let challengeTarget = null;
let challengeFrames = [];
let challengeDurationMs = 0;
let challengeModalBusy = false;
let challengeStream = null;
let challengeRecorder = null;
let challengeChunks = [];
let challengeRecordStartedAt = 0;
let challengeRecordTicker = null;
let challengeBlobUrl = "";

const CHALLENGE_MAX_VIDEO_MS = 10000;
const CHALLENGE_FRAME_LABELS = ["ต้นคลิป", "กลางคลิป", "ท้ายคลิป"];
const challengeModal = document.getElementById("challengeModal");
const challengeLiveVideo = document.getElementById("challengeLiveVideo");
const challengeTimer = document.getElementById("challengeTimer");
const challengeStepHint = document.getElementById("challengeStepHint");
const challengeRecordBtn = document.getElementById("challengeRecordBtn");
const challengeRecordActions = document.getElementById("challengeRecordActions");
const challengeStopBtn = document.getElementById("challengeStopBtn");
const challengeCancelRecordBtn = document.getElementById("challengeCancelRecordBtn");
const challengePreviewWrap = document.getElementById("challengePreviewWrap");
const challengePreviewVideo = document.getElementById("challengePreviewVideo");
const challengeFramePreview = document.getElementById("challengeFramePreview");
const challengePreviewInfo = document.getElementById("challengePreviewInfo");
const challengeSendBtn = document.getElementById("challengeSendBtn");
const challengeReRecordBtn = document.getElementById("challengeReRecordBtn");
const challengeCancelBtn = document.getElementById("challengeCancelBtn");
const challengeModalMsg = document.getElementById("challengeModalMsg");

function stopChallengeTicker() {
  if (challengeRecordTicker !== null) {
    clearInterval(challengeRecordTicker);
    challengeRecordTicker = null;
  }
}

function stopChallengeStream() {
  if (challengeStream) {
    challengeStream.getTracks().forEach((track) => track.stop());
    challengeStream = null;
  }
  if (challengeLiveVideo) {
    try {
      challengeLiveVideo.pause();
    } catch {
    }
    challengeLiveVideo.srcObject = null;
  }
}

function clearChallengePreview() {
  stopChallengeTicker();
  if (challengeRecorder) {
    challengeRecorder.onstop = null;
    challengeRecorder.ondataavailable = null;
    challengeRecorder.onerror = null;
    if (challengeRecorder.state !== "inactive") {
      try {
        challengeRecorder.stop();
      } catch {
      }
    }
  }
  challengeRecorder = null;
  challengeChunks = [];
  stopChallengeStream();
  if (challengeBlobUrl) {
    URL.revokeObjectURL(challengeBlobUrl);
    challengeBlobUrl = "";
  }
  challengeFrames = [];
  challengeDurationMs = 0;
  if (challengeLiveVideo) {
    challengeLiveVideo.hidden = true;
    challengeLiveVideo.removeAttribute("src");
  }
  if (challengePreviewVideo) {
    try {
      challengePreviewVideo.pause();
    } catch {
    }
    challengePreviewVideo.removeAttribute("src");
  }
  if (challengePreviewWrap) challengePreviewWrap.hidden = true;
  if (challengeFramePreview) challengeFramePreview.innerHTML = "";
  if (challengePreviewInfo) challengePreviewInfo.textContent = "";
  if (challengeRecordBtn) {
    challengeRecordBtn.hidden = false;
    challengeRecordBtn.disabled = false;
  }
  if (challengeRecordActions) challengeRecordActions.hidden = true;
  if (challengeStopBtn) challengeStopBtn.disabled = false;
  if (challengeCancelRecordBtn) challengeCancelRecordBtn.disabled = false;
  if (challengeTimer) challengeTimer.hidden = true;
  if (challengeStepHint) challengeStepHint.hidden = true;
  if (challengeSendBtn) {
    challengeSendBtn.hidden = true;
    challengeSendBtn.disabled = false;
  }
  if (challengeReRecordBtn) {
    challengeReRecordBtn.hidden = true;
    challengeReRecordBtn.disabled = false;
  }
  if (challengeCancelBtn) challengeCancelBtn.disabled = false;
}

function openChallengeModal(challenge) {
  challengeTarget = challenge;
  challengeModalBusy = false;
  clearChallengePreview();
  challengeModalMsg.textContent = "";
  challengeModalMsg.className = "msg";
  document.getElementById("challengeModalTitle").textContent =
    "ส่งงานภารกิจ: " + challenge.title;
  document.getElementById("challengeModalHint").textContent =
    "อัดวิดีโอผลงานของภารกิจ \"" +
    challenge.title +
    "\" จากกล้องในเว็บ ไม่เกิน 10 วินาที (ไม่มีเสียง) แล้วดูตัวอย่างก่อนกดส่งให้ AI ตรวจ";
  challengeModal.hidden = false;
}

function closeChallengeModal() {
  if (challengeModalBusy) return;
  clearChallengePreview();
  challengeModal.hidden = true;
  challengeTarget = null;
  challengeModalMsg.textContent = "";
  challengeModalMsg.className = "msg";
}

function challengeStepForElapsed(ms) {
  if (ms < 8000) return "กำลังอัดวิดีโอผลงาน กรุณาแสดงกิจกรรมให้เห็นชัดเจน";
  return "ใกล้ครบ 10 วินาทีแล้ว";
}

function updateChallengeTimer() {
  const elapsed = Math.min(
    CHALLENGE_MAX_VIDEO_MS,
    performance.now() - challengeRecordStartedAt
  );
  challengeTimer.textContent = (elapsed / 1000).toFixed(1) + " / 10.0 วินาที";
  challengeStepHint.textContent = challengeStepForElapsed(elapsed);
  if (elapsed >= CHALLENGE_MAX_VIDEO_MS) stopChallengeRecording();
}

async function startChallengeRecording() {
  challengeModalMsg.textContent = "";
  challengeModalMsg.className = "msg";
  if (
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== "function" ||
    !window.MediaRecorder
  ) {
    challengeModalMsg.textContent =
      "เบราว์เซอร์นี้ไม่รองรับการอัดวิดีโอจากกล้อง กรุณาใช้ Chrome หรือ Safari รุ่นใหม่ผ่าน HTTPS";
    challengeModalMsg.className = "msg error";
    return;
  }
  clearChallengePreview();
  challengeRecordBtn.disabled = true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
    });
    challengeStream = stream;
    challengeLiveVideo.srcObject = stream;
    challengeLiveVideo.muted = true;
    challengeLiveVideo.playsInline = true;
    challengeLiveVideo.hidden = false;
    try {
      await challengeLiveVideo.play();
    } catch {
    }
    const mimeType = pickVideoMimeType();
    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType })
      : new MediaRecorder(stream);
    challengeRecorder = recorder;
    challengeChunks = [];
    challengeDurationMs = 0;
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) challengeChunks.push(event.data);
    };
    recorder.onerror = () => {
      challengeModalMsg.textContent = "อัดวิดีโอไม่สำเร็จ กรุณาลองใหม่";
      challengeModalMsg.className = "msg error";
      clearChallengePreview();
    };
    recorder.onstop = () => {
      void handleChallengeRecordingStopped();
    };
    recorder.start();
    challengeRecordStartedAt = performance.now();
    challengeRecordBtn.hidden = true;
    challengeRecordActions.hidden = false;
    challengeStopBtn.disabled = false;
    challengeCancelRecordBtn.disabled = false;
    challengeTimer.hidden = false;
    challengeStepHint.hidden = false;
    challengeTimer.textContent = "0.0 / 10.0 วินาที";
    challengeStepHint.textContent = challengeStepForElapsed(0);
    stopChallengeTicker();
    challengeRecordTicker = setInterval(updateChallengeTimer, 100);
  } catch (err) {
    stopChallengeStream();
    challengeRecordBtn.hidden = false;
    challengeRecordBtn.disabled = false;
    challengeRecordActions.hidden = true;
    challengeTimer.hidden = true;
    challengeStepHint.hidden = true;
    const name = err && err.name ? err.name : "";
    let message = "เปิดกล้องไม่สำเร็จ กรุณาอนุญาตให้ใช้กล้องและลองใหม่";
    if (name === "NotAllowedError" || name === "SecurityError") {
      message =
        "ไม่ได้รับอนุญาตให้ใช้กล้อง กรุณาอนุญาตกล้องในเบราว์เซอร์แล้วลองใหม่";
    } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      message = "ไม่พบกล้องหลังบนอุปกรณ์นี้";
    } else if (name === "NotReadableError" || name === "TrackStartError") {
      message = "กล้องถูกใช้งานอยู่โดยแอปอื่น กรุณาปิดแล้วลองใหม่";
    }
    challengeModalMsg.textContent = message;
    challengeModalMsg.className = "msg error";
  }
}

function stopChallengeRecording() {
  stopChallengeTicker();
  const elapsed = Math.min(
    CHALLENGE_MAX_VIDEO_MS,
    Math.round(performance.now() - challengeRecordStartedAt)
  );
  challengeDurationMs = elapsed;
  challengeStopBtn.disabled = true;
  challengeCancelRecordBtn.disabled = true;
  challengeStepHint.textContent = "กำลังดึง 3 เฟรมจากคลิป...";
  if (challengeRecorder && challengeRecorder.state !== "inactive") {
    try {
      challengeRecorder.stop();
    } catch {
      clearChallengePreview();
    }
  }
}

async function handleChallengeRecordingStopped() {
  stopChallengeTicker();
  stopChallengeStream();
  challengeLiveVideo.hidden = true;
  challengeRecordActions.hidden = true;
  challengeTimer.hidden = true;
  challengeStepHint.hidden = true;
  const chunks = challengeChunks;
  challengeChunks = [];
  const type = (challengeRecorder && challengeRecorder.mimeType) || "video/webm";
  challengeRecorder = null;
  if (chunks.length === 0) {
    challengeModalMsg.textContent = "ไม่พบข้อมูลวิดีโอ กรุณาอัดใหม่";
    challengeModalMsg.className = "msg error";
    challengeRecordBtn.hidden = false;
    return;
  }
  if (challengeDurationMs < 300) {
    challengeModalMsg.textContent = "คลิปสั้นเกินไป กรุณาอัดใหม่";
    challengeModalMsg.className = "msg error";
    challengeRecordBtn.hidden = false;
    return;
  }
  const blob = new Blob(chunks, { type });
  if (challengeBlobUrl) URL.revokeObjectURL(challengeBlobUrl);
  challengeBlobUrl = URL.createObjectURL(blob);
  try {
    challengeFrames = await extractScanFrames(
      challengeBlobUrl,
      challengeDurationMs
    );
  } catch (err) {
    challengeFrames = [];
    challengeModalMsg.textContent =
      err.message || "ดึงเฟรมจากวิดีโอไม่สำเร็จ กรุณาอัดใหม่";
    challengeModalMsg.className = "msg error";
    challengeRecordBtn.hidden = false;
    if (challengeBlobUrl) {
      URL.revokeObjectURL(challengeBlobUrl);
      challengeBlobUrl = "";
    }
    return;
  }
  if (challengeFrames.length !== 3) {
    challengeFrames = [];
    challengeModalMsg.textContent = "ดึงเฟรมไม่ครบ 3 เฟรม กรุณาอัดใหม่";
    challengeModalMsg.className = "msg error";
    challengeRecordBtn.hidden = false;
    return;
  }
  showChallengePreview();
}

function showChallengePreview() {
  challengePreviewVideo.src = challengeBlobUrl;
  challengePreviewVideo.muted = true;
  challengePreviewVideo.controls = true;
  challengePreviewVideo.playsInline = true;
  try {
    challengePreviewVideo.load();
  } catch {
  }
  challengeFramePreview.innerHTML = "";
  challengeFrames.forEach((dataUrl, index) => {
    const figure = el("figure", "scan-frame");
    const img = document.createElement("img");
    img.src = dataUrl;
    img.alt = CHALLENGE_FRAME_LABELS[index];
    figure.append(
      img,
      el("figcaption", "scan-frame-label", CHALLENGE_FRAME_LABELS[index])
    );
    challengeFramePreview.appendChild(figure);
  });
  challengePreviewWrap.hidden = false;
  challengePreviewInfo.textContent =
    "ตัวอย่างคลิป " +
    (challengeDurationMs / 1000).toFixed(1) +
    " วินาที • ระบบส่งให้ AI เฉพาะ 3 เฟรมขนาดเล็ก ไม่เก็บไฟล์วิดีโอ";
  challengeRecordBtn.hidden = true;
  challengeSendBtn.hidden = false;
  challengeSendBtn.disabled = false;
  challengeReRecordBtn.hidden = false;
  challengeReRecordBtn.disabled = false;
  challengeModalMsg.textContent = "";
  challengeModalMsg.className = "msg";
}

challengeRecordBtn.addEventListener("click", () => {
  void startChallengeRecording();
});
challengeStopBtn.addEventListener("click", stopChallengeRecording);
challengeCancelRecordBtn.addEventListener("click", () => {
  clearChallengePreview();
  challengeModalMsg.textContent = "";
  challengeModalMsg.className = "msg";
});
challengeReRecordBtn.addEventListener("click", () => {
  clearChallengePreview();
  challengeModalMsg.textContent = "";
  challengeModalMsg.className = "msg";
});
challengeCancelBtn.addEventListener("click", closeChallengeModal);
challengeModal.addEventListener("click", (e) => {
  if (e.target === challengeModal) closeChallengeModal();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !challengeModal.hidden) closeChallengeModal();
});

challengeSendBtn.addEventListener("click", async () => {
  if (
    challengeTarget === null ||
    challengeFrames.length !== 3 ||
    challengeModalBusy
  ) {
    return;
  }
  challengeModalBusy = true;
  challengeSendBtn.disabled = true;
  challengeReRecordBtn.disabled = true;
  challengeModalMsg.textContent = "กำลังส่ง 3 เฟรมให้ AI ตรวจ...";
  challengeModalMsg.className = "msg";
  const title = challengeTarget.title;
  const id = challengeTarget.id;
  try {
    const data = await api("/api/challenges/" + id + "/submit", {
      method: "POST",
      body: {
        frames: challengeFrames,
        durationMs: Math.min(
          CHALLENGE_MAX_VIDEO_MS,
          Math.max(1, Math.round(challengeDurationMs))
        ),
      },
    });
    challengeModalBusy = false;
    challengeSendBtn.disabled = false;
    challengeReRecordBtn.disabled = false;
    closeChallengeModal();
    if (currentUser !== null && data.studentPoints !== undefined) {
      currentUser.points = data.studentPoints;
    }
    const decision = data.decision || { status: "pending", points: 0, reason: "" };
    const notice = document.getElementById("challengeMsg");
    if (decision.status === "approved") {
      notice.textContent =
        "ผ่านภารกิจ \"" +
        title +
        "\" ได้ +" +
        decision.points +
        " คะแนน" +
        (decision.reason ? " — " + decision.reason : "");
      notice.className = "msg ok";
    } else if (decision.status === "pending") {
      notice.textContent =
        "AI ไม่แน่ใจภารกิจ \"" +
        title +
        "\": " +
        (decision.reason || "กรุณาอัดวิดีโอใหม่") +
        " — อัดวิดีโอส่งภารกิจอีกครั้งได้เลย";
      notice.className = "msg error";
    } else {
      notice.textContent =
        "ไม่ผ่านภารกิจ \"" +
        title +
        "\": " +
        (decision.reason || "คลิปไม่ตรงกับภารกิจ");
      notice.className = "msg error";
    }
    if (decision.status === "approved") playSound("teacherApproval");
    await Promise.all([loadChallenges(), loadStats(), loadLeaderboard()]);
    renderProfile();
  } catch (err) {
    challengeModalBusy = false;
    challengeSendBtn.disabled = false;
    challengeReRecordBtn.disabled = false;
    challengeModalMsg.textContent = err.message;
    challengeModalMsg.className = "msg error";
  }
});

const scanPreview = document.getElementById("scanPreview");
const scanAnalyzeBtn = document.getElementById("scanAnalyzeBtn");
const scanRemoveBtn = document.getElementById("scanRemoveBtn");
const scanFileMsg = document.getElementById("scanFileMsg");
const scanRecordBtn = document.getElementById("scanRecordBtn");
const scanLiveVideo = document.getElementById("scanLiveVideo");
const scanTimer = document.getElementById("scanTimer");
const scanStepHint = document.getElementById("scanStepHint");
const scanRecordActions = document.getElementById("scanRecordActions");
const scanStopBtn = document.getElementById("scanStopBtn");
const scanCancelBtn = document.getElementById("scanCancelBtn");

const MAX_SCAN_VIDEO_MS = 10000;
const SCAN_FRAME_LABELS = ["1 ถือขยะ", "2 กำลังทิ้ง", "3 ขยะอยู่ในถัง"];
let scanStream = null;
let scanRecorder = null;
let scanChunks = [];
let scanRecordingStartedAt = 0;
let scanRecordedDurationMs = 0;
let scanRecordTicker = null;
let scanFrames = [];
let scanBlobUrl = "";

function stopScanTicker() {
  if (scanRecordTicker !== null) {
    clearInterval(scanRecordTicker);
    scanRecordTicker = null;
  }
}

function stopCameraTracks() {
  if (scanStream) {
    scanStream.getTracks().forEach((track) => track.stop());
    scanStream = null;
  }
  if (scanLiveVideo) {
    try {
      scanLiveVideo.pause();
    } catch {
    }
    scanLiveVideo.srcObject = null;
  }
}

function resetScanState() {
  stopScanTicker();
  if (scanRecorder) {
    scanRecorder.onstop = null;
    scanRecorder.ondataavailable = null;
    scanRecorder.onerror = null;
    if (scanRecorder.state !== "inactive") {
      try {
        scanRecorder.stop();
      } catch {
      }
    }
  }
  scanRecorder = null;
  scanChunks = [];
  stopCameraTracks();
  if (scanBlobUrl) {
    URL.revokeObjectURL(scanBlobUrl);
    scanBlobUrl = "";
  }
  if (scanLiveVideo) {
    scanLiveVideo.hidden = true;
    scanLiveVideo.removeAttribute("src");
  }
  scanFrames = [];
  scanRecordedDurationMs = 0;
  scanPreview.innerHTML = "";
  if (scanRecordBtn) {
    scanRecordBtn.hidden = false;
    scanRecordBtn.disabled = false;
  }
  if (scanRecordActions) scanRecordActions.hidden = true;
  if (scanStopBtn) scanStopBtn.disabled = false;
  if (scanCancelBtn) scanCancelBtn.disabled = false;
  if (scanTimer) scanTimer.hidden = true;
  if (scanStepHint) scanStepHint.hidden = true;
  if (scanAnalyzeBtn) {
    scanAnalyzeBtn.hidden = true;
    scanAnalyzeBtn.disabled = false;
  }
  if (scanRemoveBtn) {
    scanRemoveBtn.hidden = true;
    scanRemoveBtn.disabled = false;
  }
  hideScanResult();
}

function pickVideoMimeType() {
  if (
    !window.MediaRecorder ||
    typeof window.MediaRecorder.isTypeSupported !== "function"
  ) {
    return "";
  }
  const types = [
    "video/mp4",
    "video/mp4;codecs=avc1",
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
  ];
  for (const type of types) {
    if (window.MediaRecorder.isTypeSupported(type)) return type;
  }
  return "";
}

function scanStepForElapsed(ms) {
  if (ms < 3200) return "ขั้นที่ 1: ถือขยะให้เห็นชัด";
  if (ms < 6800) return "ขั้นที่ 2: กำลังทิ้งลงถังให้ถูกประเภท";
  return "ขั้นที่ 3: ให้เห็นขยะอยู่ในถัง";
}

function updateScanTimer() {
  const elapsed = Math.min(
    MAX_SCAN_VIDEO_MS,
    performance.now() - scanRecordingStartedAt
  );
  scanTimer.textContent = (elapsed / 1000).toFixed(1) + " / 10.0 วินาที";
  scanStepHint.textContent = scanStepForElapsed(elapsed);
  if (elapsed >= MAX_SCAN_VIDEO_MS) stopScanRecording();
}

async function startScanRecording() {
  scanFileMsg.textContent = "";
  scanFileMsg.className = "msg";
  if (
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== "function" ||
    !window.MediaRecorder
  ) {
    scanFileMsg.textContent =
      "เบราว์เซอร์นี้ไม่รองรับการอัดวิดีโอจากกล้อง กรุณาใช้ Chrome หรือ Safari รุ่นใหม่ผ่าน HTTPS";
    scanFileMsg.className = "msg error";
    return;
  }
  resetScanState();
  scanRecordBtn.disabled = true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
    });
    scanStream = stream;
    scanLiveVideo.srcObject = stream;
    scanLiveVideo.muted = true;
    scanLiveVideo.playsInline = true;
    scanLiveVideo.hidden = false;
    try {
      await scanLiveVideo.play();
    } catch {
    }
    const mimeType = pickVideoMimeType();
    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType })
      : new MediaRecorder(stream);
    scanRecorder = recorder;
    scanChunks = [];
    scanRecordedDurationMs = 0;
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) scanChunks.push(event.data);
    };
    recorder.onerror = () => {
      scanFileMsg.textContent = "อัดวิดีโอไม่สำเร็จ กรุณาลองใหม่";
      scanFileMsg.className = "msg error";
      resetScanState();
    };
    recorder.onstop = () => {
      void handleScanRecordingStopped();
    };
    recorder.start();
    scanRecordingStartedAt = performance.now();
    scanRecordBtn.hidden = true;
    scanRecordActions.hidden = false;
    scanStopBtn.disabled = false;
    scanCancelBtn.disabled = false;
    scanTimer.hidden = false;
    scanStepHint.hidden = false;
    scanTimer.textContent = "0.0 / 10.0 วินาที";
    scanStepHint.textContent = scanStepForElapsed(0);
    stopScanTicker();
    scanRecordTicker = setInterval(updateScanTimer, 100);
  } catch (err) {
    stopCameraTracks();
    scanRecordBtn.hidden = false;
    scanRecordBtn.disabled = false;
    scanRecordActions.hidden = true;
    scanTimer.hidden = true;
    scanStepHint.hidden = true;
    const name = err && err.name ? err.name : "";
    let message = "เปิดกล้องไม่สำเร็จ กรุณาอนุญาตให้ใช้กล้องและลองใหม่";
    if (name === "NotAllowedError" || name === "SecurityError") {
      message = "ไม่ได้รับอนุญาตให้ใช้กล้อง กรุณาอนุญาตกล้องในเบราว์เซอร์แล้วลองใหม่";
    } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      message = "ไม่พบกล้องหลังบนอุปกรณ์นี้";
    } else if (name === "NotReadableError" || name === "TrackStartError") {
      message = "กล้องถูกใช้งานอยู่โดยแอปอื่น กรุณาปิดแล้วลองใหม่";
    }
    scanFileMsg.textContent = message;
    scanFileMsg.className = "msg error";
  }
}

function stopScanRecording() {
  stopScanTicker();
  const elapsed = Math.min(
    MAX_SCAN_VIDEO_MS,
    Math.round(performance.now() - scanRecordingStartedAt)
  );
  scanRecordedDurationMs = elapsed;
  scanStopBtn.disabled = true;
  scanCancelBtn.disabled = true;
  scanStepHint.textContent = "กำลังดึง 3 เฟรมจากคลิป...";
  if (scanRecorder && scanRecorder.state !== "inactive") {
    try {
      scanRecorder.stop();
    } catch {
      resetScanState();
    }
  }
}

function waitVideoEvent(video, eventName, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error("อ่านวิดีโอเกินเวลา กรุณาอัดใหม่"));
    }, timeoutMs);
    const onOk = () => {
      cleanup();
      resolve();
    };
    const onErr = () => {
      cleanup();
      reject(new Error("โหลดวิดีโอไม่สำเร็จ กรุณาอัดใหม่"));
    };
    function cleanup() {
      clearTimeout(timeout);
      video.removeEventListener(eventName, onOk);
      video.removeEventListener("error", onErr);
    }
    video.addEventListener(eventName, onOk);
    video.addEventListener("error", onErr);
  });
}

function seekScanVideo(video, targetTime) {
  return new Promise((resolve, reject) => {
    if (Math.abs(video.currentTime - targetTime) < 0.02 && video.readyState >= 2) {
      resolve();
      return;
    }
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error("เลื่อนตำแหน่งวิดีโอไม่สำเร็จ กรุณาอัดใหม่"));
    }, 8000);
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onErr = () => {
      cleanup();
      reject(new Error("อ่านวิดีโอไม่สำเร็จ กรุณาอัดใหม่"));
    };
    function cleanup() {
      clearTimeout(timeout);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onErr);
    }
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("error", onErr);
    try {
      video.currentTime = targetTime;
    } catch (err) {
      cleanup();
      reject(err);
    }
  });
}

function captureScanFrame(video) {
  const width = video.videoWidth || 0;
  const height = video.videoHeight || 0;
  if (width === 0 || height === 0) {
    throw new Error("ไม่สามารถอ่านขนาดวิดีโอได้ กรุณาอัดใหม่");
  }
  let maxSide = 480;
  let quality = 0.65;
  let dataUrl = "";
  for (let attempt = 0; attempt < 8; attempt++) {
    const scale = Math.min(1, maxSide / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext && canvas.getContext("2d");
    if (!ctx) {
      throw new Error("เบราว์เซอร์นี้ไม่รองรับการดึงเฟรมวิดีโอ");
    }
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    dataUrl = canvas.toDataURL("image/jpeg", quality);
    if (dataUrlBytes(dataUrl) <= 250 * 1024) break;
    if (quality > 0.4) quality -= 0.08;
    else maxSide = Math.round(maxSide * 0.8);
  }
  return dataUrl;
}

function extractScanFrames(url, recordedMs) {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.setAttribute("playsinline", "");
    video.className = "video-processing";
    document.body.appendChild(video);
    let finished = false;
    let started = false;
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error("อ่านวิดีโอเกินเวลา กรุณาอัดใหม่"));
    }, 15000);
    function cleanup() {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      video.removeAttribute("src");
      try {
        video.load();
      } catch {
      }
      video.remove();
    }
    async function run() {
      try {
        let duration = Number(video.duration);
        if (!Number.isFinite(duration) || duration <= 0) {
          duration = recordedMs / 1000;
        }
        duration = Math.min(Math.max(duration, 0.1), 10);
        const fractions = [0.12, 0.5, 0.88];
        const frames = [];
        for (const fraction of fractions) {
          if (video.readyState < 2) {
            await waitVideoEvent(video, "loadeddata", 8000);
          }
          const target = Math.max(
            0,
            Math.min(duration - 0.04, duration * fraction)
          );
          await seekScanVideo(video, target);
          frames.push(captureScanFrame(video));
        }
        if (finished) return;
        cleanup();
        resolve(frames);
      } catch (err) {
        cleanup();
        reject(err);
      }
    }
    function start() {
      if (started || finished) return;
      started = true;
      void run();
    }
    video.addEventListener("loadeddata", start, { once: true });
    video.addEventListener(
      "error",
      () => {
        clearTimeout(timeout);
        cleanup();
        reject(new Error("โหลดวิดีโอไม่สำเร็จ กรุณาอัดใหม่"));
      },
      { once: true }
    );
    video.src = url;
    video.load();
    if (video.readyState >= 2) start();
  });
}

async function handleScanRecordingStopped() {
  stopScanTicker();
  stopCameraTracks();
  scanLiveVideo.hidden = true;
  scanRecordActions.hidden = true;
  scanTimer.hidden = true;
  scanStepHint.hidden = true;
  const chunks = scanChunks;
  scanChunks = [];
  const type = (scanRecorder && scanRecorder.mimeType) || "video/webm";
  scanRecorder = null;
  if (chunks.length === 0) {
    scanFileMsg.textContent = "ไม่พบข้อมูลวิดีโอ กรุณาอัดใหม่";
    scanFileMsg.className = "msg error";
    scanRecordBtn.hidden = false;
    return;
  }
  if (scanRecordedDurationMs < 300) {
    scanFileMsg.textContent = "คลิปสั้นเกินไป กรุณาอัดใหม่";
    scanFileMsg.className = "msg error";
    scanRecordBtn.hidden = false;
    return;
  }
  const blob = new Blob(chunks, { type });
  if (scanBlobUrl) URL.revokeObjectURL(scanBlobUrl);
  scanBlobUrl = URL.createObjectURL(blob);
  try {
    scanFrames = await extractScanFrames(scanBlobUrl, scanRecordedDurationMs);
  } catch (err) {
    scanFrames = [];
    scanFileMsg.textContent =
      err.message || "ดึงเฟรมจากวิดีโอไม่สำเร็จ กรุณาอัดใหม่";
    scanFileMsg.className = "msg error";
    scanRecordBtn.hidden = false;
    if (scanBlobUrl) {
      URL.revokeObjectURL(scanBlobUrl);
      scanBlobUrl = "";
    }
    return;
  }
  if (scanBlobUrl) {
    URL.revokeObjectURL(scanBlobUrl);
    scanBlobUrl = "";
  }
  showScanFrames();
}

function showScanFrames() {
  hideScanResult();
  scanPreview.innerHTML = "";
  const grid = el("div", "scan-frame-grid");
  const overlay = el("div", "scan-frame-overlay");
  overlay.setAttribute("aria-hidden", "true");
  overlay.innerHTML =
    '<p class="scan-loading-text"><span class="dot-spinner"></span>AI กำลังตรวจ 3 เฟรม...</p>';
  scanFrames.forEach((dataUrl, index) => {
    const figure = el("figure", "scan-frame");
    const img = document.createElement("img");
    img.src = dataUrl;
    img.alt = SCAN_FRAME_LABELS[index];
    figure.append(img, el("figcaption", "scan-frame-label", SCAN_FRAME_LABELS[index]));
    grid.appendChild(figure);
  });
  const wrap = el("div", "scan-frame-wrap");
  wrap.append(grid, overlay);
  scanPreview.appendChild(wrap);
  scanRecordBtn.hidden = true;
  scanAnalyzeBtn.hidden = false;
  scanAnalyzeBtn.disabled = false;
  scanRemoveBtn.hidden = false;
  scanRemoveBtn.disabled = false;
  scanFileMsg.textContent = "";
  scanFileMsg.className = "msg";
}

function removeScanImage() {
  resetScanState();
  scanFileMsg.textContent = "";
  scanFileMsg.className = "msg";
}

function cancelScanRecording() {
  resetScanState();
  scanFileMsg.textContent = "";
  scanFileMsg.className = "msg";
}

scanRecordBtn.addEventListener("click", () => {
  void startScanRecording();
});
scanStopBtn.addEventListener("click", stopScanRecording);
scanCancelBtn.addEventListener("click", cancelScanRecording);
scanRemoveBtn.addEventListener("click", removeScanImage);
window.addEventListener("pagehide", () => {
  resetScanState();
});

function hideScanResult() {
  const box = document.getElementById("scanResult");
  if (!box) return;
  box.hidden = true;
  box.innerHTML = "";
}

scanAnalyzeBtn.addEventListener("click", async () => {
  if (scanFrames.length !== 3) return;
  const wrap = scanPreview.querySelector(".scan-frame-wrap");
  if (wrap) wrap.classList.add("scanning");
  scanAnalyzeBtn.disabled = true;
  scanRemoveBtn.disabled = true;
  scanFileMsg.textContent = "";
  scanFileMsg.className = "msg";
  const startedAt = Date.now();
  try {
    const result = await api("/api/scan", {
      method: "POST",
      body: {
        frames: scanFrames,
        durationMs: Math.min(
          MAX_SCAN_VIDEO_MS,
          Math.max(1, Math.round(scanRecordedDurationMs))
        ),
      },
    });
    const elapsed = Date.now() - startedAt;
    if (elapsed < 1500) {
      await new Promise((resolve) => setTimeout(resolve, 1500 - elapsed));
    }
    const items = result.items || [];
    currentScan.items = items;
    currentScan.checks = result.checks || {
      sameItem: null,
      correctBin: null,
      thrownInBin: null,
    };
    currentScan.demo = false;
    currentScan.uncertain = !!result.uncertain || result.decision === "pending";
    currentScan.decision =
      result.decision ||
      (currentScan.uncertain
        ? "pending"
        : items.length > 0
          ? "approved"
          : "rejected");
    currentScan.reason = result.reason || result.note || "";
    currentScan.points = Number(result.pointsEarned ?? result.points ?? 0) || 0;
    currentScan.calculatedPoints =
      Number(result.calculatedPoints ?? currentScan.points) || 0;
    currentScan.totalPoints =
      Number(
        result.studentPoints ??
          result.totalPoints ??
          (currentUser !== null ? currentUser.points : 0)
      ) || 0;
    currentScan.cooldownSeconds = Number(result.cooldownSeconds || 0) || 0;
    if (currentUser !== null && result.studentPoints !== undefined) {
      currentUser.points = result.studentPoints;
    }
    scanAnalyzeBtn.hidden = true;
    scanRemoveBtn.hidden = true;
    renderScanResult();
    if (currentScan.decision === "approved") {
      playSound("submissionSuccess");
      loadStats();
      loadLeaderboard();
    } else {
      playSound("scanComplete");
    }
  } catch (err) {
    scanFileMsg.textContent = "ตรวจคลิปไม่สำเร็จ: " + err.message;
    scanFileMsg.className = "msg error";
  } finally {
    if (wrap) wrap.classList.remove("scanning");
    scanAnalyzeBtn.disabled = false;
    scanRemoveBtn.disabled = false;
  }
});

function renderScanResult() {
  const box = document.getElementById("scanResult");
  box.innerHTML = "";
  box.hidden = false;

  const approved =
    currentScan.decision === "approved" && currentScan.items.length > 0;
  const uncertain =
    currentScan.uncertain || currentScan.decision === "pending";
  const rejected = !approved && !uncertain;

  if (uncertain) {
    box.appendChild(
      el(
        "p",
        "demo-banner",
        "AI ไม่แน่ใจหรือไม่พร้อม: " +
          (currentScan.reason || "กรุณาอัดคลิปใหม่") +
          " — ไม่ให้คะแนน กรุณาอัดคลิปใหม่"
      )
    );
  } else if (rejected) {
    box.appendChild(
      el(
        "p",
        "reject-banner",
        "ไม่ผ่านเงื่อนไข — ไม่ให้คะแนน กรุณาอัดคลิปใหม่"
      )
    );
  }
  box.appendChild(
    el(
      "h2",
      "",
      approved
        ? "AI ตรวจผ่าน: ขยะชิ้นเดียวกันและทิ้งถูกถัง"
        : uncertain
          ? "AI ยังตรวจไม่แน่ชัด"
          : "ไม่ผ่านการตรวจ — ไม่ให้คะแนน"
    )
  );

  const checks = currentScan.checks || {};
  const checkItems = [
    ["sameItem", "ขยะชิ้นเดียวกัน"],
    ["correctBin", "ถังถูกประเภท"],
    ["thrownInBin", "ทิ้งลงถังจริง"],
  ];
  if (checkItems.some(([key]) => checks[key] !== null && checks[key] !== undefined)) {
    const checkRow = el("div", "check-row");
    checkItems.forEach(([key, label]) => {
      const value = checks[key];
      const text =
        value === true ? "✓ " + label : value === false ? "✗ " + label : "? " + label;
      const chip = el(
        "span",
        "check-chip " + (value === true ? "ok" : value === false ? "fail" : "unknown"),
        text
      );
      checkRow.appendChild(chip);
    });
    box.appendChild(checkRow);
  }

  currentScan.items.forEach((item) => {
    const category = itemCategory(item);
    const info = categoryInfo(category);
    const row = el("div", "scan-item");
    const iconSpan = iconEl(categoryIcons[category] || "box");
    iconSpan.classList.add("scan-type-icon");

    const left = el("div", "scan-item-info");
    left.append(
      el("span", "scan-item-name", itemLabel(item)),
      el("span", "scan-item-meta", info.label + " • " + info.points + " คะแนน/ชิ้น")
    );
    const binChip = el("span", "bin-chip");
    const binDot = el("span", "bin-dot");
    binDot.style.background = info.color;
    binChip.append(binDot, el("span", "", "ทิ้งใน" + info.bin));
    left.appendChild(binChip);

    const confRow = el("div", "conf-row");
    const track = el("div", "conf-track");
    const bar = el("div", "conf-bar");
    const pct = Math.round((item.confidence || 0) * 100);
    bar.style.width = pct + "%";
    track.appendChild(bar);
    confRow.append(track, el("span", "confidence", "มั่นใจ " + pct + "%"));
    left.appendChild(confRow);

    const countBox = el("div", "scan-count");
    const input = document.createElement("input");
    input.type = "number";
    input.min = "0";
    input.value = item.count;
    input.className = "count-input";
    input.disabled = true;
    countBox.append(el("span", "scan-count-label", "จำนวน (ชิ้น)"), input);

    const itemPoints = Number.isFinite(item.points)
      ? item.points
      : item.count * info.points;
    const subtotal = el("span", "item-points", itemPoints + " คะแนน");
    row.append(iconSpan, left, countBox, subtotal);
    box.appendChild(row);
  });

  if (approved) {
    box.appendChild(
      el(
        "p",
        "total-line",
        "คะแนนที่ได้ครั้งนี้ +" + currentScan.points + " คะแนน"
      )
    );
    box.appendChild(
      el(
        "p",
        "chart-note",
        "คะแนนรวมของคุณ: " + currentScan.totalPoints + " คะแนน"
      )
    );
    if (currentScan.cooldownSeconds > 0) {
      box.appendChild(
        el(
          "p",
          "chart-note",
          "ต้องรอ 5 นาทีก่อนอัดคลิปครั้งถัดไป"
        )
      );
    }
  }
  if (currentScan.reason) {
    box.appendChild(
      el(
        "p",
        "chart-note",
        (approved ? "ผลจาก AI: " : "หมายเหตุ: ") + currentScan.reason
      )
    );
  }

  const retakeBtn = el("button", "btn-primary");
  retakeBtn.append(iconEl("camera"), el("span", "", "อัดคลิปใหม่"));
  retakeBtn.appendChild(el("span", "btn-en", "Record Again"));
  retakeBtn.addEventListener("click", removeScanImage);
  box.appendChild(retakeBtn);
}

let teacherData = null;
let teacherError = "";
let studentSearch = "";

async function loadTeacherData() {
  try {
    const [stats, students] = await Promise.all([
      api("/api/teacher/stats"),
      api("/api/teacher/students"),
    ]);
    teacherData = {
      stats,
      students: students.students || [],
    };
    teacherError = "";
  } catch (err) {
    teacherData = null;
    teacherError = err.message;
  }
}

async function renderTeacher() {
  const area = document.getElementById("teacherArea");
  if (!area) return;
  area.innerHTML = "";
  if (currentUser === null) {
    area.appendChild(
      noticeCard("หน้านี้สำหรับบัญชีครูเท่านั้น — กรุณาเข้าสู่ระบบด้วยบัญชีครู")
    );
    return;
  }
  if (currentUser.role !== "teacher") {
    area.appendChild(
      noticeCard("หน้านี้สำหรับบัญชีครูเท่านั้น นักเรียนไม่สามารถเข้าถึงข้อมูลครูได้")
    );
    return;
  }
  area.appendChild(el("p", "empty", "กำลังโหลดข้อมูล..."));
  await loadTeacherData();
  renderTeacherView(area);
}

function renderTeacherView(area) {
  area.innerHTML = "";
  if (teacherError !== "" || teacherData === null) {
    const card = noticeCard("โหลดข้อมูลครูไม่สำเร็จ: " + (teacherError || "ไม่ทราบสาเหตุ"));
    const retry = el("button", "btn-primary", "ลองอีกครั้ง");
    retry.addEventListener("click", () => renderTeacher());
    card.appendChild(retry);
    area.appendChild(card);
    return;
  }

  const { students } = teacherData;
  const card = el("div", "card student-table-card");
  card.appendChild(el("h2", "", "นักเรียนทั้งหมด (" + students.length + ")"));
  card.appendChild(
    el("p", "chart-note", "เรียงตามคะแนนจากมากไปน้อย • ดูได้อย่างเดียว")
  );

  const search = document.createElement("input");
  search.type = "search";
  search.className = "student-search";
  search.placeholder = "ค้นหาชื่อหรือรหัสนักเรียน";
  search.setAttribute("aria-label", "ค้นหาชื่อหรือรหัสนักเรียน");
  search.value = studentSearch;
  card.appendChild(search);

  const wrap = el("div", "student-table-wrap");
  const table = el("table", "student-table");
  const thead = document.createElement("thead");
  const headRow = document.createElement("tr");
  ["ลำดับ", "ชื่อ-นามสกุล", "รหัสนักเรียน", "คะแนน", "จำนวนภารกิจที่สำเร็จ"].forEach(
    (label) => headRow.appendChild(el("th", "", label))
  );
  thead.appendChild(headRow);
  table.appendChild(thead);
  const tbody = document.createElement("tbody");
  table.appendChild(tbody);
  wrap.appendChild(table);
  card.appendChild(wrap);

  const sorted = [...students]
    .sort(
      (a, b) =>
        (b.points || 0) - (a.points || 0) ||
        String(a.name).localeCompare(String(b.name), "th")
    )
    .map((student, index) => ({ ...student, rank: index + 1 }));

  const emptyRow = (message) => {
    const row = document.createElement("tr");
    const td = el("td", "empty", message);
    td.colSpan = 5;
    row.appendChild(td);
    return row;
  };

  const drawTable = () => {
    tbody.innerHTML = "";
    if (sorted.length === 0) {
      tbody.appendChild(emptyRow("ยังไม่มีนักเรียนในระบบ"));
      return;
    }
    const keyword = studentSearch.trim().toLowerCase();
    const filtered = sorted.filter(
      (student) =>
        keyword === "" ||
        String(student.name || "").toLowerCase().includes(keyword) ||
        String(student.studentId || "").toLowerCase().includes(keyword)
    );
    if (filtered.length === 0) {
      tbody.appendChild(emptyRow("ไม่พบนักเรียนที่ค้นหา"));
      return;
    }
    filtered.forEach((student) => {
      const row = document.createElement("tr");
      [
        ["ลำดับ", String(student.rank), "student-cell-rank"],
        ["ชื่อ-นามสกุล", student.name || "-", "student-cell-name"],
        ["รหัสนักเรียน", student.studentId || "-", "student-cell-id"],
        ["คะแนน", String(student.points || 0), "student-cell-points"],
        [
          "จำนวนภารกิจที่สำเร็จ",
          String(student.completedMissions || 0),
          "student-cell-missions",
        ],
      ].forEach(([label, value, className]) => {
        const td = el("td", className, value);
        td.dataset.label = label;
        row.appendChild(td);
      });
      tbody.appendChild(row);
    });
  };

  search.addEventListener("input", () => {
    studentSearch = search.value;
    drawTable();
  });
  drawTable();
  area.appendChild(card);
}

async function renderProfile() {
  const area = document.getElementById("profileArea");
  if (!area) return;
  area.innerHTML = "";
  if (currentUser === null) {
    area.appendChild(
      noticeCard("ล็อกอินเพื่อดูโปรไฟล์รีไซเคิลของคุณ (ปุ่มเข้าสู่ระบบอยู่มุมขวาบน)")
    );
    return;
  }
  if (currentUser.role !== "student") {
    area.appendChild(
      noticeCard("หน้านี้สำหรับบัญชีนักเรียน — บัญชีครูใช้หน้าตรวจและจัดการงานนักเรียน")
    );
    return;
  }
  try {
    await refreshMe();
  } catch {
  }
  if (currentUser === null) {
    renderAuthArea();
    renderScanner();
    area.appendChild(noticeCard("เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง"));
    return;
  }
  await loadMySubmissions();

  const mine = mySubmissions;
  const myApproved = mine.filter((s) => s.status === "approved");
  const myItems = myApproved.reduce(
    (sum, s) => sum + s.items.reduce((a, i) => a + i.count, 0),
    0
  );
  const contribution = (myItems / RECYCLE_GOAL) * 100;

  const grid = el("div", "grid");
  [
    ["คะแนน EcoPoints รวม", currentUser.points + " คะแนน"],
    ["รายการที่อนุมัติแล้ว", myItems + " ชิ้น"],
    ["สัดส่วนช่วยเป้าหมายโรงเรียน", contribution.toFixed(1) + "%"],
  ].forEach(([label, value]) => {
    const card = el("div", "card stat-card");
    card.append(el("p", "stat-big", value), el("p", "stat-label", label));
    grid.appendChild(card);
  });
  area.appendChild(grid);

  const progressCard = el("div", "card profile-card");
  const schoolItems = publicStats.approvedItems || 0;
  const myProgress = el("div", "progress");
  const myBar = document.createElement("div");
  myBar.style.width = Math.min(100, (myItems / RECYCLE_GOAL) * 100) + "%";
  myProgress.appendChild(myBar);
  const schoolProgress = el("div", "progress");
  const schoolBar = document.createElement("div");
  schoolBar.style.width = Math.min(100, (schoolItems / RECYCLE_GOAL) * 100) + "%";
  schoolProgress.appendChild(schoolBar);
  progressCard.append(
    myProgress,
    el("p", "chart-note", "ความคืบหน้าของฉัน: " + myItems + " / " + RECYCLE_GOAL + " ชิ้น"),
    schoolProgress,
    el("p", "chart-note", "ทั้งโรงเรียน: " + schoolItems + " / " + RECYCLE_GOAL + " ชิ้น"),
    el(
      "p",
      "note-text",
      "เปอร์เซ็นต์นี้คือสัดส่วนการช่วยบรรลุเป้าหมายรีไซเคิล 1,000 ชิ้นต่อเดือนของโรงเรียน ไม่ใช่เปอร์เซ็นต์ของมลพิษที่ลดลง"
    )
  );
  area.appendChild(progressCard);

  const badges = [
    { id: "first-scan", label: "สแกนครั้งแรก", earned: mine.length >= 1 },
    { id: "recycle-10", label: "รีไซเคิล 10 ชิ้น", earned: myItems >= 10 },
    { id: "recycle-30", label: "รีไซเคิล 30 ชิ้น", earned: myItems >= 30 },
    { id: "approved-3", label: "อนุมัติ 3 ครั้ง", earned: myApproved.length >= 3 },
    { id: "points-100", label: "สะสม 100 คะแนน", earned: currentUser.points >= 100 },
  ];
  area.appendChild(el("h2", "section-title", "เหรียญตรารางวัล"));
  const badgeRow = el("div", "btn-row");
  badges.forEach((b) => {
    badgeRow.appendChild(
      el("span", b.earned ? "badge-done" : "badge-locked", b.label + (b.earned ? "" : " (ยังไม่ได้รับ)"))
    );
  });
  area.appendChild(badgeRow);
  syncAchievements(currentUser.id, badges);

  area.appendChild(el("h2", "section-title", "ประวัติการสแกน (" + mine.length + ")"));
  if (mine.length === 0) {
    area.appendChild(
      el("p", "empty", "ยังไม่มีประวัติ — ไปกดสแกนรูปแรกได้ที่หน้าสแกนรีไซเคิล")
    );
  }
  mine.forEach((sub) => {
    const row = el("div", "history-item");
    row.append(
      el("span", "", formatDate(sub.createdAt) + " • " + activitySummary(sub)),
      statusBadge(sub.status, sub.points, sub.reason)
    );
    if (sub.reason) {
      const reasonClass =
        "history-reason" +
        (sub.status === "approved"
          ? " approved"
          : sub.status === "pending"
            ? " pending"
            : "");
      const label =
        sub.status === "rejected"
          ? "เหตุผลที่ไม่ผ่าน: "
          : sub.status === "pending"
            ? "หมายเหตุ: "
            : "เหตุผล: ";
      row.appendChild(el("p", reasonClass, label + sub.reason));
    }
    area.appendChild(row);
  });
}

async function init() {
  localStorage.removeItem("ecoschool_name");
  initFallingLeaves();
  try {
    await refreshMe();
  } catch {
    currentUser = null;
  }
  renderAuthArea();
  renderScanner();
  await Promise.all([loadChallenges(), loadLeaderboard(), loadStats()]);
  await renderProfile();
  await renderTeacher();
}

const mobileMenuBtn = document.getElementById("mobileMenuBtn");
if (mobileMenuBtn) {
  mobileMenuBtn.addEventListener("click", () => {
    const menu = document.getElementById("mobileMenu");
    if (!menu) return;
    const willOpen = menu.hidden;
    menu.hidden = !willOpen;
    mobileMenuBtn.setAttribute("aria-expanded", String(willOpen));
  });
}
document.addEventListener("click", (e) => {
  const menu = document.getElementById("mobileMenu");
  const btn = document.getElementById("mobileMenuBtn");
  if (!menu || menu.hidden || !btn) return;
  if (!menu.contains(e.target) && !btn.contains(e.target)) {
    closeMobileMenu();
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeMobileMenu();
});
window.addEventListener("resize", () => {
  if (window.innerWidth > 768) closeMobileMenu();
});

const soundToggleEl = document.getElementById("soundToggle");
if (soundToggleEl) {
  soundToggleEl.addEventListener("change", (e) => {
    setSoundEnabled(e.target.checked);
  });
}
document.addEventListener("pointerdown", unlockAudio, { passive: true });
document.addEventListener("keydown", unlockAudio);
renderSoundSetting();

document.querySelectorAll("[data-goto]").forEach((node) => {
  node.addEventListener("click", () => showPage(node.dataset.goto));
});

init();
