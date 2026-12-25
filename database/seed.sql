-- ข้อมูลสินค้าตัวอย่าง (Seed Data) ของ UDOM SHOP — สำหรับทดสอบระบบและหน้าเว็บ
-- รันซ้ำได้ (ลบของเก่าแล้วใส่ชุดตัวอย่างใหม่ทั้งหมด)
-- วิธีลบข้อมูลตัวอย่างทั้งหมดก่อนใช้งานจริง:
--   npx wrangler d1 execute DB --local --command "DELETE FROM products"

DELETE FROM products;

INSERT INTO products (title, description, price, img, category, stock) VALUES
  ('เต็นท์แคมป์ปิ้ง 4 คน', 'น้ำหนักเบา กันน้ำ ตั้งง่ายใน 10 นาที', 2800, 'https://images.pexels.com/photos/9043496/pexels-photo-9043496.jpeg?auto=compress&cs=tinysrgb&w=500', 'อุปกรณ์แคมป์ปิ้ง', 8),
  ('เปลนอนแฮมม็อก พกพาง่าย', 'ผ้าไนลอนแข็งแรง พับเก็บใส่ถุงได้ สะพายขึ้นเขาสบาย', 890, 'https://images.pexels.com/photos/8200207/pexels-photo-8200207.jpeg?auto=compress&cs=tinysrgb&w=500', 'อุปกรณ์แคมป์ปิ้ง', 15),
  ('เก้าอี้แคมป์ปิ้งพับได้ เบาพกง่าย', 'โครงอะลูมิเนียม รับน้ำหนักได้ถึง 100 กิโลกรัม', 450, 'https://images.pexels.com/photos/18914133/pexels-photo-18914133.jpeg?auto=compress&cs=tinysrgb&w=500', 'อุปกรณ์แคมป์ปิ้ง', 25),
  ('เตาแก๊สพกพา พร้อมหม้อ', 'เตาขนาดเล็กพลังงานสูง เหมาะทำอาหารกลางแคมป์', 890, 'https://images.pexels.com/photos/29295215/pexels-photo-29295215.jpeg?auto=compress&cs=tinysrgb&w=500', 'เตาและครัวแคมป์', 12),
  ('กาต้มน้ำสแตนเลส พร้อมใช้', 'สแตนเลสขนาด 1.5 ลิตร ทนไฟ ทำความสะอาดง่าย', 650, 'https://images.pexels.com/photos/6271316/pexels-photo-6271316.jpeg?auto=compress&cs=tinysrgb&w=500', 'เตาและครัวแคมป์', 18),
  ('กระติกน้ำแช่เย็น 1 ลิตร', 'เก็บความเย็นได้นานตลอดวัน ฝาปิดแน่นไม่รั่ว', 420, 'https://images.pexels.com/photos/7879984/pexels-photo-7879984.jpeg?auto=compress&cs=tinysrgb&w=500', 'เตาและครัวแคมป์', 30),
  ('ไฟฉายส่องหัว สำหรับเดินป่ากลางคืน', 'ไฟ LED สว่าง 400 ลูเมน กันน้ำ ใส่ถ่านได้', 390, 'https://images.pexels.com/photos/29176030/pexels-photo-29176030.jpeg?auto=compress&cs=tinysrgb&w=500', 'ไฟส่องสว่าง', 3),
  ('ตะเกียงแคมป์ปิ้ง แสงสว่างยามค่ำคืน', 'ชาร์จไฟผ่าน USB ได้ ส่องสว่างต่อเนื่อง 12 ชั่วโมง', 590, 'https://images.pexels.com/photos/13784439/pexels-photo-13784439.jpeg?auto=compress&cs=tinysrgb&w=500', 'ไฟส่องสว่าง', 0),
  ('จักรยาน สภาพพร้อมขี่', 'เฟรน 6 สปี ล้อ 26 นิ้ว สภาพสวย พร้อมขับขี่ทันที', 6500, 'https://images.unsplash.com/photo-1485965120184-e220f721d03e?q=80&w=500&auto=format&fit=crop', 'จักรยานและอุปกรณ์ปั่น', 2),
  ('หมวกกันน็อกลายสกี สำหรับปั่นจักรยาน', 'ระบายอากาศดี ปรับขนาดหัวได้ ใส่สบาย', 1200, 'https://images.pexels.com/photos/10294592/pexels-photo-10294592.jpeg?auto=compress&cs=tinysrgb&w=500', 'จักรยานและอุปกรณ์ปั่น', 10);
