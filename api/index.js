import express from "express";
import { createServer } from "node:http";
import { httpServerHandler } from "cloudflare:node";
import { env } from "cloudflare:workers";
import { Buffer } from "node:buffer";

const app = express();
app.use(express.json({ limit: "3mb" }));

const PAYMENT_METHODS = ["bank_transfer", "promptpay_qr", "credit_card", "cod", "test"];
const METHOD_TH = { bank_transfer: "โอนเงินผ่านธนาคาร", promptpay_qr: "QR PromptPay", credit_card: "บัตรเครดิต/เดบิต", cod: "เก็บเงินปลายทาง (COD)", test: "ทดสอบระบบ (Demo)" };
const STATUS_TH = { pending: "รอชำระเงิน", verifying: "รอตรวจสลิป", paid: "ชำระแล้ว", failed: "ไม่สำเร็จ" };

let tablesReady;
function ensureTables() {
  if (!tablesReady) {
    tablesReady = (async () => {
      await env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS products (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          price INTEGER NOT NULL DEFAULT 0,
          img TEXT NOT NULL DEFAULT '',
          category TEXT NOT NULL DEFAULT '',
          stock INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          seller_id INTEGER NOT NULL DEFAULT 1
        )`
      ).run();
      await env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS orders (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          customer_name TEXT NOT NULL DEFAULT '',
          customer_phone TEXT NOT NULL DEFAULT '',
          customer_address TEXT NOT NULL DEFAULT '',
          items TEXT NOT NULL DEFAULT '[]',
          total INTEGER NOT NULL DEFAULT 0,
          payment_method TEXT NOT NULL DEFAULT 'cod',
          payment_status TEXT NOT NULL DEFAULT 'pending',
          slip_data TEXT NOT NULL DEFAULT '',
          slip_url TEXT NOT NULL DEFAULT '',
          payment_ref TEXT NOT NULL DEFAULT '',
          paid_at TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        )`
      ).run();
      await env.DB.prepare(
        "CREATE UNIQUE INDEX IF NOT EXISTS orders_unique_ref ON orders(payment_ref) WHERE payment_ref != ''"
      ).run();
    })();
  }
  return tablesReady;
}

function toProduct(row) {
  return {
    id: row.id,
    name: row.title,
    description: row.description,
    price: row.price,
    image_url: row.img,
    category: row.category,
    stock: row.stock,
    created_at: row.created_at,
  };
}

function toOrder(row) {
  return {
    id: row.id,
    customer_name: row.customer_name,
    customer_phone: row.customer_phone,
    customer_address: row.customer_address,
    items: JSON.parse(row.items),
    total: row.total,
    payment_method: row.payment_method,
    payment_status: row.payment_status,
    slip_url: row.slip_url,
    payment_ref: row.payment_ref,
    paid_at: row.paid_at,
    created_at: row.created_at,
  };
}

function isAdmin(req) {
  return Boolean(env.ADMIN_KEY) && req.get("x-admin-key") === env.ADMIN_KEY;
}

function needAdmin(res) {
  res.status(403).json({ error: "ต้องใช้รหัสแอดมินใน header x-admin-key" });
}

function toPrice(v) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function toStock(v) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

async function notifyAdmin(order) {
  const url = env.ADMIN_NOTIFY_WEBHOOK;
  if (!url) return;
  const text = `ออเดอร์ #${order.id} | ${order.customer_name} | ${order.total} บาท | ${METHOD_TH[order.payment_method]} | สถานะ: ${STATUS_TH[order.payment_status]}`;
  try {
    const body = url.includes("api.telegram.org")
      ? { chat_id: env.TELEGRAM_CHAT_ID, text }
      : { content: text };
    await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {}
}

async function autoSlipCheck(order) {
  // จุดต่อ API ตรวจสลิปอัตโนมัติ: ใส่ SLIP_CHECK_KEY ใน .dev.vars เพื่อเปิดใช้
  if (!env.SLIP_CHECK_KEY) return;
  try {
    await fetch("https://slip-check.example-api.com/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + env.SLIP_CHECK_KEY },
      body: JSON.stringify({ order_id: order.id, total: order.total, payment_ref: order.payment_ref }),
    });
  } catch {}
}

app.get("/api/products", async (req, res) => {
  await ensureTables();
  const { results } = await env.DB.prepare("SELECT * FROM products ORDER BY id").all();
  res.json(results.map(toProduct));
});

app.get("/api/products/:id", async (req, res) => {
  await ensureTables();
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(404).json({ error: "ไม่พบสินค้า" });
  const row = await env.DB.prepare("SELECT * FROM products WHERE id = ?").bind(id).first();
  if (!row) return res.status(404).json({ error: "ไม่พบสินค้า" });
  res.json(toProduct(row));
});

app.post("/api/products", async (req, res) => {
  await ensureTables();
  if (!isAdmin(req)) return needAdmin(res);
  const body = req.body ?? {};
  const title = String(body.title ?? "").trim();
  if (!title) return res.status(400).json({ error: "กรุณาใส่ชื่อสินค้า" });
  const price = body.price !== undefined ? toPrice(body.price) : 0;
  if (price === null) return res.status(400).json({ error: "ราคาต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป" });
  const stock = body.stock !== undefined ? toStock(body.stock) : 0;
  if (stock === null) return res.status(400).json({ error: "จำนวนสต็อกต้องเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป" });
  const row = await env.DB.prepare(
    "INSERT INTO products (title, description, price, img, category, stock) VALUES (?, ?, ?, ?, ?, ?) RETURNING *"
  ).bind(title, String(body.description ?? "").trim(), price, String(body.img ?? "").trim(), String(body.category ?? "").trim(), stock).first();
  res.status(201).json(toProduct(row));
});

app.put("/api/products/:id", async (req, res) => {
  await ensureTables();
  if (!isAdmin(req)) return needAdmin(res);
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(404).json({ error: "ไม่พบสินค้า" });
  const old = await env.DB.prepare("SELECT * FROM products WHERE id = ?").bind(id).first();
  if (!old) return res.status(404).json({ error: "ไม่พบสินค้า" });
  const body = req.body ?? {};
  const title = body.title !== undefined ? String(body.title).trim() : old.title;
  if (!title) return res.status(400).json({ error: "กรุณาใส่ชื่อสินค้า" });
  const price = body.price !== undefined ? toPrice(body.price) : old.price;
  if (price === null) return res.status(400).json({ error: "ราคาต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป" });
  const stock = body.stock !== undefined ? toStock(body.stock) : old.stock;
  if (stock === null) return res.status(400).json({ error: "จำนวนสต็อกต้องเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป" });
  const row = await env.DB.prepare(
    "UPDATE products SET title = ?, description = ?, price = ?, img = ?, category = ?, stock = ? WHERE id = ? RETURNING *"
  ).bind(
    title,
    body.description !== undefined ? String(body.description).trim() : old.description,
    price,
    body.img !== undefined ? String(body.img).trim() : old.img,
    body.category !== undefined ? String(body.category).trim() : old.category,
    stock,
    id
  ).first();
  res.json(toProduct(row));
});

app.delete("/api/products/:id", async (req, res) => {
  await ensureTables();
  if (!isAdmin(req)) return needAdmin(res);
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(404).json({ error: "ไม่พบสินค้า" });
  const old = await env.DB.prepare("SELECT id FROM products WHERE id = ?").bind(id).first();
  if (!old) return res.status(404).json({ error: "ไม่พบสินค้า" });
  await env.DB.prepare("DELETE FROM products WHERE id = ?").bind(id).run();
  res.status(204).end();
});

app.get("/api/payment-info", (req, res) => {
  res.json({
    bank_name: env.BANK_NAME ?? "",
    bank_account: env.BANK_ACCOUNT ?? "",
    account_name: env.ACCOUNT_NAME ?? "",
    promptpay_id: env.PROMPTPAY_ID ?? "",
  });
});

app.post("/api/orders", async (req, res) => {
  await ensureTables();
  const body = req.body ?? {};
  const customer_name = String(body.customer_name ?? "").trim();
  const customer_phone = String(body.customer_phone ?? "").trim();
  const customer_address = String(body.customer_address ?? "").trim();
  const payment_method = String(body.payment_method ?? "").trim();
  if (!customer_name) return res.status(400).json({ error: "กรุณากรอกชื่อผู้สั่ง" });
  if (!customer_phone) return res.status(400).json({ error: "กรุณากรอกเบอร์โทร" });
  if (!PAYMENT_METHODS.includes(payment_method)) return res.status(400).json({ error: "ช่องทางชำระเงินไม่ถูกต้อง" });
  const wanted = Array.isArray(body.items) ? body.items : [];
  if (wanted.length === 0) return res.status(400).json({ error: "ตะกร้าว่าง กรุณาเลือกสินค้าก่อน" });
  const clean = [];
  for (const it of wanted) {
    const id = Number(it?.id);
    const qty = Number(it?.qty);
    if (!Number.isInteger(id) || !Number.isInteger(qty) || qty <= 0) return res.status(400).json({ error: "รายการสินค้าไม่ถูกต้อง" });
    if (clean.some(c => c.id === id)) return res.status(400).json({ error: "รายการสินค้าซ้ำ" });
    clean.push({ id, qty });
  }
  let total = 0;
  const itemsJson = [];
  for (const c of clean) {
    const row = await env.DB.prepare("SELECT * FROM products WHERE id = ?").bind(c.id).first();
    if (!row) return res.status(400).json({ error: `ไม่พบสินค้ารหัส ${c.id}` });
    if (row.stock < c.qty) return res.status(400).json({ error: `สินค้า "${row.title}" เหลือไม่พอ (มีอยู่ ${row.stock} ชิ้น)` });
    total += row.price * c.qty;
    itemsJson.push({ id: row.id, name: row.title, price: row.price, qty: c.qty });
  }
  const row = await env.DB.prepare(
    "INSERT INTO orders (customer_name, customer_phone, customer_address, items, total, payment_method) VALUES (?, ?, ?, ?, ?, ?) RETURNING *"
  ).bind(customer_name, customer_phone, customer_address, JSON.stringify(itemsJson), total, payment_method).first();
  for (const c of clean) {
    await env.DB.prepare("UPDATE products SET stock = stock - ? WHERE id = ?").bind(c.qty, c.id).run();
  }
  let order = toOrder(row);
  if (payment_method === "test") {
    const paid = await env.DB.prepare(
      "UPDATE orders SET payment_status = 'paid', paid_at = datetime('now') WHERE id = ? RETURNING *"
    ).bind(row.id).first();
    order = toOrder(paid);
    await notifyAdmin(order);
  }
  if (payment_method === "cod") await notifyAdmin(order);
  res.status(201).json(order);
});

app.post("/api/orders/:id/upload-slip", async (req, res) => {
  await ensureTables();
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(404).json({ error: "ไม่พบออเดอร์" });
  const order = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(id).first();
  if (!order) return res.status(404).json({ error: "ไม่พบออเดอร์" });
  if (order.payment_method !== "bank_transfer") return res.status(400).json({ error: "ออเดอร์นี้ไม่ได้ชำระด้วยการโอนเงิน" });
  const body = req.body ?? {};
  const slip = String(body.slip ?? "");
  if (!slip.startsWith("data:image/")) return res.status(400).json({ error: "กรุณาแนบรูปสลิปเป็นไฟล์รูปภาพ" });
  if (slip.length > 2000000) return res.status(400).json({ error: "รูปสลิปใหญ่เกินไป" });
  const ref = String(body.ref ?? "").trim();
  if (ref) {
    const dup = await env.DB.prepare("SELECT id FROM orders WHERE payment_ref = ? AND id != ?").bind(ref, id).first();
    if (dup) return res.status(400).json({ error: "เลขอ้างอิงสลิปนี้ถูกใช้ไปแล้ว" });
  }
  const updated = await env.DB.prepare(
    "UPDATE orders SET slip_data = ?, slip_url = ?, payment_ref = ?, payment_status = 'verifying' WHERE id = ? RETURNING *"
  ).bind(slip, `/api/orders/${id}/slip`, ref || order.payment_ref, id).first();
  const out = toOrder(updated);
  await autoSlipCheck(out);
  await notifyAdmin(out);
  res.json(out);
});

app.get("/api/orders/:id/slip", async (req, res) => {
  await ensureTables();
  if (!isAdmin(req)) return needAdmin(res);
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(404).json({ error: "ไม่พบรูปสลิป" });
  const order = await env.DB.prepare("SELECT slip_data FROM orders WHERE id = ?").bind(id).first();
  if (!order || !order.slip_data) return res.status(404).json({ error: "ไม่พบรูปสลิป" });
  const comma = order.slip_data.indexOf(",");
  res.set("Content-Type", order.slip_data.slice(5, comma) || "image/jpeg");
  res.send(Buffer.from(order.slip_data.slice(comma + 1), "base64"));
});

app.post("/api/payments/create-session", async (req, res) => {
  await ensureTables();
  const id = Number(req.body?.order_id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "กรุณาระบุเลขออเดอร์" });
  const order = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(id).first();
  if (!order) return res.status(404).json({ error: "ไม่พบออเดอร์" });
  if (order.payment_status !== "pending") return res.status(400).json({ error: "ออเดอร์นี้ดำเนินการชำระเงินแล้ว" });
  if (order.payment_method !== "promptpay_qr" && order.payment_method !== "credit_card") {
    return res.status(400).json({ error: "ออเดอร์นี้ไม่ได้ชำระผ่าน PromptPay หรือบัตร" });
  }
  if (!env.PAYMENT_SECRET_KEY) {
    return res.status(503).json({ error: "ยังไม่ได้ตั้งค่า Payment Gateway — ใส่ PAYMENT_SECRET_KEY ใน .dev.vars ก่อน" });
  }
  try {
    const auth = "Basic " + btoa(env.PAYMENT_SECRET_KEY + ":");
    const amount = order.total * 100;
    const source = await (await fetch("https://api.omise.co/sources", {
      method: "POST",
      headers: { Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify({ amount, currency: "thb", type: order.payment_method === "promptpay_qr" ? "promptpay" : "card" }),
    })).json();
    const charge = await (await fetch("https://api.omise.co/charges", {
      method: "POST",
      headers: { Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify({ amount, currency: "thb", source: source.id }),
    })).json();
    await env.DB.prepare("UPDATE orders SET payment_ref = ? WHERE id = ?").bind(source.id, id).run();
    res.json({ order_id: id, payment_ref: source.id, checkout_url: charge.authorize_uri || null });
  } catch {
    res.status(502).json({ error: "ติดต่อ Payment Gateway ไม่สำเร็จ" });
  }
});

app.post("/api/webhooks/payment", async (req, res) => {
  await ensureTables();
  if (!env.WEBHOOK_SECRET || req.get("x-webhook-secret") !== env.WEBHOOK_SECRET) {
    return res.status(403).json({ error: "Webhook secret ไม่ถูกต้อง" });
  }
  const body = req.body ?? {};
  const status = String(body.status ?? "");
  if (status !== "paid" && status !== "failed") return res.status(400).json({ error: "สถานะไม่ถูกต้อง" });
  const ref = String(body.payment_ref ?? "").trim();
  const id = Number(body.order_id);
  let order = null;
  if (Number.isInteger(id)) order = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(id).first();
  if (!order && ref) order = await env.DB.prepare("SELECT * FROM orders WHERE payment_ref = ?").bind(ref).first();
  if (!order) return res.status(404).json({ error: "ไม่พบออเดอร์" });
  if (status === "paid") {
    order = await env.DB.prepare(
      "UPDATE orders SET payment_status = 'paid', paid_at = datetime('now') WHERE id = ? RETURNING *"
    ).bind(order.id).first();
    await notifyAdmin(toOrder(order));
  } else {
    order = await env.DB.prepare("UPDATE orders SET payment_status = 'failed' WHERE id = ? RETURNING *").bind(order.id).first();
  }
  res.json(toOrder(order));
});

app.get("/api/admin/orders", async (req, res) => {
  await ensureTables();
  if (!isAdmin(req)) return needAdmin(res);
  const { results } = await env.DB.prepare("SELECT * FROM orders ORDER BY id DESC").all();
  res.json(results.map(toOrder));
});

app.put("/api/admin/orders/:id/confirm", async (req, res) => {
  await ensureTables();
  if (!isAdmin(req)) return needAdmin(res);
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(404).json({ error: "ไม่พบออเดอร์" });
  const order = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(id).first();
  if (!order) return res.status(404).json({ error: "ไม่พบออเดอร์" });
  if (order.payment_status === "paid") return res.status(400).json({ error: "ออเดอร์นี้ยืนยันยอดเงินไปแล้ว" });
  const updated = await env.DB.prepare(
    "UPDATE orders SET payment_status = 'paid', paid_at = datetime('now') WHERE id = ? RETURNING *"
  ).bind(id).first();
  const out = toOrder(updated);
  await notifyAdmin(out);
  res.json(out);
});

app.use((err, req, res, next) => {
  res.status(err.status || 500).json({ error: err.message });
});

createServer(app).listen(8080);
export default httpServerHandler({ port: 8080 });
