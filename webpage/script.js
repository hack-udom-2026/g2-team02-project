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
let currentScan = { image: "", items: [], demo: false, scanToken: "", uncertain: false, reason: "" };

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
const wastePoints = {
  "plastic-bottle": { label: "ขวดพลาสติก", points: 3 },
  "plastic-bag": { label: "ถุงพลาสติก", points: 2 },
  "aluminum-can": { label: "กระป๋องอะลูมิเนียม", points: 4 },
  "paper": { label: "กระดาษ", points: 1 },
  "cardboard": { label: "กล่องกระดาษ", points: 2 },
  "glass-bottle": { label: "ขวดแก้ว", points: 3 },
  "metal-container": { label: "ภาชนะโลหะ", points: 3 },
};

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
    const info = wastePoints[item.type];
    return sum + (info ? item.count * info.points : 0);
  }, 0);
}

function summaryText(items) {
  return items
    .map((i) => (wastePoints[i.type] ? wastePoints[i.type].label : i.type) + " " + i.count)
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
};

function iconEl(name) {
  const span = document.createElement("span");
  span.innerHTML = ICONS[name] || ICONS.box;
  return span;
}

const wasteIcons = {
  "plastic-bottle": "droplet",
  "plastic-bag": "bag",
  "aluminum-can": "disc",
  "paper": "file",
  "cardboard": "package",
  "glass-bottle": "wine",
  "metal-container": "box",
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
    await api("/api/auth/signup/teacher", {
      method: "POST",
      body: { name, email, password, teacherId },
    });
    document.getElementById("teacherSignupName").value = "";
    document.getElementById("teacherSignupEmail").value = "";
    document.getElementById("teacherSignupPassword").value = "";
    document.getElementById("teacherSignupCode").value = "";
    finishSignup(email);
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
    pointsText.textContent = "บัญชีครูใช้หน้าครูตรวจเพื่อตรวจงานภารกิจของนักเรียน";
    list.appendChild(
      noticeCard("หน้าภารกิจสำหรับบัญชีนักเรียน — ครูสามารถตรวจงานได้ที่หน้า \"ครูตรวจ\"")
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
    const btn = el("button", "btn-primary mission-action", "ถ่ายรูปส่ง AI ตรวจ");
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
let challengeImage = "";
let challengeModalBusy = false;

const challengeModal = document.getElementById("challengeModal");
const challengeCameraInput = document.getElementById("challengeCameraInput");
const challengeFileInput = document.getElementById("challengeFileInput");
const challengePreviewWrap = document.getElementById("challengePreviewWrap");
const challengePreviewImg = document.getElementById("challengePreviewImg");
const challengePreviewInfo = document.getElementById("challengePreviewInfo");
const challengeSendBtn = document.getElementById("challengeSendBtn");
const challengeModalMsg = document.getElementById("challengeModalMsg");

function clearChallengePreview() {
  challengeImage = "";
  challengePreviewImg.removeAttribute("src");
  challengePreviewWrap.hidden = true;
  challengePreviewInfo.textContent = "";
  challengeSendBtn.hidden = true;
}

function openChallengeModal(challenge) {
  challengeTarget = challenge;
  challengeModalBusy = false;
  challengeCameraInput.value = "";
  challengeFileInput.value = "";
  clearChallengePreview();
  challengeModalMsg.textContent = "";
  challengeModalMsg.className = "msg";
  document.getElementById("challengeModalTitle").textContent = "ส่งงานภารกิจ: " + challenge.title;
  document.getElementById("challengeModalHint").textContent =
    "ถ่ายรูปหรือเลือกรูปผลงานของภารกิจ \"" +
    challenge.title +
    "\" ระบบจะย่อรูปให้ไม่เกิน 500 KB แล้วให้ตรวจตัวอย่างก่อนส่ง";
  challengeModal.hidden = false;
}

function closeChallengeModal() {
  if (challengeModalBusy) return;
  challengeModal.hidden = true;
  challengeTarget = null;
  clearChallengePreview();
}

async function handleChallengeFile(event) {
  const file = event.target.files && event.target.files[0];
  event.target.value = "";
  if (!file) return;
  const okTypes = ["image/jpeg", "image/png", "image/webp"];
  if (!okTypes.includes(file.type)) {
    challengeModalMsg.textContent = "รองรับเฉพาะไฟล์ JPG, PNG และ WEBP เท่านั้น";
    challengeModalMsg.className = "msg error";
    return;
  }
  clearChallengePreview();
  challengeModalMsg.textContent = "กำลังย่อรูป...";
  challengeModalMsg.className = "msg";
  challengeSendBtn.hidden = true;
  const targetAtStart = challengeTarget;
  try {
    const result = await compressImageFile(file, 500 * 1024);
    if (challengeTarget !== targetAtStart) return;
    challengeImage = result.dataUrl;
    challengePreviewImg.src = result.dataUrl;
    challengePreviewWrap.hidden = false;
    challengePreviewInfo.textContent =
      "ขนาดไฟล์ประมาณ " + (result.bytes / 1024).toFixed(1) + " KB (ไม่เกิน 500 KB)";
    challengeSendBtn.hidden = false;
    challengeModalMsg.textContent = "";
    challengeModalMsg.className = "msg";
  } catch (err) {
    if (challengeTarget !== targetAtStart) return;
    challengeModalMsg.textContent = err.message;
    challengeModalMsg.className = "msg error";
  }
}

document.getElementById("challengeCameraBtn").addEventListener("click", () => {
  challengeCameraInput.click();
});
document.getElementById("challengeFileBtn").addEventListener("click", () => {
  challengeFileInput.click();
});
challengeCameraInput.addEventListener("change", handleChallengeFile);
challengeFileInput.addEventListener("change", handleChallengeFile);
document.getElementById("challengeCancelBtn").addEventListener("click", closeChallengeModal);
challengeModal.addEventListener("click", (e) => {
  if (e.target === challengeModal) closeChallengeModal();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !challengeModal.hidden) closeChallengeModal();
});

challengeSendBtn.addEventListener("click", async () => {
  if (challengeTarget === null || challengeImage === "" || challengeModalBusy) return;
  challengeModalBusy = true;
  challengeSendBtn.disabled = true;
  challengeModalMsg.textContent = "กำลังส่งงานให้ครูตรวจ...";
  challengeModalMsg.className = "msg";
  const title = challengeTarget.title;
  const id = challengeTarget.id;
  try {
    const data = await api("/api/challenges/" + id + "/submit", {
      method: "POST",
      body: { image: challengeImage },
    });
    challengeModalBusy = false;
    challengeSendBtn.disabled = false;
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
    } else if (decision.status === "rejected") {
      notice.textContent =
        "ไม่ผ่านภารกิจ \"" +
        title +
        "\": " +
        (decision.reason || "ภาพไม่ตรงกับภารกิจ");
      notice.className = "msg error";
    } else {
      notice.textContent =
        "ส่งงาน \"" +
        title +
        "\" แล้ว รอครูตรวจ" +
        (decision.reason ? " — " + decision.reason : "");
      notice.className = "msg ok";
    }
    if (decision.status === "approved") playSound("teacherApproval");
    await Promise.all([loadChallenges(), loadStats(), loadLeaderboard()]);
    renderProfile();
  } catch (err) {
    challengeModalBusy = false;
    challengeSendBtn.disabled = false;
    challengeModalMsg.textContent = err.message;
    challengeModalMsg.className = "msg error";
  }
});

const uploadZone = document.getElementById("uploadZone");
const scanPreview = document.getElementById("scanPreview");
const scanAnalyzeBtn = document.getElementById("scanAnalyzeBtn");
const scanRemoveBtn = document.getElementById("scanRemoveBtn");
const scanFileMsg = document.getElementById("scanFileMsg");

document.getElementById("scanCameraBtn").addEventListener("click", () => {
  document.getElementById("scanCameraInput").click();
});
document.getElementById("scanFileBtn").addEventListener("click", () => {
  document.getElementById("scanFileInput").click();
});
["scanCameraInput", "scanFileInput"].forEach((id) => {
  document.getElementById(id).addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (file) readFile(file);
  });
});

uploadZone.addEventListener("click", () => {
  document.getElementById("scanFileInput").click();
});
uploadZone.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    document.getElementById("scanFileInput").click();
  }
});
uploadZone.addEventListener("dragover", (e) => {
  e.preventDefault();
  uploadZone.classList.add("drag-over");
});
uploadZone.addEventListener("dragleave", () => uploadZone.classList.remove("drag-over"));
uploadZone.addEventListener("drop", (e) => {
  e.preventDefault();
  uploadZone.classList.remove("drag-over");
  const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (file) readFile(file);
});

function readFile(file) {
  const okTypes = ["image/jpeg", "image/png", "image/webp"];
  if (!okTypes.includes(file.type)) {
    scanFileMsg.textContent = "รองรับเฉพาะไฟล์ JPG, PNG และ WEBP เท่านั้น";
    scanFileMsg.className = "msg error";
    return;
  }
  scanFileMsg.textContent = "";
  scanFileMsg.className = "msg";
  const reader = new FileReader();
  reader.onload = async () => {
    currentScan.image = await shrinkImage(reader.result);
    showScanImage();
  };
  reader.readAsDataURL(file);
}

function showScanImage() {
  uploadZone.hidden = true;
  hideScanResult();
  scanPreview.innerHTML = "";
  const wrap = el("div", "preview-wrap");
  const img = document.createElement("img");
  img.src = currentScan.image;
  img.alt = "รูปขยะที่เลือกไว้";
  const overlay = el("div", "scan-overlay");
  overlay.setAttribute("aria-hidden", "true");
  overlay.innerHTML =
    '<span class="scan-line"></span>' +
    '<p class="scan-loading-text"><span class="dot-spinner"></span>AI is analyzing your waste...</p>';
  wrap.append(img, overlay);
  scanPreview.appendChild(wrap);
  scanAnalyzeBtn.hidden = false;
  scanRemoveBtn.hidden = false;
}

function removeScanImage() {
  currentScan = { image: "", items: [], demo: false, scanToken: "", uncertain: false, reason: "" };
  scanPreview.innerHTML = "";
  scanAnalyzeBtn.hidden = true;
  scanRemoveBtn.hidden = true;
  uploadZone.hidden = false;
  hideScanResult();
  scanFileMsg.textContent = "";
  scanFileMsg.className = "msg";
}
scanRemoveBtn.addEventListener("click", removeScanImage);

function hideScanResult() {
  const box = document.getElementById("scanResult");
  box.hidden = true;
  box.innerHTML = "";
}

function shrinkImage(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const longest = Math.max(img.width || 0, img.height || 0);
        const scale = longest === 0 ? 1 : Math.min(1, 480 / longest);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round((img.width || 480) * scale));
        canvas.height = Math.max(1, Math.round((img.height || 480) * scale));
        const ctx = canvas.getContext && canvas.getContext("2d");
        if (!ctx) return resolve(dataUrl);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.7));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

scanAnalyzeBtn.addEventListener("click", async () => {
  if (currentScan.image === "") return;
  const wrap = scanPreview.querySelector(".preview-wrap");
  if (wrap) wrap.classList.add("scanning");
  scanAnalyzeBtn.disabled = true;
  scanRemoveBtn.disabled = true;
  scanFileMsg.textContent = "";
  scanFileMsg.className = "msg";
  const startedAt = Date.now();
  try {
    const result = await api("/api/scan", {
      method: "POST",
      body: { image: currentScan.image },
    });
    const elapsed = Date.now() - startedAt;
    if (elapsed < 2600) {
      await new Promise((resolve) => setTimeout(resolve, 2600 - elapsed));
    }
    currentScan.items = result.items || [];
    currentScan.demo = false;
    currentScan.scanToken = result.scanToken || "";
    currentScan.uncertain = !!result.uncertain;
    currentScan.reason = result.reason || result.note || "";
    renderScanResult();
    playSound("scanComplete");
  } catch (err) {
    scanFileMsg.textContent = "สแกนไม่สำเร็จ: " + err.message;
    scanFileMsg.className = "msg error";
  } finally {
    if (wrap) wrap.classList.remove("scanning");
    scanAnalyzeBtn.disabled = false;
    scanRemoveBtn.disabled = false;
  }
});

function readCounts(inputs) {
  return inputs.map(({ input, type, confidence }) => ({
    type,
    count: Math.max(0, parseInt(input.value, 10) || 0),
    confidence,
  }));
}

function renderScanResult() {
  const box = document.getElementById("scanResult");
  box.innerHTML = "";
  box.hidden = false;

  if (currentScan.uncertain) {
    box.appendChild(
      el(
        "p",
        "demo-banner",
        "AI ไม่แน่ใจหรือไม่พร้อม: " +
          (currentScan.reason || "กรุณาถ่ายรูปใหม่") +
          " — ระบบจะไม่ให้คะแนน กรุณาถ่ายรูปใหม่"
      )
    );
  }
  box.appendChild(
    el(
      "h2",
      "",
      currentScan.items.length > 0
        ? "ผลที่ AI ตรวจพบ"
        : currentScan.uncertain
          ? "AI ยังระบุประเภทขยะไม่ได้"
          : "AI ไม่พบขยะรีไซเคิลในภาพ"
    )
  );

  currentScan.items.forEach((item) => {
    const info = wastePoints[item.type] || { label: item.type, points: 0 };
    const row = el("div", "scan-item");
    const iconSpan = iconEl(wasteIcons[item.type]);
    iconSpan.classList.add("scan-type-icon");

    const left = el("div", "scan-item-info");
    left.append(
      el("span", "scan-item-name", info.label),
      el("span", "scan-item-meta", info.points + " คะแนน/ชิ้น")
    );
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

    const subtotal = el("span", "item-points", item.count * info.points + " คะแนน");
    row.append(iconSpan, left, countBox, subtotal);
    box.appendChild(row);
  });

  box.appendChild(
    el(
      "p",
      "total-line",
      "รวมประมาณ " +
        itemsPoints(currentScan.items) +
        " คะแนน EcoPoints (ระบบคำนวณจากตารางคะแนน)"
    )
  );
  if (currentScan.reason) {
    box.appendChild(
      el(
        "p",
        "chart-note",
        (currentScan.uncertain ? "หมายเหตุ: " : "ผลจาก AI: ") + currentScan.reason
      )
    );
  }

  if (currentScan.uncertain) {
    const retakeBtn = el("button", "btn-primary");
    retakeBtn.append(iconEl("camera"), el("span", "", "ถ่ายรูปใหม่"));
    retakeBtn.appendChild(el("span", "btn-en", "Retake Photo"));
    retakeBtn.addEventListener("click", removeScanImage);
    box.appendChild(retakeBtn);
    return;
  }
  const sendBtn = el("button", "btn-primary");
  sendBtn.append(iconEl("send"), el("span", "", "ยืนยันผลสแกน"));
  sendBtn.appendChild(el("span", "btn-en", "Confirm Scan"));
  sendBtn.addEventListener("click", sendToTeacher);
  box.appendChild(sendBtn);
}

async function sendToTeacher() {
  if (currentScan.image === "" || currentScan.scanToken === "") return;
  scanFileMsg.textContent = "กำลังส่งผลสแกน...";
  scanFileMsg.className = "msg";
  try {
    const data = await api("/api/submissions", {
      method: "POST",
      body: { image: currentScan.image, scanToken: currentScan.scanToken },
    });
    if (currentUser !== null && data.studentPoints !== undefined) {
      currentUser.points = data.studentPoints;
    }
    const decision = data.decision || { status: "pending", points: 0, reason: "" };
    removeScanImage();
    if (decision.status === "approved") {
      scanFileMsg.textContent =
        "AI อนุมัติแล้ว ได้ +" +
        decision.points +
        " คะแนน" +
        (decision.reason ? " — " + decision.reason : "");
      scanFileMsg.className = "msg ok";
    } else if (decision.status === "rejected") {
      scanFileMsg.textContent =
        "ไม่ผ่าน: " + (decision.reason || "ไม่พบขยะรีไซเคิล");
      scanFileMsg.className = "msg error";
    } else {
      scanFileMsg.textContent =
        "ไม่ผ่าน: " + (decision.reason || "AI ไม่แน่ใจ กรุณาถ่ายรูปใหม่");
      scanFileMsg.className = "msg error";
    }
    if (decision.status === "approved" || decision.status === "pending") {
      playSound("submissionSuccess");
    }
    await Promise.all([loadMySubmissions(), loadStats(), loadLeaderboard()]);
    renderProfile();
  } catch (err) {
    scanFileMsg.textContent = err.message;
    scanFileMsg.className = "msg error";
  }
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

  const { stats, students } = teacherData;
  const statGrid = el("div", "grid admin-stats");
  [
    ["นักเรียนทั้งหมด", stats.totalStudents + " คน"],
    ["งานที่ผ่านแล้ว", stats.approved + " รายการ"],
    ["คะแนนที่มอบแล้ว", stats.totalPoints + " คะแนน"],
  ].forEach(([label, value]) => {
    const card = el("div", "card stat-card");
    card.append(el("p", "stat-big", value), el("p", "stat-label", label));
    statGrid.appendChild(card);
  });
  area.appendChild(statGrid);

  const card = el("div", "card");
  card.appendChild(el("h2", "", "นักเรียนทั้งหมด (" + students.length + ")"));
  card.appendChild(el("p", "chart-note", "เรียงตามคะแนนจากมากไปน้อย"));

  const search = document.createElement("input");
  search.type = "search";
  search.className = "student-search";
  search.placeholder = "ค้นหาชื่อหรือรหัสนักเรียน";
  search.setAttribute("aria-label", "ค้นหานักเรียน");
  search.value = studentSearch;
  card.appendChild(search);

  const listBox = el("div", "student-list");
  card.appendChild(listBox);

  const sorted = [...students].sort(
    (a, b) =>
      (b.points || 0) - (a.points || 0) ||
      String(a.name).localeCompare(String(b.name), "th")
  );

  const drawList = () => {
    listBox.innerHTML = "";
    const keyword = studentSearch.trim().toLowerCase();
    const filtered = sorted.filter(
      (student) =>
        keyword === "" ||
        String(student.name).toLowerCase().includes(keyword) ||
        String(student.studentId || "").toLowerCase().includes(keyword)
    );
    if (filtered.length === 0) {
      listBox.appendChild(el("p", "empty", "ไม่พบนักเรียนที่ค้นหา"));
      return;
    }
    filtered.forEach((student) => {
      const row = el("div", "student-row");
      const info = el("div", "student-info");
      info.append(
        el("span", "student-name", student.name),
        el(
          "span",
          "student-meta",
          "รหัสนักเรียน " + (student.studentId || "-")
        ),
        el(
          "span",
          "student-points",
          (student.points || 0) +
            " EcoPoints • ทำภารกิจสำเร็จ " +
            (student.completedMissions || 0) +
            " ภารกิจ"
        )
      );
      row.appendChild(info);
      listBox.appendChild(row);
    });
  };

  search.addEventListener("input", () => {
    studentSearch = search.value;
    drawList();
  });
  drawList();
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
