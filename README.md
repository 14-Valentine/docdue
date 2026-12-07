# DocDue

เว็บแอปภายในสำหรับให้แอดมินติดตามวันครบกำหนดและเตรียมเรื่องต่ออายุเอกสาร มี Dashboard ประวัติการต่ออายุ และแจ้งเตือนทางอีเมลรายบุคคลล่วงหน้า ข้อมูลเก็บใน Google Sheets และประมวลผลผ่าน Google Apps Script

ชุดส่งมอบล่าสุดใช้ไฟล์ติดตั้ง [session-31](outputs/session-31/build-result.json) (ปรับรูปแบบหัวข้อเอกสารเป็น `ชื่อบริษัท — ชื่อเอกสาร` พร้อมปรับโฉม UX/UI ใหม่, รองรับไฟล์แนบสัญญา, รายการไม่มีวันหมดอายุ, และ bundle ไลบรารี React/Lucide ไว้ใน `Index.html` โดยไม่โหลด JavaScript จาก CDN ตอนรันจริง) ชุด session-30 เป็นรุ่นก่อนปรับโฉม UX/UI และ session-24 เป็นรุ่นก่อนรองรับไฟล์แนบ ส่วน session-23, session-14 และ session-11 เก็บไว้เป็นประวัติ

## ทดลองในเครื่อง

ต้องมี Node.js 22.12 ขึ้นไปและ npm รันจากโฟลเดอร์นี้ `npm ci` ติดตั้งตาม `package-lock.json`

```sh
npm ci
npm test
npm run build
npm run build:gas -- session-N
npm run dev
```

เปิด `http://127.0.0.1:5173/` เพื่อทดลองด้วยข้อมูลจำลอง ใช้ `npm run build` สร้าง Vite build สำหรับตรวจ frontend ในเครื่อง

## ติดตั้งใช้งานจริง

ใช้ไฟล์ใน `apps-script/` และทำตาม [คู่มือติดตั้งและดูแลระบบ](docs/installation.md) ตั้งแต่สร้างชีตใหม่จนถึงเปิด Web App และตั้งอีเมลแจ้งเตือน ผู้ใช้ต้องเป็นเจ้าของหรือ Editor ของชีตที่แชร์โดยตรง

- [คู่มือผู้ใช้](docs/user-guide.md)
- [วิธีตรวจและสร้าง Apps Script HTML หลังแก้ซอร์ส](docs/installation.md#สร้าง-html-ใหม่หลังแก้-frontend)
