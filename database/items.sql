-- ตารางเก็บรายการกิจกรรม EcoSchool (สร้างไว้ก่อน ยังไม่ใส่ข้อมูล)
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  points INTEGER NOT NULL DEFAULT 0,
  done INTEGER NOT NULL DEFAULT 0
);
