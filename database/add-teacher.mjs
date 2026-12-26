import crypto from "node:crypto";
import fs from "node:fs";

const idNumber = process.argv[2] || "";
if (!/^\d{13}$/.test(idNumber)) {
  console.error("วิธีใช้: TEACHER_ID_SECRET=... node database/add-teacher.mjs <เลขสมมติ13หลัก>");
  process.exit(1);
}

let secret = process.env.TEACHER_ID_SECRET || "";
if (secret === "") {
  try {
    const raw = fs.readFileSync(".dev.vars", "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const index = line.indexOf("=");
      if (index === -1) continue;
      if (line.slice(0, index).trim() === "TEACHER_ID_SECRET") {
        secret = line.slice(index + 1).trim();
      }
    }
  } catch {
    secret = "";
  }
}
if (secret === "") {
  console.error("ไม่พบ TEACHER_ID_SECRET ใน environment หรือ .dev.vars");
  process.exit(1);
}

const idHmac = crypto
  .createHmac("sha256", secret)
  .update(idNumber)
  .digest("hex");
const now = new Date().toISOString();

console.log(
  "INSERT INTO teacher_roster (id_hmac, created_at) VALUES ('" +
    idHmac +
    "', '" +
    now +
    "');"
);
