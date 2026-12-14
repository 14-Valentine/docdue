# DocDue

เว็บแอปภายในสำหรับให้แอดมินติดตามวันครบกำหนดและเตรียมเรื่องต่ออายุเอกสาร มี Dashboard ประวัติการต่ออายุ และแจ้งเตือนทางอีเมลรายบุคคลล่วงหน้า ข้อมูลเก็บใน Google Sheets และประมวลผลผ่าน Google Apps Script

ชุดส่งมอบล่าสุดคือรุ่น 32 จาก [session-40](outputs/session-40/build-result.json) แสดงยอดงบประมาณบน Dashboard และไทม์ไลน์ได้ตรงถึงหลักสตางค์ และค้นชื่อไฟล์แนบที่มีเครื่องหมายคำพูดได้ใน `Report` และ `Report - ปิดแล้ว` ชุดรุ่นก่อนหน้าเก็บไว้ในโฟลเดอร์ `outputs/` เป็นประวัติ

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
