// JavaScript: สิ่งที่เกิดขึ้นตอนกด

let products = [];

async function loadProducts() {
  try {
    const res = await fetch("/api/products");
    if (!res.ok) throw new Error();
    products = await res.json();
    renderProducts();
  } catch {
    document.getElementById("products").innerHTML =
      `<p class="empty">โหลดรายการสินค้าไม่สำเร็จ ลองรีเฟรชอีกครั้ง (อย่าลืมรัน "npm run dev" ก่อน)</p>`;
  }
}

let orders = [];

function baht(n) {
  return "฿" + n.toLocaleString("th-TH");
}

function renderProducts() {
  const q = document.getElementById("search").value.trim();
  const box = document.getElementById("products");
  box.innerHTML = "";
  for (const p of products) {
    if (q && !p.name.includes(q)) continue;
    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML = `
      <div class="photo"><img src="${p.image_url}" alt="${p.name}"></div>
      <div class="info">
        <div class="name">${p.name}</div>
        <div class="price">${baht(p.price)}</div>
        <div class="meta"><span>${p.category}</span><span>${p.stock > 0 ? `คงเหลือ ${p.stock} ชิ้น` : "สินค้าหมด"}</span></div>
        <button class="btn">สั่งซื้อ</button>
      </div>`;
    card.querySelector(".btn").addEventListener("click", (e) => addToCart(p.id, e.currentTarget));
    box.appendChild(card);
  }
  if (box.children.length === 0) {
    box.innerHTML = `<p class="empty">${q ? "ไม่พบสินค้าที่ค้นหา ลองพิมพ์ชื่อสินค้าใหม่" : "ยังไม่มีสินค้าในร้านตอนนี้"}</p>`;
  }
}

function addToCart(id, btn) {
  const item = orders.find(o => o.id === id);
  if (item) item.qty++;
  else orders.push({ id, qty: 1 });
  renderCart();
  if (btn) {
    btn.textContent = "✓ ใส่ตะกร้าแล้ว";
    btn.classList.add("added");
    setTimeout(() => {
      btn.textContent = "สั่งซื้อ";
      btn.classList.remove("added");
    }, 1200);
  }
  const cart = document.querySelector(".cart");
  cart.classList.remove("flash");
  void cart.offsetWidth;
  cart.classList.add("flash");
  cart.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function removeFromCart(id) {
  orders = orders.filter(o => o.id !== id);
  renderCart();
}

function renderCart() {
  const list = document.getElementById("cart-list");
  const total = document.getElementById("cart-total");
  const count = document.getElementById("cart-count");
  const msg = document.getElementById("cart-msg");
  list.innerHTML = "";
  msg.textContent = "";
  count.textContent = orders.reduce((s, o) => s + o.qty, 0);
  if (orders.length === 0) {
    list.innerHTML = `<li class="empty">ยังไม่มีคำสั่งซื้อ กดปุ่ม "สั่งซื้อ" จากสินค้าด้านบนได้เลย</li>`;
    total.textContent = "";
    return;
  }
  let sum = 0;
  for (const o of orders) {
    const p = products.find(p => p.id === o.id);
    sum += p.price * o.qty;
    const li = document.createElement("li");
    li.className = "cart-item";
    li.innerHTML = `
      <span>${p.name} x ${o.qty}</span>
      <span>${baht(p.price * o.qty)}</span>`;
    const del = document.createElement("button");
    del.className = "remove";
    del.textContent = "ลบ";
    del.addEventListener("click", () => removeFromCart(o.id));
    li.appendChild(del);
    list.appendChild(li);
  }
  total.textContent = "รวมทั้งหมด " + baht(sum);
}

document.getElementById("search").addEventListener("input", renderProducts);

document.getElementById("confirm").addEventListener("click", () => {
  if (orders.length === 0) return;
  const box = document.getElementById("checkout");
  box.hidden = false;
  box.scrollIntoView({ behavior: "smooth" });
});

renderCart();
loadProducts();

const modal = document.getElementById("modal");

function openModal(which) {
  modal.hidden = false;
  document.getElementById("login-form").hidden = which !== "login";
  document.getElementById("register-form").hidden = which !== "register";
}

function closeModal() {
  modal.hidden = true;
}

function loginAs(name) {
  document.getElementById("auth-guest").hidden = true;
  document.getElementById("auth-user").hidden = false;
  document.getElementById("user-name").textContent = "สวัสดี " + name;
  closeModal();
}

document.getElementById("btn-login").addEventListener("click", () => openModal("login"));
document.getElementById("btn-register").addEventListener("click", () => openModal("register"));
document.getElementById("modal-close").addEventListener("click", closeModal);
modal.addEventListener("click", (e) => {
  if (e.target === modal) closeModal();
});

document.getElementById("go-register").addEventListener("click", (e) => {
  e.preventDefault();
  document.getElementById("login-form").hidden = true;
  document.getElementById("register-form").hidden = false;
});

document.getElementById("go-login").addEventListener("click", (e) => {
  e.preventDefault();
  document.getElementById("register-form").hidden = true;
  document.getElementById("login-form").hidden = false;
});

document.getElementById("login-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const email = document.getElementById("login-email").value.trim();
  loginAs(email.split("@")[0] || "สมาชิกใหม่");
});

document.getElementById("register-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = document.getElementById("reg-name").value.trim();
  loginAs(name || "สมาชิกใหม่");
});

document.getElementById("btn-logout").addEventListener("click", () => {
  document.getElementById("auth-user").hidden = true;
  document.getElementById("auth-guest").hidden = false;
});

const METHOD_LABEL = { bank_transfer: "โอนเงินผ่านธนาคาร", promptpay_qr: "QR PromptPay", credit_card: "บัตรเครดิต/เดบิต", cod: "เก็บเงินปลายทาง (COD)", test: "ทดสอบระบบ" };
let payMethod = "";
let paymentInfo = null;

const payPanel = document.getElementById("pay-panel");
const orderMsg = document.getElementById("order-msg");

async function getPaymentInfo() {
  if (!paymentInfo) {
    try {
      const res = await fetch("/api/payment-info");
      paymentInfo = await res.json();
    } catch {
      paymentInfo = {};
    }
  }
  return paymentInfo;
}

function cartTotal() {
  return orders.reduce((s, o) => {
    const p = products.find((p) => p.id === o.id);
    return s + (p ? p.price * o.qty : 0);
  }, 0);
}

document.querySelectorAll(".pay-opt").forEach((btn) => {
  btn.addEventListener("click", async () => {
    document.querySelectorAll(".pay-opt").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    payMethod = btn.dataset.method;
    orderMsg.textContent = "";
    await renderPayPanel();
  });
});

async function renderPayPanel() {
  const info = await getPaymentInfo();
  const total = cartTotal();
  if (payMethod === "bank_transfer") {
    payPanel.innerHTML = info.bank_account
      ? `<div class="bank-box">
           <p>${info.bank_name || "ธนาคาร"} <b>${info.bank_account}</b><br>ชื่อบัญชี ${info.account_name}</p>
           <button class="btn-outline" id="copy-acc" type="button">คัดลอกเลขบัญชี</button>
           <p>โอนยอด <b>${baht(total)}</b> แล้วกดยืนยันสั่งซื้อ จากนั้นอัปโหลดสลิป</p>
         </div>`
      : `<p class="empty">ยังไม่ได้ตั้งค่าบัญชีธนาคาร (ใส่ในไฟล์ .dev.vars)</p>`;
    const copy = document.getElementById("copy-acc");
    if (copy) {
      copy.addEventListener("click", () => {
        navigator.clipboard.writeText(info.bank_account);
        copy.textContent = "คัดลอกแล้ว";
      });
    }
  } else if (payMethod === "promptpay_qr") {
    payPanel.innerHTML = info.promptpay_id
      ? `<div class="qr-box">
           <img alt="QR PromptPay" src="https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(promptpayPayload(info.promptpay_id, total))}">
           <p>สแกนจ่าย <b>${baht(total)}</b> ผ่านแอปธนาคาร</p>
         </div>`
      : `<p class="empty">ยังไม่ได้ตั้งค่า PromptPay (ใส่ในไฟล์ .dev.vars)</p>`;
  } else if (payMethod === "credit_card") {
    payPanel.innerHTML = `<p class="empty">กดยืนยันสั่งซื้อแล้วระบบจะพาไปหน้าชำระเงินของ Payment Gateway</p>`;
  } else if (payMethod === "cod") {
    payPanel.innerHTML = `<p class="empty">ชำระเงินเมื่อได้รับสินค้า ไม่ต้องโอนก่อน</p>`;
  } else if (payMethod === "test") {
    payPanel.innerHTML = `<p class="empty">โหมดทดสอบสำหรับนำเสนอ: กดยืนยันแล้วระบบจะบันทึกว่าชำระเงินสำเร็จทันที</p>`;
  }
}

document.getElementById("place-order").addEventListener("click", async () => {
  orderMsg.textContent = "";
  if (orders.length === 0) {
    orderMsg.textContent = "ตะกร้าว่าง";
    return;
  }
  if (!payMethod) {
    orderMsg.textContent = "กรุณาเลือกช่องทางชำระเงินก่อน";
    return;
  }
  const name = document.getElementById("cust-name").value.trim();
  const phone = document.getElementById("cust-phone").value.trim();
  const address = document.getElementById("cust-address").value.trim();
  if (!name) {
    orderMsg.textContent = "กรุณากรอกชื่อผู้สั่ง";
    return;
  }
  if (!phone) {
    orderMsg.textContent = "กรุณากรอกเบอร์โทร";
    return;
  }
  orderMsg.textContent = "กำลังส่งออเดอร์...";
  try {
    const res = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customer_name: name,
        customer_phone: phone,
        customer_address: address,
        payment_method: payMethod,
        items: orders,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      orderMsg.textContent = data.error || "สั่งซื้อไม่สำเร็จ";
      return;
    }
    orders = [];
    renderCart();
    afterOrder(data);
  } catch {
    orderMsg.textContent = "ส่งออเดอร์ไม่สำเร็จ ลองอีกครั้ง";
  }
});

async function afterOrder(order) {
  if (order.payment_method === "bank_transfer") {
    orderMsg.textContent = `สั่งซื้อสำเร็จ ออเดอร์ #${order.id} — โอน ${baht(order.total)} แล้วอัปโหลดสลิปด้านล่าง`;
    payPanel.innerHTML = `
      <div class="bank-box">
        <label>รูปสลิปโอนเงิน<input id="slip-file" type="file" accept="image/*"></label>
        <label>เลขอ้างอิงบนสลิป (ถ้ามี)<input id="slip-ref" type="text" placeholder="ใส่เพื่อกันสลิปซ้ำ"></label>
        <button class="btn" id="send-slip" type="button">ส่งสลิป</button>
        <p id="slip-msg" class="msg"></p>
      </div>`;
    document.getElementById("send-slip").addEventListener("click", async () => {
      const file = document.getElementById("slip-file").files[0];
      const smsg = document.getElementById("slip-msg");
      if (!file) {
        smsg.textContent = "เลือกรูปสลิปก่อน";
        return;
      }
      smsg.textContent = "กำลังส่ง...";
      try {
        const slip = await fileToSlip(file);
        const res = await fetch(`/api/orders/${order.id}/upload-slip`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ slip, ref: document.getElementById("slip-ref").value.trim() }),
        });
        const data = await res.json();
        smsg.textContent = res.ok ? "ส่งสลิปแล้ว รอแอดมินตรวจสอบครับ" : data.error || "ส่งสลิปไม่สำเร็จ";
      } catch {
        smsg.textContent = "ส่งสลิปไม่สำเร็จ ลองอีกครั้ง";
      }
    });
  } else if (order.payment_method === "promptpay_qr") {
    orderMsg.textContent = `สั่งซื้อสำเร็จ ออเดอร์ #${order.id} — สแกน QR จ่าย ${baht(order.total)} แล้วรอแอดมินยืนยัน`;
    try {
      await fetch("/api/payments/create-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order_id: order.id }),
      });
    } catch {}
  } else if (order.payment_method === "credit_card") {
    orderMsg.textContent = `สั่งซื้อสำเร็จ ออเดอร์ #${order.id}`;
    try {
      const res = await fetch("/api/payments/create-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order_id: order.id }),
      });
      const data = await res.json();
      if (res.ok && data.checkout_url) {
        window.open(data.checkout_url, "_blank");
      } else {
        orderMsg.textContent += " — " + (data.error || "ระบบบัตรยังไม่เปิดใช้");
      }
    } catch {
      orderMsg.textContent += " — ติดต่อ Payment Gateway ไม่สำเร็จ";
    }
  } else if (order.payment_method === "test") {
    orderMsg.textContent = `สั่งซื้อสำเร็จ ออเดอร์ #${order.id} — ทดสอบ: ชำระ ${baht(order.total)} สำเร็จทันที ✓`;
    payPanel.innerHTML = `<p class="empty">ขอบคุณที่สั่งซื้อจาก Udom Shop</p>`;
  } else {
    orderMsg.textContent = `สั่งซื้อสำเร็จ ออเดอร์ #${order.id} — จัดส่งและเก็บเงิน ${baht(order.total)} ปลายทางครับ`;
    payPanel.innerHTML = `<p class="empty">ขอบคุณที่สั่งซื้อจาก Udom Shop</p>`;
  }
}

function fileToSlip(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    const img = new Image();
    fr.onload = () => {
      img.src = fr.result;
    };
    img.onload = () => {
      const scale = Math.min(1, 800 / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.7));
    };
    img.onerror = reject;
    fr.readAsDataURL(file);
  });
}

function promptpayPayload(id, amount) {
  const tlv = (tag, value) => tag + String(value.length).padStart(2, "0") + value;
  let target = String(id).trim();
  if (/^0\d{9}$/.test(target)) target = "0066" + target.slice(1);
  const data =
    tlv("00", "01") +
    tlv("29", tlv("00", "A000000677010111") + tlv("01", target)) +
    tlv("53", "764") +
    tlv("54", amount.toFixed(2)) +
    tlv("58", "TH");
  return data + "6304" + crc16(data + "6304");
}

function crc16(s) {
  let crc = 0xFFFF;
  for (const b of new TextEncoder().encode(s)) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}
