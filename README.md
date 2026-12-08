# DocDue — ระบบติดตามวันครบกำหนดและต่ออายุเอกสาร

เว็บแอปภายในองค์กรสำหรับติดตามวันหมดอายุเอกสาร/สัญญา ประวัติการต่ออายุ งบประมาณต่ออายุ และส่งอีเมลแจ้งเตือนรายบุคคลล่วงหน้า ทำงานบน **Google Sheets + Google Apps Script + MailApp** (ไม่มีค่าใช้จ่ายเซิร์ฟเวอร์รายเดือน และไม่โหลด JavaScript จาก CDN ตอนรันจริง)

> **รุ่นติดตั้งล่าสุด:** `session-36` (v28) — รวมฟีเจอร์ครบชุดพร้อมระบบเร่งความเร็ว Google Sheets cache, การ์ดวิเคราะห์ Dashboard ครบชุด, แท็บรายงาน `Report` / `Report - ปิดแล้ว`, และ **Auto-Archive + Storage Health** สำหรับใช้งานระยะยาว 5–10 ปี+

---

## ความสามารถหลักในเวอร์ชันล่าสุด

- **Dashboard ภาพรวมครบวงจร**: การ์ดสรุปสถานะ (หมดอายุแล้ว / ใกล้หมดอายุ / ปกติ / ไม่มีวันหมดอายุ), ตัวกรองปี พ.ศ. / ประเภทเอกสาร / สาขา + ปุ่มล้างตัวกรอง, แถบเตือนความเสี่ยงเงียบ (**Silent Risk Alert**), สรุปงบประมาณต่ออายุ (30 / 90 วัน / ทั้งปี), แนวโน้มหมดอายุรายเดือน (3 / 6 เดือน), กราฟแยกตามสาขาแบบคลิกกรองได้, สุขภาพการแจ้งเตือนอีเมล และ **พื้นที่ชีต & Auto-Archive**
- **จัดการเอกสารและรอบต่ออายุ**: เพิ่ม แก้ไข ต่ออายุ ปิดรายการพร้อมหมายเหตุการปิด และดูประวัติย้อนหลังทุกรอบ (รองรับทั้งเอกสารที่มีวันหมดอายุและไม่มีวันหมดอายุ)
- **ไฟล์แนบปลอดภัย (PDF / DOCX ≤ 5 MiB)**: เก็บไฟล์ในโฟลเดอร์ Google Drive ส่วนตัวของเจ้าของชีตผ่าน `attachment-service` แยกสิทธิ์ หากถอดสิทธิ์ Editor บนชีตจะเปิดไฟล์แนบไม่ได้ทันที
- **แจ้งเตือนอีเมลอัตโนมัติรายวัน**: ส่งจากบัญชีเจ้าของชีตช่วง **08:00–09:00 น. เวลาไทย** (งานค้างส่งต่อภายในวัน) พร้อมระบบผู้รับอีเมลและคิวส่งอีเมลทดสอบสำหรับ Editor
- **แท็บรายงานพร้อมใช้งาน**: สร้างแท็บ `Report` และ `Report - ปิดแล้ว` บน Google Sheets อัตโนมัติ พร้อมลิงก์เปิดไฟล์เอกสาร
- **Auto-Archive ระยะยาว**: ย้าย Log เก่าที่จบงานแล้ว (`NotificationJobs`, `NotificationAttempts`, `AuditLog`, และ `DocumentPayloadParts` กำพร้า) ไปเก็บในไฟล์ Google Sheet แยกรายปี (`DocDue-Archive-YYYY`) อัตโนมัติ (เก็บในชีตหลัก 365 วัน และเร่งย้ายที่ 90 วันหากแท็บใดเกิน 75%) โดยไม่แตะต้อง `Documents` และไม่ขอสิทธิ์ Drive เพิ่ม

---

## โครงสร้างไฟล์ใน Repository นี้

Repository นี้เก็บเฉพาะ **ไฟล์ติดตั้งเวอร์ชันล่าสุด (`session-36` / v28)** และ **ซอร์สโค้ดสำหรับแก้ไข/บิลด์เองในอนาคต** (นำไฟล์เวอร์ชันเก่าและไฟล์ที่ไม่จำเป็นออกทั้งหมด):

```text
.
├── README.md                                  # ภาพรวม, Quick Start และคำสั่งบิลด์
├── docs/
│   ├── installation.md                        # คู่มือการติดตั้งและดูแลระบบแบบละเอียดทุกขั้น
│   └── user-guide.md                          # คู่มือการใช้งานสำหรับแอดมินและผู้ดูแล
├── apps-script/                               # ไฟล์พร้อมติดตั้งขึ้น Google Apps Script ทันที
│   ├── Code.gs                                # โค้ดหลังบ้านหลัก (Google Apps Script)
│   ├── Index.html                             # หน้าเว็บแอป (รวม React/Lucide แล้ว ไม่ใช้ CDN)
│   ├── PrivacyPolicy.html                     # หน้านโยบายความเป็นส่วนตัว (?privacy=1)
│   ├── appsscript.json                        # การตั้งค่า Manifest และ OAuth Scopes
│   ├── script-properties.example.json         # ตัวอย่างค่า Script Properties
│   ├── build-result.json                      # ค่า SHA-256 สำหรับตรวจสอบความครบถ้วนของไฟล์
│   └── attachment-service/
│       ├── Code.gs                            # บริการเก็บ/อ่านไฟล์แนบ PDF/DOCX (แยกโปรเจกต์)
│       └── appsscript.json                    # Manifest ของบริการไฟล์แนบ (Drive API v3)
├── src/                                       # ซอร์สโค้ด Frontend (React 19 + CSS)
│   ├── main.jsx                               # หน้า Dashboard, รายการเอกสาร, ฟอร์ม, ประวัติ
│   ├── RecipientsDialog.jsx                   # หน้าจัดการผู้รับอีเมลและส่งอีเมลทดสอบ
│   ├── api.js                                 # ตัวเชื่อมต่อ Apps Script และโหมดทดลอง (Demo)
│   ├── model.js                               # ตรรกะคำนวณวันหมดอายุ, งบประมาณ, กรองข้อมูล
│   └── styles.css                             # สไตล์ทั้งหมดของเว็บแอป
├── tools/
│   ├── Setup.gs                               # สคริปต์ชั่วคราวสำหรับติดตั้งฐานข้อมูล, Report และ Trigger
│   └── apps-script-build.mjs                  # สคริปต์รวมซอร์สโค้ด src/ เป็น apps-script/Index.html
├── public/favicon.svg
├── index.html
├── vite.config.js
├── package.json
└── package-lock.json
```

---

## สรุปขั้นตอนการติดตั้ง (Quick Start)

ดูคำอธิบายละเอียดพร้อมตัวอย่างทุกหน้าจอและวิธีแก้ปัญหาได้ที่ **[คู่มือการติดตั้งและดูแลระบบฉบับเต็ม](docs/installation.md)**

1. **สร้าง Google Sheets เปล่า** ด้วยบัญชีเจ้าของระบบ ตั้งสิทธิ์เป็น **Restricted** ตั้งเขตเวลาเป็น **Asia/Bangkok** และแชร์สิทธิ์ **Editor** ให้เฉพาะแอดมินที่ใช้งาน
2. **สร้างโครงการ Apps Script หลัก** เปิดแสดง `appsscript.json` ใน Project Settings แล้วนำไฟล์ 5 ไฟล์เข้าไปวางด้วยชื่อเดิม:
   - `apps-script/Code.gs` → `Code.gs`
   - `apps-script/Index.html` → `Index.html`
   - `apps-script/PrivacyPolicy.html` → `PrivacyPolicy.html`
   - `apps-script/appsscript.json` → `appsscript.json`
   - `tools/Setup.gs` → `Setup.gs` *(ลบออกหลังติดตั้งเสร็จ)*
3. **ตั้งค่า Script Properties** ใน Project Settings: ใส่ `SPREADSHEET_ID` (รหัสชีตจากข้อ 1) และกำหนด `DOCDUE_ORG_NAME` (ไม่บังคับ)
4. **สร้างโครงสร้างฐานข้อมูล**: เลือกฟังก์ชัน `setupDocDueDatabase` แล้วกด **Run** ด้วยบัญชีเจ้าของชีต (จะได้ 7 แท็บพร้อมสาขาตั้งต้น)
5. **เผยแพร่ Web App**: ไปที่ **Deploy → New deployment → Web app** ตั้ง **Execute as** = `User accessing the web app` และ **Who has access** = `Anyone with Google account` แล้วเก็บ URL `/exec` ไว้
6. **สร้างแท็บรายงาน** *(แนะนำ)*: รัน `setupDocDueReports_('<WEB_APP_URL>')` เพื่อสร้างแท็บ `Report` และ `Report - ปิดแล้ว`
7. **ติดตั้งบริการไฟล์แนบ** *(หากต้องการแนบ PDF/DOCX)*: สร้างโครงการ Apps Script แยกด้วยไฟล์ใน `apps-script/attachment-service/` ตามขั้นตอนที่ 5 ใน [docs/installation.md](docs/installation.md#5-ติดตั้งระบบไฟล์แนบ-pdfdocx-ไม่บังคับแต่แนะนำ)
8. **ตั้ง Trigger แจ้งเตือนและ Auto-Archive**: รัน `setupDocDueTrigger` (และ `installEmailTestTrigger_` หากต้องการให้ Editor ส่งเมลทดสอบได้) จากนั้น **ลบ `Setup.gs` ออกจาก Editor** แล้วอัปเดต Deployment เป็นเวอร์ชันใหม่

---

## แก้ไขซอร์สโค้ดและบิลด์ใหม่ในอนาคต (สำหรับนักพัฒนา)

ต้องมี **Node.js 22.12 ขึ้นไป** และ `npm`:

```sh
# 1. ติดตั้งไลบรารีสำหรับบิลด์
npm ci

# 2. เปิดพรีวิวโหมดทดลอง (Demo) ในเครื่องที่ http://127.0.0.1:5173/
npm run dev

# 3. หลังแก้ไขไฟล์ใน src/ ให้บิลด์สร้าง apps-script/Index.html ใหม่
npm run build:gas -- session-37
```

เมื่อรัน `npm run build:gas -- session-37` ระบบจะคอมไพล์และรวม React + Lucide + CSS ลงใน `apps-script/Index.html` อัตโนมัติ พร้อมบันทึกไฟล์และค่า SHA-256 ไว้ใน `outputs/session-37/` จากนั้นคัดลอก `apps-script/Index.html` (และ `apps-script/Code.gs` หากแก้ไขหลังบ้าน) ไปวางใน Apps Script Editor แล้วกด **Deploy → Manage deployments → Edit → New version → Deploy**

---

## เอกสารเพิ่มเติม

- [คู่มือการติดตั้งและดูแลระบบแบบละเอียด (docs/installation.md)](docs/installation.md)
- [คู่มือการใช้งานสำหรับแอดมิน (docs/user-guide.md)](docs/user-guide.md)
