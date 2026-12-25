// JavaScript หน้าแอดมิน: ดูออเดอร์ ดูสลิป ยืนยันยอดเงิน
const METHOD_TH = { bank_transfer: "โอนเงินผ่านธนาคาร", promptpay_qr: "QR PromptPay", credit_card: "บัตรเครดิต/เดบิต", cod: "เก็บเงินปลายทาง", test: "ทดสอบระบบ" };
const STATUS_TH = { pending: "รอชำระเงิน", verifying: "รอตรวจสลิป", paid: "ชำระแล้ว", failed: "ไม่สำเร็จ" };

let adminKey = "";
const msg = document.getElementById("admin-msg");
const tbody = document.getElementById("orders-body");

function baht(n) {
  return "฿" + n.toLocaleString("th-TH");
}

document.getElementById("admin-load").addEventListener("click", loadOrders);
document.getElementById("admin-key").addEventListener("keydown", (e) => {
  if (e.key === "Enter") loadOrders();
});

async function loadOrders() {
  adminKey = document.getElementById("admin-key").value.trim();
  msg.textContent = "กำลังโหลด...";
  try {
    const res = await fetch("/api/admin/orders", { headers: { "x-admin-key": adminKey } });
    if (res.status === 403) {
      msg.textContent = "รหัสแอดมินไม่ถูกต้อง";
      return;
    }
    const orders = await res.json();
    msg.textContent = "ทั้งหมด " + orders.length + " ออเดอร์";
    render(orders);
  } catch {
    msg.textContent = "โหลดไม่สำเร็จ ต้องรัน npm run dev ก่อนแล้วลองใหม่";
  }
}

function render(orders) {
  tbody.innerHTML = "";
  for (const o of orders) {
    const tr = document.createElement("tr");
    const items = o.items.map((i) => `${i.name} x${i.qty}`).join("<br>");
    tr.innerHTML = `
      <td>#${o.id}</td>
      <td>${o.customer_name}<br><span style="color:#999">${o.customer_phone}</span></td>
      <td>${items}</td>
      <td>${baht(o.total)}</td>
      <td>${METHOD_TH[o.payment_method]}</td>
      <td><span class="status st-${o.payment_status}">${STATUS_TH[o.payment_status]}</span></td>
      <td>${o.slip_url ? `<button class="btn-outline slip-btn" data-id="${o.id}">ดูสลิป</button>` : "-"}</td>
      <td>${o.payment_status !== "paid" ? `<button class="btn confirm-btn" data-id="${o.id}">ยืนยันยอดเงิน</button>` : "✓"}</td>`;
    tbody.appendChild(tr);
  }
  tbody.querySelectorAll(".confirm-btn").forEach((b) =>
    b.addEventListener("click", () => confirmOrder(Number(b.dataset.id)))
  );
  tbody.querySelectorAll(".slip-btn").forEach((b) =>
    b.addEventListener("click", () => viewSlip(Number(b.dataset.id)))
  );
}

async function confirmOrder(id) {
  msg.textContent = "กำลังยืนยัน...";
  try {
    const res = await fetch(`/api/admin/orders/${id}/confirm`, {
      method: "PUT",
      headers: { "x-admin-key": adminKey },
    });
    if (!res.ok) {
      const data = await res.json();
      msg.textContent = data.error || "ยืนยันไม่สำเร็จ";
      return;
    }
    loadOrders();
  } catch {
    msg.textContent = "ยืนยันไม่สำเร็จ ลองใหม่";
  }
}

async function viewSlip(id) {
  try {
    const res = await fetch(`/api/orders/${id}/slip`, { headers: { "x-admin-key": adminKey } });
    if (!res.ok) {
      msg.textContent = "เปิดรูปสลิปไม่สำเร็จ";
      return;
    }
    const blob = await res.blob();
    document.getElementById("slip-img").src = URL.createObjectURL(blob);
    document.getElementById("slip-view").hidden = false;
  } catch {
    msg.textContent = "เปิดรูปสลิปไม่สำเร็จ";
  }
}

document.getElementById("slip-close").addEventListener("click", () => {
  document.getElementById("slip-view").hidden = true;
});
