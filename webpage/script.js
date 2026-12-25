// ================= localStorage =================
// เก็บข้อมูลลงในเบราว์เซอร์ เพื่อให้ข้อมูลยังอยู่หลังกดรีเฟรชหน้า
function load(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value === null ? fallback : value;
  } catch {
    return fallback; // ถ้าข้อมูลเสียหาย ให้ใช้ค่าเริ่มต้นแทน
  }
}
function save(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

// ================= ระบบสมาชิก (แบบสาธิตในเครื่อง) =================
// หมายเหตุความปลอดภัย: บัญชีเก็บใน localStorage ของเบราว์เซอร์นี้เท่านั้น
// เหมาะสำหรับสาธิตใน Hackathon ไม่ใช่ระบบรักษาความปลอดภัยระดับใช้งานจริง
// ถ้าจะใช้จริง ต้องต่อบริการอย่าง Supabase Auth หรือ API ฝั่ง server แทน
let users = load("ecoschool_users", []);             // บัญชีสมาชิกทั้งหมด
let currentUserId = load("ecoschool_session", null); // บัญชีที่ล็อกอินอยู่ (null = ยังไม่ล็อกอิน)

function currentUser() {
  return users.find((u) => u.id === currentUserId) || null;
}

// สร้าง "เกลือ" (salt) สุ่มมาผสมกับรหัสผ่าน ให้ hash ของแต่ละคนต่างกัน
function makeSalt() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// แปลงรหัสผ่านเป็น hash (SHA-256) ก่อนเก็บ
// เก็บแต่ hash ไม่เก็บรหัสผ่านจริง จึงไม่มีใครเปิดดูรหัสจาก localStorage ได้
async function hashPassword(password, salt) {
  const data = new TextEncoder().encode(salt + password);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(hashBuffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// คีย์ข้อมูลของบัญชีใดก็ได้ (ครูใช้ตอนเพิ่มคะแนนให้นักเรียนคนอื่น)
function userKey(uid, key) {
  return "ecoschool_u" + uid + "_" + key;
}

// คีย์เก็บข้อมูลส่วนตัว: ถ้าล็อกอิน คะแนน/ชาเลนจ์จะแยกตามบัญชี
// ถ้าไม่ได้ล็อกอิน ใช้คีย์เดิมของ "แขก" ตามที่แอปทำมาก่อน ฟีเจอร์เดิมไม่พัง
function dataKey(key) {
  return currentUserId === null ? "ecoschool_" + key : userKey(currentUserId, key);
}

let myPoints = 0; // คะแนนสะสมของคนที่ใช้อยู่ตอนนี้
let doneIds = []; // ชาเลนจ์ที่ทำเสร็จแล้ว
let myName = "";  // ชื่อที่แขกตั้งเอง (ใช้เมื่อไม่ได้ล็อกอิน)

// โหลดข้อมูลของคนที่ใช้อยู่ตอนนี้ (แขก หรือ บัญชีที่ล็อกอิน)
function loadUserData() {
  myPoints = load(dataKey("points"), 0);
  doneIds = load(dataKey("done"), []);
  myName = load(dataKey("name"), "");
  document.getElementById("myName").value = myName;
}

// ================= การนำทางระหว่างหน้า =================
// แสดงเฉพาะหน้าที่เลือก และเปิดไฮไลต์ที่ปุ่มเมนูของหน้านั้น
function showPage(name) {
  // ถ้าล็อกอินอยู่แล้ว ไม่ต้องกลับไปหน้าสมัคร/ล็อกอิน ให้ไปแดชบอร์ดแทน
  if (currentUserId !== null && (name === "login" || name === "signup")) {
    name = "dashboard";
  }
  document.querySelectorAll(".page").forEach((section) => {
    section.classList.toggle("active", section.id === name);
  });
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.goto === name);
  });
  window.scrollTo(0, 0);
}

// ทุกปุ่มที่มี data-goto (เมนู โลโก้ ลิงก์สลับหน้า) จะพาไปหน้าที่ระบุไว้
document.querySelectorAll("[data-goto]").forEach((el) => {
  el.addEventListener("click", () => showPage(el.dataset.goto));
});

// ================= มุมขวาบน: ล็อกอิน / ชื่อผู้ใช้ / ออกจากระบบ =================
// ยังไม่ล็อกอิน: แสดงปุ่ม "เข้าสู่ระบบ" / ล็อกอินแล้ว: แสดงชื่อ + ปุ่มออกจากระบบ
function renderAuthArea() {
  const area = document.getElementById("authArea");
  const user = currentUser();
  area.innerHTML = "";
  if (user === null) {
    const loginBtn = document.createElement("button");
    loginBtn.className = "nav-btn";
    loginBtn.dataset.goto = "login";
    loginBtn.textContent = "เข้าสู่ระบบ";
    loginBtn.addEventListener("click", () => showPage("login"));
    area.appendChild(loginBtn);
  } else {
    const chip = document.createElement("span");
    chip.className = "user-chip";
    chip.textContent = "สวัสดี " + user.name;
    const logoutBtn = document.createElement("button");
    logoutBtn.className = "nav-btn logout-btn";
    logoutBtn.textContent = "ออกจากระบบ";
    logoutBtn.addEventListener("click", logout);
    area.append(chip, logoutBtn);
  }
  // ถ้าล็อกอินอยู่ ซ่อนช่องตั้งชื่อ เพราะใช้ชื่อจากบัญชีแล้ว
  document.getElementById("nameCard").style.display = user === null ? "" : "none";
}

// ================= สมัครสมาชิก =================
// ตรวจทุกช่องให้ครบ อีเมลถูกรูปแบบ รหัสตรงกัน และอีเมลไม่ซ้ำ จึงบันทึกบัญชี
document.getElementById("signupSubmit").addEventListener("click", async () => {
  const name = document.getElementById("signupName").value.trim();
  const studentId = document.getElementById("signupId").value.trim();
  const email = document.getElementById("signupEmail").value.trim().toLowerCase();
  const password = document.getElementById("signupPassword").value;
  const confirm = document.getElementById("signupConfirm").value;
  const msg = document.getElementById("signupMsg");

  // ตรวจว่ากรอกครบทุกช่อง
  if (name === "" || studentId === "" || email === "" || password === "" || confirm === "") {
    msg.textContent = "กรุณากรอกข้อมูลให้ครบทุกช่อง";
    msg.className = "msg error";
    return;
  }
  // ตรวจรูปแบบอีเมลอย่างง่าย (ต้องมี @ และชื่อโดเมน)
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    msg.textContent = "รูปแบบอีเมลไม่ถูกต้อง";
    msg.className = "msg error";
    return;
  }
  // รหัสผ่านต้องยาวพอ
  if (password.length < 6) {
    msg.textContent = "รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร";
    msg.className = "msg error";
    return;
  }
  // รหัสผ่านทั้งสองช่องต้องตรงกัน
  if (password !== confirm) {
    msg.textContent = "รหัสผ่านทั้งสองช่องไม่ตรงกัน";
    msg.className = "msg error";
    return;
  }
  // ห้ามสมัครด้วยอีเมลที่มีคนใช้แล้ว
  if (users.some((u) => u.email === email)) {
    msg.textContent = "อีเมลนี้ถูกใช้สมัครแล้ว";
    msg.className = "msg error";
    return;
  }

  // บันทึกบัญชีใหม่: เก็บแต่ salt และ hash ไม่เก็บรหัสผ่านจริง
  // ถ้าติ๊ก "สมัครเป็นบัญชีครู" จะได้สิทธิ์เข้าหน้าตรวจอนุมัติ
  const salt = makeSalt();
  users.push({
    id: Date.now(),
    name: name,
    studentId: studentId,
    email: email,
    role: document.getElementById("signupTeacher").checked ? "teacher" : "student",
    salt: salt,
    hash: await hashPassword(password, salt),
  });
  save("ecoschool_users", users);
  msg.textContent = "";

  // พาไปหน้าเข้าสู่ระบบ พร้อมกรอกอีเมลไว้ให้แล้ว
  document.getElementById("loginEmail").value = email;
  const loginMsg = document.getElementById("loginMsg");
  loginMsg.textContent = "สร้างบัญชีเรียบร้อย กรอกรหัสผ่านแล้วเข้าสู่ระบบได้เลย";
  loginMsg.className = "msg ok";
  showPage("login");
});

// ================= เข้าสู่ระบบ =================
// เทียบอีเมลกับ hash ของรหัสผ่าน ถูกต้องจึงเข้าสู่ระบบและพาไปแดชบอร์ด
document.getElementById("loginSubmit").addEventListener("click", async () => {
  const email = document.getElementById("loginEmail").value.trim().toLowerCase();
  const password = document.getElementById("loginPassword").value;
  const msg = document.getElementById("loginMsg");

  if (email === "" || password === "") {
    msg.textContent = "กรุณากรอกอีเมลและรหัสผ่าน";
    msg.className = "msg error";
    return;
  }

  const user = users.find((u) => u.email === email);
  // ถ้าอีเมลไม่มีหรือรหัสไม่ถูก แจ้งข้อความเดียวกัน ไม่บอกว่าผิดช่องไหน
  if (user === undefined || (await hashPassword(password, user.salt)) !== user.hash) {
    msg.textContent = "อีเมลหรือรหัสผ่านไม่ถูกต้อง";
    msg.className = "msg error";
    return;
  }

  // ล็อกอินสำเร็จ: จำ session โหลดข้อมูลของบัญชีนี้ แล้วพาไปแดชบอร์ด
  currentUserId = user.id;
  save("ecoschool_session", user.id);
  document.getElementById("loginPassword").value = "";
  msg.textContent = "";
  loadUserData();
  renderAuthArea();
  renderChallenges();
  renderLeaderboard();
  renderScanner();
  renderTeacherReview();
  renderProfile();
  showPage("dashboard");
});

// ================= ออกจากระบบ =================
// ล้าง session กลับไปเป็น "แขก" แล้วโหลดข้อมูลของแขกกลับมา
function logout() {
  currentUserId = null;
  save("ecoschool_session", null);
  loadUserData();
  renderAuthArea();
  renderChallenges();
  renderLeaderboard();
  renderScanner();
  renderTeacherReview();
  renderProfile();
  showPage("home");
}

// ================= แดชบอร์ด (ข้อมูลตัวอย่าง) =================
const months = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย."];
const dashboardData = [
  { chart: "electricityChart", note: "electricityNote", unit: "หน่วย", values: [820, 790, 810, 760, 720, 690] },
  { chart: "waterChart", note: "waterNote", unit: "ลบ.ม.", values: [320, 305, 298, 285, 270, 262] },
  { chart: "wasteChart", note: "wasteNote", unit: "กก.", values: [120, 135, 118, 142, 128, 131] },
];

// วาดกราฟแท่งอย่างง่าย: ยิ่งค่ามากแท่งยิ่งสูง แท่งสุดท้ายเน้นสีเขียว
function drawBarChart(chartId, values) {
  const chart = document.getElementById(chartId);
  const max = Math.max(...values);
  chart.innerHTML = "";
  values.forEach((value, i) => {
    const col = document.createElement("div");
    col.className = "bar-col";

    const valueLabel = document.createElement("span");
    valueLabel.className = "bar-value";
    valueLabel.textContent = value;

    const track = document.createElement("div");
    track.className = "bar-track";
    const bar = document.createElement("div");
    bar.className = "bar" + (i === values.length - 1 ? " green" : "");
    bar.style.height = (value / max) * 100 + "%";
    track.appendChild(bar);

    const label = document.createElement("span");
    label.className = "bar-label";
    label.textContent = months[i];

    col.append(valueLabel, track, label);
    chart.appendChild(col);
  });
}

function renderDashboard() {
  dashboardData.forEach((item) => {
    drawBarChart(item.chart, item.values);
    // แสดงค่าเฉลี่ย 6 เดือนไว้ใต้กราฟ
    const avg = Math.round(item.values.reduce((a, b) => a + b, 0) / item.values.length);
    document.getElementById(item.note).textContent =
      "ค่าเฉลี่ย 6 เดือน: " + avg + " " + item.unit + "/เดือน";
  });
  // ความคืบหน้ารีไซเคิล (ข้อมูลตัวอย่าง 68%)
  const percent = 68;
  document.getElementById("recycleBar").style.width = percent + "%";
  document.getElementById("recycleText").textContent =
    "รีไซเคิลได้แล้ว " + percent + "% ของขยะทั้งหมดในโรงเรียน";
  // สถิติเพิ่มเติมจากการสแกน AI รีไซเคิล
  renderRecycleStats();
  renderRecentActivities();
  renderTopStudents();
  renderHomeStats();
}

// ================= การจัดการขยะ =================
let reports = load("ecoschool_reports", []); // รายงานขยะทั้งหมดเป็นของโรงเรียน (ใช้ร่วมกัน)

// แสดงรายงานที่ส่งแล้ว ตัวใหม่ที่สุดอยู่บนสุด
function renderWasteList() {
  const list = document.getElementById("wasteList");
  list.innerHTML = "";
  if (reports.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "ยังไม่มีรายงาน เป็นคนแรกที่แจ้งปัญหาได้เลย";
    list.appendChild(empty);
    return;
  }
  reports.forEach((r) => {
    const card = document.createElement("div");
    card.className = "report";

    const top = document.createElement("div");
    top.className = "report-top";
    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = r.category;
    const date = document.createElement("span");
    date.className = "report-date";
    date.textContent = r.date;
    top.append(badge, date);

    const text = document.createElement("p");
    text.className = "report-text";
    text.textContent = r.text;

    card.append(top, text);
    list.appendChild(card);
  });
}

// เมื่อกดปุ่มส่งรายงาน: ตรวจว่ากรอกรายละเอียดแล้วจึงบันทึกลง localStorage
document.getElementById("wasteSubmit").addEventListener("click", () => {
  const category = document.getElementById("wasteCategory").value;
  const desc = document.getElementById("wasteDesc").value.trim();
  const msg = document.getElementById("wasteMsg");
  if (desc === "") {
    msg.textContent = "กรุณาใส่รายละเอียดก่อนส่ง";
    msg.className = "msg error";
    return;
  }
  reports.unshift({
    id: Date.now(),
    category: category,
    text: desc,
    date: new Date().toLocaleDateString("th-TH"),
  });
  save("ecoschool_reports", reports);
  document.getElementById("wasteDesc").value = "";
  msg.textContent = "ส่งรายงานเรียบร้อย ขอบคุณที่ช่วยดูแลโรงเรียน";
  msg.className = "msg ok";
  renderWasteList();
});

// ================= ชาเลนจ์รักษ์โลก =================
// รายการชาเลนจ์ดึงจาก API (/api/items) ไม่มีรายการปลอมในไฟล์นี้แล้ว
let challenges = [];

// ขอรายการจากเซิร์ฟเวอร์แล้ววาดการ์ดใหม่
async function loadChallenges() {
  try {
    const response = await fetch("/api/items");
    if (!response.ok) throw new Error("โหลดรายการไม่สำเร็จ");
    challenges = await response.json();
  } catch {
    challenges = []; // ดึงไม่ได้ให้แสดงข้อความแจ้งในหน้าชาเลนจ์ ไม่ใช้ข้อมูลปลอมแทน
  }
  renderChallenges();
}

// วาดการ์ดชาเลนจ์ ชาเลนจ์ที่ทำเสร็จแล้วจะเปลี่ยนปุ่มเป็นป้ายสีเขียว
function renderChallenges() {
  const list = document.getElementById("challengeList");
  list.innerHTML = "";
  if (challenges.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "ยังไม่มีชาเลนจ์จากเซิร์ฟเวอร์ — ตรวจว่ารัน npm run dev ไว้แล้วลองรีเฟรชหน้า";
    list.appendChild(empty);
  }
  challenges.forEach((c) => {
    const isDone = doneIds.includes(c.id);
    const card = document.createElement("div");
    card.className = "card";

    const title = document.createElement("h2");
    title.textContent = c.title;
    const desc = document.createElement("p");
    desc.className = "challenge-desc";
    desc.textContent = c.desc;

    const bottom = document.createElement("div");
    bottom.className = "challenge-bottom";
    const points = document.createElement("span");
    points.className = "challenge-points";
    points.textContent = "+" + c.points + " คะแนน";

    if (isDone) {
      const done = document.createElement("span");
      done.className = "badge-done";
      done.textContent = "ทำเสร็จแล้ว";
      bottom.append(done, points);
    } else {
      const btn = document.createElement("button");
      btn.className = "btn-primary";
      btn.textContent = "ทำเสร็จแล้ว";
      btn.addEventListener("click", () => completeChallenge(c));
      bottom.append(btn, points);
    }

    card.append(title, desc, bottom);
    list.appendChild(card);
  });
  document.getElementById("myPointsText").textContent =
    "คะแนนสะสมของคุณ: " + myPoints + " คะแนน";
}

// ทำชาเลนจ์เสร็จ = บันทึกสถานะ เพิ่มคะแนน แล้วอัปเดตกระดานคะแนนด้วย
// บันทึกผ่าน dataKey จึงแยกตามบัญชีของคนที่ล็อกอินอยู่
function completeChallenge(challenge) {
  doneIds.push(challenge.id);
  myPoints += challenge.points;
  save(dataKey("done"), doneIds);
  save(dataKey("points"), myPoints);
  renderChallenges();
  renderLeaderboard();
}

// ================= กระดานคะแนน =================
// นักเรียนตัวอย่าง (ข้อมูลสาธิต): points = คะแนนรวม, activities = จำนวนกิจกรรมรีไซเคิลที่อนุมัติ
const sampleStudents = [
  { name: "แพรวา", points: 45, activities: 12 },
  { name: "เจมส์", points: 40, activities: 10 },
  { name: "มะลิ", points: 35, activities: 8 },
  { name: "ต้นกล้า", points: 30, activities: 6 },
  { name: "บีม", points: 25, activities: 5 },
];

// ชื่อแถวของเรา: ถ้าล็อกอินใช้ชื่อจากบัญชี ถ้าเป็นแขกใช้ชื่อที่ตั้งเอง
function myDisplayName() {
  const user = currentUser();
  return user !== null ? user.name : myName || "คุณ";
}

// จำนวนครั้งที่นักเรียนคนนี้มีผลสแกนถูกอนุมัติ
function approvedCountFor(uid) {
  return submissions.filter((s) => s.userId === uid && s.status === "approved").length;
}

// รวมนักเรียนตัวอย่าง + นักเรียนที่สมัครจริง (ไม่รวมบัญชีครู) แล้วเรียงคะแนนมากไปน้อย
// ใช้ร่วมกันทั้งตารางกระดานคะแนน และการ์ด "นักเรียนแนวหน้า" ในแดชบอร์ด
function leaderboardRows() {
  const rows = sampleStudents.map((s) => ({
    name: s.name, points: s.points, activities: s.activities, me: false,
  }));
  users
    .filter((u) => u.role !== "teacher")
    .forEach((u) => {
      rows.push({
        name: u.name,
        points: load(userKey(u.id, "points"), 0),
        activities: approvedCountFor(u.id),
        me: u.id === currentUserId,
      });
    });
  if (currentUserId === null) {
    rows.push({ name: myDisplayName(), points: myPoints, activities: 0, me: true });
  }
  rows.sort((a, b) => b.points - a.points);
  return rows;
}

// วาดตารางกระดานคะแนน: อันดับ ชื่อ กิจกรรมรีไซเคิล คะแนน
function renderLeaderboard() {
  const body = document.getElementById("leaderBody");
  body.innerHTML = "";
  leaderboardRows().forEach((student, i) => {
    const row = document.createElement("tr");
    if (student.me) row.className = "me"; // ไฮไลต์แถวของเรา
    const rank = document.createElement("td");
    rank.className = "rank";
    rank.textContent = i + 1;
    const name = document.createElement("td");
    name.textContent = student.name;
    const activities = document.createElement("td");
    activities.textContent = student.activities + " ครั้ง";
    const points = document.createElement("td");
    points.textContent = student.points;
    row.append(rank, name, activities, points);
    body.appendChild(row);
  });
}

// ปุ่มบันทึกชื่อ (ใช้เมื่อไม่ได้ล็อกอิน) เพื่อแสดงชื่อเราบนกระดานคะแนน
document.getElementById("saveName").addEventListener("click", () => {
  const input = document.getElementById("myName");
  const msg = document.getElementById("nameMsg");
  myName = input.value.trim();
  if (myName === "") {
    msg.textContent = "กรุณาพิมพ์ชื่อก่อนกดบันทึก";
    msg.className = "msg error";
    return;
  }
  save(dataKey("name"), myName);
  msg.textContent = "บันทึกชื่อเรียบร้อย";
  msg.className = "msg ok";
  renderLeaderboard();
});

// ================= AI สแกนรีไซเคิล (โหมดสาธิต) =================
// ความจริงเรื่อง AI: ยังไม่ได้ต่อบริการ AI จริง การวิเคราะห์ภาพเป็น "โหมดสาธิต"
// หน้าเว็บขอผลวิเคราะห์จาก API ฝั่งเซิร์ฟเวอร์ (/api/scan) ซึ่งตอบผลตัวอย่างกลับมา
// ถ้าจะใช้ AI จริง ให้ต่อบริการ AI ที่ api/index.js ฝั่งเซิร์ฟเวอร์เท่านั้น (ห้ามใส่ key ในหน้าเว็บ)

const RECYCLE_GOAL = 1000; // เป้าหมายรีไซเคิลของโรงเรียนต่อเดือน (ข้อมูลสาธิต)

// ตารางคะแนนต่อชิ้น + ชื่อภาษาไทยของขยะแต่ละประเภท
const wastePoints = {
  "plastic-bottle": { label: "ขวดพลาสติก", points: 3 },
  "plastic-bag": { label: "ถุงพลาสติก", points: 2 },
  "aluminum-can": { label: "กระป๋องอะลูมิเนียม", points: 4 },
  "paper": { label: "กระดาษ", points: 1 },
  "cardboard": { label: "กล่องกระดาษ", points: 2 },
  "glass-bottle": { label: "ขวดแก้ว", points: 3 },
  "metal-container": { label: "ภาชนะโลหะ", points: 3 },
};

// คะแนนรวม = จำนวนชิ้น x คะแนนต่อชิ้น ของทุกประเภท
function itemsPoints(items) {
  return items.reduce((sum, item) => {
    const info = wastePoints[item.type];
    return sum + (info ? item.count * info.points : 0);
  }, 0);
}

let submissions = load("ecoschool_submissions", []); // ภาพทุกใบที่ส่งให้ครูตรวจ
let currentScan = { image: "", items: [], demo: false }; // ภาพที่กำลังสแกนอยู่หน้านี้

// ---- 1) เลือกรูป: กล้อง หรือ ไฟล์ แล้วแสดงพรีวิว ----
document.getElementById("scanCameraBtn").addEventListener("click", () => {
  document.getElementById("scanCameraInput").click();
});
document.getElementById("scanFileBtn").addEventListener("click", () => {
  document.getElementById("scanFileInput").click();
});
["scanCameraInput", "scanFileInput"].forEach((id) => {
  document.getElementById(id).addEventListener("change", () => handleScanInput(document.getElementById(id)));
});

// ตรวจชนิดไฟล์ (JPG/PNG/WEBP) แล้วอ่านรูปมาแสดงพรีวิวก่อนส่ง
function handleScanInput(input) {
  const msg = document.getElementById("scanFileMsg");
  const file = input.files && input.files[0];
  input.value = ""; // เคลียร์เพื่อให้เลือกไฟล์เดิมซ้ำได้
  if (!file) return;
  const okTypes = ["image/jpeg", "image/png", "image/webp"];
  if (!okTypes.includes(file.type)) {
    msg.textContent = "รองรับเฉพาะไฟล์ JPG, PNG และ WEBP เท่านั้น";
    msg.className = "msg error";
    return;
  }
  msg.textContent = "";
  const reader = new FileReader();
  reader.onload = async () => {
    currentScan.image = await shrinkImage(reader.result); // ย่อภาพก่อนเก็บ
    const preview = document.getElementById("scanPreview");
    preview.innerHTML = "";
    const img = document.createElement("img");
    img.src = currentScan.image;
    preview.appendChild(img);
    document.getElementById("scanAnalyzeBtn").hidden = false;
  };
  reader.readAsDataURL(file);
}

// ย่อภาพไม่เกิน 480px ก่อนเก็บลง localStorage จะได้ไม่เปลืองพื้นที่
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
        if (!ctx) return resolve(dataUrl); // ถ้าใช้ canvas ไม่ได้ ใช้ภาพเดิม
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

// ---- 2) ส่งภาพให้วิเคราะห์ (ผ่าน API ฝั่งเซิร์ฟเวอร์ /api/scan) ----
document.getElementById("scanAnalyzeBtn").addEventListener("click", async () => {
  if (currentScan.image === "") return;
  const btn = document.getElementById("scanAnalyzeBtn");
  const msg = document.getElementById("scanFileMsg");
  btn.disabled = true;
  btn.textContent = "กำลังวิเคราะห์...";
  try {
    const response = await fetch("/api/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image: currentScan.image }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "วิเคราะห์ไม่สำเร็จ");
    currentScan.items = result.items;
    currentScan.demo = !!result.demo;
    renderScanResult();
  } catch (err) {
    msg.textContent = "ส่งภาพให้ AI ไม่สำเร็จ: " + err.message;
    msg.className = "msg error";
  } finally {
    btn.disabled = false;
    btn.textContent = "ส่งภาพให้ AI วิเคราะห์";
  }
});

// อ่านจำนวนจากช่องที่ผู้ใช้แก้ (ถ้าไม่ใช่ตัวเลข ถือเป็น 0)
function readCounts(inputs) {
  return inputs.map(({ input, type, confidence }) => ({
    type: type,
    count: Math.max(0, parseInt(input.value, 10) || 0),
    confidence: confidence,
  }));
}

// แสดงผลวิเคราะห์: ประเภท คะแนนต่อชิ้น ความมั่นใจ + ช่องแก้จำนวน และคะแนนรวม
function renderScanResult() {
  const box = document.getElementById("scanResult");
  box.innerHTML = "";
  box.hidden = false;

  // ป้ายเตือนชัดเจนว่าเป็นโหมดสาธิต (ยังไม่ได้ต่อ AI จริง)
  if (currentScan.demo) {
    const banner = document.createElement("p");
    banner.className = "demo-banner";
    banner.textContent =
      "โหมดสาธิต: ยังไม่ได้ต่อบริการ AI จริง ผลวิเคราะห์ด้านล่างเป็นผลตัวอย่าง";
    box.appendChild(banner);
  }

  const heading = document.createElement("h2");
  heading.textContent = "ผลที่ตรวจพบ (แก้จำนวนได้ถ้าไม่ตรง)";
  box.appendChild(heading);

  const inputs = [];
  const subtotals = [];
  currentScan.items.forEach((item) => {
    const info = wastePoints[item.type] || { label: item.type, points: 0 };
    const row = document.createElement("div");
    row.className = "scan-item";

    const left = document.createElement("div");
    left.className = "scan-item-info";
    const label = document.createElement("span");
    label.textContent = info.label;
    const per = document.createElement("span");
    per.className = "confidence";
    per.textContent = info.points + " คะแนน/ชิ้น • มั่นใจ " + Math.round(item.confidence * 100) + "%";
    left.append(label, per);

    const input = document.createElement("input");
    input.type = "number";
    input.min = "0";
    input.value = item.count;
    input.className = "count-input";

    const subtotal = document.createElement("span");
    subtotal.className = "item-points";
    subtotal.textContent = item.count * info.points + " คะแนน";

    inputs.push({ input: input, type: item.type, confidence: item.confidence });
    subtotals.push({ subtotal: subtotal, points: info.points });
    row.append(left, input, subtotal);
    box.appendChild(row);
  });

  // แก้จำนวนแล้ว คะแนนรวมและคะแนนย่อยอัปเดตทันที
  const total = document.createElement("p");
  total.className = "total-line";
  const updateTotal = () => {
    const counts = readCounts(inputs);
    total.textContent =
      "รวมประมาณ " + itemsPoints(counts) + " คะแนน EcoPoints (ยังไม่นับ รอครูอนุมัติ)";
    subtotals.forEach((s, i) => {
      s.subtotal.textContent = counts[i].count * s.points + " คะแนน";
    });
  };
  inputs.forEach(({ input }) => input.addEventListener("input", updateTotal));
  updateTotal();
  box.appendChild(total);

  const sendBtn = document.createElement("button");
  sendBtn.className = "btn-primary";
  sendBtn.textContent = "ส่งให้ครูตรวจสอบ";
  sendBtn.addEventListener("click", () => sendToTeacher(readCounts(inputs)));
  box.appendChild(sendBtn);
}

// ---- 3) ส่งผลให้ครูตรวจ: สถานะ "รอตรวจ" ยังไม่ได้คะแนน ----
function sendToTeacher(correctedItems) {
  if (currentScan.image === "" || correctedItems.length === 0) return;
  const user = currentUser();
  submissions.unshift({
    id: Date.now(),
    userId: currentUserId,
    studentName: user !== null ? user.name : "แขก",
    image: currentScan.image,
    items: correctedItems,
    status: "pending",
    points: 0,
    date: new Date().toLocaleDateString("th-TH"),
  });
  save("ecoschool_submissions", submissions);

  // เคลียร์หน้าสแกนกลับต้นเพื่อรับรูปใหม่
  currentScan = { image: "", items: [], demo: false };
  document.getElementById("scanPreview").innerHTML = "";
  document.getElementById("scanAnalyzeBtn").hidden = true;
  const resultEl = document.getElementById("scanResult");
  resultEl.hidden = true;
  resultEl.innerHTML = "";
  const msg = document.getElementById("scanFileMsg");
  msg.textContent = "ส่งให้ครูตรวจแล้ว ติดตามสถานะได้ที่หน้าโปรไฟล์";
  msg.className = "msg ok";
  renderProfile();
  renderTeacherReview();
}

// หน้าสแกน: ต้องล็อกอินก่อนถึงสแกนได้
function renderScanner() {
  document.getElementById("scannerLoginNote").hidden = currentUserId !== null;
  document.getElementById("scannerArea").hidden = currentUserId === null;
}

// ---- 4) หน้าครู: ดูภาพ แก้จำนวน อนุมัติ/ปฏิเสธ ----
function renderTeacherReview() {
  const area = document.getElementById("teacherArea");
  const user = currentUser();
  area.innerHTML = "";
  if (user === null || user.role !== "teacher") {
    const notice = document.createElement("div");
    notice.className = "card";
    notice.textContent =
      "หน้านี้สำหรับบัญชีครูเท่านั้น — สมัครหรือล็อกอินด้วยบัญชีครู (ติ๊กที่หน้าสมัคร) เพื่อทดสอบการอนุมัติ";
    area.appendChild(notice);
    return;
  }

  const pending = submissions.filter((s) => s.status === "pending");
  const pendingTitle = document.createElement("h2");
  pendingTitle.className = "section-title";
  pendingTitle.textContent = "รอตรวจ (" + pending.length + ")";
  area.appendChild(pendingTitle);
  if (pending.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "ยังไม่มีภาพรอตรวจ";
    area.appendChild(empty);
  }
  pending.forEach((sub) => area.appendChild(teacherPendingCard(sub)));

  const reviewed = submissions.filter((s) => s.status !== "pending");
  const reviewedTitle = document.createElement("h2");
  reviewedTitle.className = "section-title";
  reviewedTitle.textContent = "ตรวจแล้ว";
  area.appendChild(reviewedTitle);
  if (reviewed.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "ยังไม่มีประวัติการตรวจ";
    area.appendChild(empty);
  }
  reviewed.forEach((sub) => {
    const row = document.createElement("div");
    row.className = "review-history";
    const left = document.createElement("span");
    left.textContent = sub.studentName + " • " + sub.date + " • " + summaryText(sub.items);
    const right = document.createElement("span");
    right.textContent =
      sub.status === "approved" ? "อนุมัติแล้ว +" + sub.points + " คะแนน" : "ปฏิเสธแล้ว";
    row.append(left, right);
    area.appendChild(row);
  });
}

// การ์ดรอตรวจ 1 ใบ: ภาพ + รายการที่ตรวจพบ + ช่องแก้จำนวน + ปุ่มอนุมัติ/ปฏิเสธ
function teacherPendingCard(sub) {
  const card = document.createElement("div");
  card.className = "card review-card";

  const photo = document.createElement("img");
  photo.className = "review-photo";
  photo.src = sub.image;
  photo.alt = "ภาพที่นักเรียนส่ง";
  card.appendChild(photo);

  const who = document.createElement("p");
  who.className = "history-summary";
  who.textContent = "นักเรียน: " + sub.studentName + " • " + sub.date;
  card.appendChild(who);

  // แถวแก้จำนวนของแต่ละประเภทที่ตรวจพบ
  const inputs = [];
  sub.items.forEach((item) => {
    const info = wastePoints[item.type] || { label: item.type, points: 0 };
    const row = document.createElement("div");
    row.className = "review-item";
    const label = document.createElement("span");
    label.textContent = info.label + " (" + info.points + " คะแนน/ชิ้น)";
    const input = document.createElement("input");
    input.type = "number";
    input.min = "0";
    input.value = item.count;
    input.className = "count-input";
    inputs.push({ input: input, type: item.type, confidence: item.confidence });
    row.append(label, input);
    card.appendChild(row);
  });

  const totalEl = document.createElement("p");
  totalEl.className = "review-total";
  totalEl.textContent = "รวม " + itemsPoints(sub.items) + " คะแนน";
  card.appendChild(totalEl);

  // ครูแก้จำนวนแล้ว คะแนนรวมอัปเดตทันที
  inputs.forEach(({ input }) => {
    input.addEventListener("input", () => {
      totalEl.textContent = "รวม " + itemsPoints(readCounts(inputs)) + " คะแนน";
    });
  });

  const btnRow = document.createElement("div");
  btnRow.className = "btn-row";
  const approveBtn = document.createElement("button");
  approveBtn.className = "btn-primary";
  approveBtn.textContent = "อนุมัติ";
  approveBtn.addEventListener("click", () => reviewSubmission(sub.id, "approved", readCounts(inputs)));
  const rejectBtn = document.createElement("button");
  rejectBtn.className = "btn-danger";
  rejectBtn.textContent = "ปฏิเสธ";
  rejectBtn.addEventListener("click", () => reviewSubmission(sub.id, "rejected", sub.items));
  btnRow.append(approveBtn, rejectBtn);
  card.appendChild(btnRow);

  return card;
}

// ---- 5) ให้คะแนนครั้งเดียว: เช็คสถานะ "รอตรวจ" ก่อนเสมอ ----
// อนุมัติเท่านั้นที่ได้คะแนน และคะแนนบวกเข้าบัญชีของนักเรียนที่ส่งภาพ ไม่ใช่บัญชีครู
function reviewSubmission(id, decision, correctedItems) {
  const sub = submissions.find((s) => s.id === id);
  if (sub === undefined || sub.status !== "pending") return; // กันให้คะแนนซ้ำ
  if (decision === "approved") {
    sub.items = correctedItems;
    sub.points = itemsPoints(correctedItems);
    sub.status = "approved";
    const key = userKey(sub.userId, "points");
    save(key, load(key, 0) + sub.points);
  } else {
    sub.status = "rejected";
    sub.points = 0;
  }
  save("ecoschool_submissions", submissions);
  if (sub.userId === currentUserId) loadUserData(); // เผื่อกรณีตรวจของตัวเอง
  renderTeacherReview();
  renderLeaderboard();
  renderDashboard();
  renderProfile();
}

// สรุปรายการเป็นข้อความสั้น ๆ เช่น "ขวดพลาสติก 2, กระดาษ 5"
function summaryText(items) {
  return items
    .map((i) => (wastePoints[i.type] ? wastePoints[i.type].label : i.type) + " " + i.count)
    .join(", ");
}

// ป้ายสถานะ: รอตรวจ / อนุมัติ / ปฏิเสธ
function statusBadge(status, points) {
  const badge = document.createElement("span");
  if (status === "approved") {
    badge.className = "badge-done";
    badge.textContent = "อนุมัติ +" + points + " คะแนน";
  } else if (status === "rejected") {
    badge.className = "badge-rejected";
    badge.textContent = "ปฏิเสธ";
  } else {
    badge.className = "badge";
    badge.textContent = "รอตรวจ";
  }
  return badge;
}

// ---- 6) สถิติรีไซเคิลของโรงเรียน (แดชบอร์ด + หน้าแรก) ----
// นับชิ้นรีไซเคิลจากผลสแกนที่อนุมัติแล้วทั้งโรงเรียน
function approvedItemsCount() {
  return submissions
    .filter((s) => s.status === "approved")
    .reduce((sum, s) => sum + s.items.reduce((a, i) => a + i.count, 0), 0);
}

function renderRecycleStats() {
  const approved = submissions.filter((s) => s.status === "approved");
  const items = approvedItemsCount();
  const points = approved.reduce((sum, s) => sum + s.points, 0);

  // หาวัสดุที่รีไซเคิลมากที่สุด
  const byType = {};
  approved.forEach((s) =>
    s.items.forEach((i) => {
      byType[i.type] = (byType[i.type] || 0) + i.count;
    })
  );
  let topType = "ยังไม่มีข้อมูล";
  let maxCount = 0;
  Object.keys(byType).forEach((type) => {
    if (byType[type] > maxCount) {
      maxCount = byType[type];
      topType = (wastePoints[type] ? wastePoints[type].label : type) + " " + byType[type] + " ชิ้น";
    }
  });

  // นับนักเรียนที่เคยส่งภาพ (ไม่นับซ้ำบัญชี)
  const participants = new Set(submissions.map((s) => s.userId)).size;

  document.getElementById("schoolRecycleBar").style.width =
    Math.min(100, (items / RECYCLE_GOAL) * 100) + "%";
  document.getElementById("schoolRecycleText").textContent =
    "รีไซเคิลอนุมัติแล้ว " + items + " / " + RECYCLE_GOAL + " ชิ้น (เป้าหมายต่อเดือน ข้อมูลสาธิต)";

  const statsEl = document.getElementById("recycleStats");
  statsEl.innerHTML = "";
  [
    ["คะแนนรีไซเคิลรวม (อนุมัติแล้ว)", points + " คะแนน"],
    ["วัสดุที่รีไซเคิลมากที่สุด", topType],
    ["นักเรียนที่ร่วมส่งภาพ", participants + " คน"],
  ].forEach(([label, value]) => {
    const li = document.createElement("li");
    const left = document.createElement("span");
    left.textContent = label;
    const right = document.createElement("span");
    right.className = "stat-value";
    right.textContent = value;
    li.append(left, right);
    statsEl.appendChild(li);
  });
}

// กิจกรรมล่าสุด: ผลสแกน 5 รายการล่าสุด พร้อมสถานะ
function renderRecentActivities() {
  const box = document.getElementById("recentActivities");
  box.innerHTML = "";
  const recent = submissions.slice(0, 5);
  if (recent.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "ยังไม่มีกิจกรรม — เริ่มต้นที่หน้าสแกนรีไซเคิลได้เลย";
    box.appendChild(empty);
    return;
  }
  recent.forEach((sub) => {
    const row = document.createElement("div");
    row.className = "history-item";
    const left = document.createElement("span");
    left.textContent = sub.date + " • " + sub.studentName + " • " + summaryText(sub.items);
    row.append(left, statusBadge(sub.status, sub.points));
    box.appendChild(row);
  });
}

// นักเรียนแนวหน้า: 3 อันดับแรกจากกระดานคะแนน
function renderTopStudents() {
  const box = document.getElementById("topStudents");
  box.innerHTML = "";
  leaderboardRows()
    .slice(0, 3)
    .forEach((student, i) => {
      const li = document.createElement("li");
      const left = document.createElement("span");
      left.textContent = "อันดับ " + (i + 1) + " • " + student.name;
      const right = document.createElement("span");
      right.className = "stat-value";
      right.textContent = student.points + " คะแนน";
      li.append(left, right);
      box.appendChild(li);
    });
}

// ตัวเลขขยะรีไซเคิลบนหน้าแรก (ข้อมูลจริงจากการสแกน ตัวอื่นเป็นตัวอย่าง)
function renderHomeStats() {
  document.getElementById("homeRecycledCount").textContent = approvedItemsCount();
}

// ---- 7) โปรไฟล์นักเรียน: คะแนน รายการ เหรียญตรา ประวัติการสแกน ----
function renderProfile() {
  const area = document.getElementById("profileArea");
  area.innerHTML = "";
  const user = currentUser();
  if (user === null) {
    const notice = document.createElement("div");
    notice.className = "card";
    notice.textContent = "ล็อกอินเพื่อดูโปรไฟล์รีไซเคิลของคุณ (ปุ่มเข้าสู่ระบบอยู่มุมขวาบน)";
    area.appendChild(notice);
    return;
  }

  const mine = submissions.filter((s) => s.userId === currentUserId);
  const myApproved = mine.filter((s) => s.status === "approved");
  const myItems = myApproved.reduce(
    (sum, s) => sum + s.items.reduce((a, i) => a + i.count, 0),
    0
  );
  // สัดส่วนช่วยเป้าหมายรีไซเคิลของโรงเรียน (ไม่ใช่เปอร์เซ็นต์มลพิษที่ลดได้)
  const contribution = (myItems / RECYCLE_GOAL) * 100;

  // การ์ดสถิติ 3 ใบ
  const grid = document.createElement("div");
  grid.className = "grid";
  [
    ["คะแนน EcoPoints รวม", myPoints + " คะแนน"],
    ["รายการที่อนุมัติแล้ว", myItems + " ชิ้น"],
    ["สัดส่วนช่วยเป้าหมายโรงเรียน", contribution.toFixed(1) + "%"],
  ].forEach(([label, value]) => {
    const card = document.createElement("div");
    card.className = "card stat-card";
    const big = document.createElement("p");
    big.className = "stat-big";
    big.textContent = value;
    const small = document.createElement("p");
    small.className = "stat-label";
    small.textContent = label;
    card.append(big, small);
    grid.appendChild(card);
  });
  area.appendChild(grid);

  // แถบความคืบหน้า: ของฉัน และ ทั้งโรงเรียน
  const progressCard = document.createElement("div");
  progressCard.className = "card profile-card";
  const schoolItems = approvedItemsCount();

  const myProgress = document.createElement("div");
  myProgress.className = "progress";
  const myBar = document.createElement("div");
  myBar.style.width = Math.min(100, (myItems / RECYCLE_GOAL) * 100) + "%";
  myProgress.appendChild(myBar);

  const schoolProgress = document.createElement("div");
  schoolProgress.className = "progress";
  const schoolBar = document.createElement("div");
  schoolBar.style.width = Math.min(100, (schoolItems / RECYCLE_GOAL) * 100) + "%";
  schoolProgress.appendChild(schoolBar);

  const p1 = document.createElement("p");
  p1.className = "chart-note";
  p1.textContent = "ความคืบหน้าของฉัน: " + myItems + " / " + RECYCLE_GOAL + " ชิ้น";
  const p2 = document.createElement("p");
  p2.className = "chart-note";
  p2.textContent = "ทั้งโรงเรียน: " + schoolItems + " / " + RECYCLE_GOAL + " ชิ้น";
  const note = document.createElement("p");
  note.className = "note-text";
  note.textContent =
    "เปอร์เซ็นต์นี้คือสัดส่วนการช่วยบรรลุเป้าหมายรีไซเคิล 1,000 ชิ้นต่อเดือนของโรงเรียน ไม่ใช่เปอร์เซ็นต์ของมลพิษที่ลดลง";
  progressCard.append(myProgress, p1, schoolProgress, p2, note);
  area.appendChild(progressCard);

  // เหรียญตรารางวัล (ได้เมื่อทำตามเงื่อนไข)
  const badges = [
    { label: "สแกนครั้งแรก", earned: mine.length >= 1 },
    { label: "รีไซเคิล 10 ชิ้น", earned: myItems >= 10 },
    { label: "รีไซเคิล 30 ชิ้น", earned: myItems >= 30 },
    { label: "อนุมัติ 3 ครั้ง", earned: myApproved.length >= 3 },
    { label: "สะสม 100 คะแนน", earned: myPoints >= 100 },
  ];
  const badgeTitle = document.createElement("h2");
  badgeTitle.className = "section-title";
  badgeTitle.textContent = "เหรียญตรารางวัล";
  area.appendChild(badgeTitle);
  const badgeRow = document.createElement("div");
  badgeRow.className = "btn-row";
  badges.forEach((b) => {
    const chip = document.createElement("span");
    chip.className = b.earned ? "badge-done" : "badge-locked";
    chip.textContent = b.label + (b.earned ? "" : " (ยังไม่ได้รับ)");
    badgeRow.appendChild(chip);
  });
  area.appendChild(badgeRow);

  // ประวัติการสแกนทั้งหมด (รวมที่รอตรวจและถูกปฏิเสธ)
  const historyTitle = document.createElement("h2");
  historyTitle.className = "section-title";
  historyTitle.textContent = "ประวัติการสแกน (" + mine.length + ")";
  area.appendChild(historyTitle);
  if (mine.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = "ยังไม่มีประวัติ — ไปกดสแกนรูปแรกได้ที่หน้าสแกนรีไซเคิล";
    area.appendChild(empty);
  }
  mine.forEach((sub) => {
    const row = document.createElement("div");
    row.className = "history-item";
    const left = document.createElement("span");
    left.textContent = sub.date + " • " + summaryText(sub.items);
    row.append(left, statusBadge(sub.status, sub.points));
    area.appendChild(row);
  });
}

// ================= เริ่มต้นแอป =================
loadUserData();
renderAuthArea();
renderDashboard();
renderWasteList();
loadChallenges();
renderLeaderboard();
renderScanner();
renderTeacherReview();
renderProfile();
