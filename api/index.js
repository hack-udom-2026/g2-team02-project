import express from "express";
import { createServer } from "node:http";
import { httpServerHandler } from "cloudflare:node";
import { env } from "cloudflare:workers";

const app = express();
app.use(express.json());

// ================= ฐานข้อมูล D1: รายการกิจกรรม EcoSchool =================
// สร้างตารางครั้งแรก (ถ้ายังไม่มี) และใส่รายการเริ่มต้นถ้าตารางยังว่าง รันแค่ครั้งเดียว
let dbReady = null;
function initDatabase() {
  if (dbReady === null) {
    dbReady = (async () => {
      await env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          points INTEGER NOT NULL DEFAULT 0,
          done INTEGER NOT NULL DEFAULT 0
        )`
      ).run();
      const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM items").first();
      if (row.n === 0) {
        const seed = [
          ["คัดแยกขยะหน้าอาคาร 1", "รวบรวมขยะหน้าอาคาร 1 แยกใส่ถังให้ถูกประเภท", 15],
          ["ปลูกต้นไม้รอบสวนโรงเรียน", "ร่วมปลูกและดูแลต้นไม้เพิ่มพื้นที่สีเขียวของโรงเรียน", 20],
          ["ส่งกระดาษเก่าเข้าจุดรีไซเคิล", "นำกระดาษที่ใช้แล้วส่งที่จุดรีไซเคิลของโรงเรียน", 10],
        ];
        for (const [title, description, points] of seed) {
          await env.DB.prepare(
            "INSERT INTO items (title, description, points, done) VALUES (?, ?, ?, 0)"
          )
            .bind(title, description, points)
            .run();
        }
      }
    })();
  }
  return dbReady;
}

// GET /api/items: ส่งรายการกิจกรรม EcoSchool ทั้งหมดจากฐานข้อมูล
app.get("/api/items", async (req, res) => {
  await initDatabase();
  const result = await env.DB.prepare(
    'SELECT id, title, description AS "desc", points, done FROM items ORDER BY id'
  ).all();
  res.json(result.results);
});

// ================= AI สแกนรีไซเคิล (โหมดสาธิต) =================
// ประเภทขยะรีไซเคิลที่ระบบรองรับ (ตรงกับตารางคะแนนในหน้าเว็บ)
const wasteTypes = [
  "plastic-bottle", "plastic-bag", "aluminum-can", "paper",
  "cardboard", "glass-bottle", "metal-container",
];

// โหมดสาธิต: สุ่มผลวิเคราะห์ตัวอย่าง (ยังไม่ได้ต่อบริการ AI จริง)
function demoDetect() {
  const shuffled = [...wasteTypes].sort(() => Math.random() - 0.5);
  const picked = shuffled.slice(0, 2 + Math.floor(Math.random() * 2)); // สุ่ม 2-3 ประเภท
  return picked.map((type) => ({
    type: type,
    count: 1 + Math.floor(Math.random() * 3), // สุ่ม 1-3 ชิ้น
    confidence: Math.round((70 + Math.random() * 27) * 100) / 100, // มั่นใจ 70-97%
  }));
}

// POST /api/scan: รับภาพจากหน้าเว็บแล้วตอบผลวิเคราะห์กลับไป
// ตอนนี้เป็นโหมดสาธิต: ถ้าจะใช้ AI จริง ให้เรียกบริการ AI ที่นี่ฝั่งเซิร์ฟเวอร์
// (เช่น Cloudflare Workers AI) และใส่ API key ในไฟล์นี้เท่านั้น ห้ามใส่ key ในโค้ดหน้าเว็บ
app.post("/api/scan", (req, res) => {
  const image = req.body && req.body.image;
  if (!image) {
    return res.status(400).json({ error: "ไม่พบภาพที่ส่งมา" });
  }
  res.json({
    demo: true,
    note: "ยังไม่ได้ต่อบริการ AI จริง ผลลัพธ์นี้เป็นผลตัวอย่าง (โหมดสาธิต)",
    items: demoDetect(),
  });
});

createServer(app).listen(8080);
export default httpServerHandler({ port: 8080 });
