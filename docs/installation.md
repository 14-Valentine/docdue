# คู่มือการติดตั้งและดูแลระบบ DocDue (รุ่น `session-36` / v28)

คู่มือนี้ครอบคลุมการติดตั้ง DocDue ตั้งแต่สร้าง Google Sheets เปล่าจนพร้อมใช้งานจริงครบทุกฟีเจอร์ (Web App, รายงานอัตโนมัติ, ระบบไฟล์แนบ PDF/DOCX, อีเมลแจ้งเตือนรายวัน และ Auto-Archive)

---

## สิ่งที่ต้องเตรียมก่อนเริ่ม

- บัญชี Google หลัก 1 บัญชีที่จะทำหน้าที่เป็น **เจ้าของระบบ (Owner)** — บัญชีนี้จะเป็นเจ้าของ Google Sheets, เจ้าของโฟลเดอร์ไฟล์แนบ, ผู้ส่งอีเมลแจ้งเตือน และเจ้าของไฟล์ Archive รายปี
- รายชื่อบัญชี Google ของแอดมิน/ทีมงานที่จะให้สิทธิ์ **Editor** บนชีต

---

## ขั้นตอนที่ 1: เตรียม Google Sheets ฐานข้อมูล

1. ลงชื่อเข้าใช้ Google Drive ด้วยบัญชี **เจ้าของระบบ (Owner)** แล้วสร้าง **Google Sheets เปล่า** 1 ไฟล์ (เช่น ตั้งชื่อว่า `DocDue Database`)
2. ตั้งค่าเขตเวลาให้ถูกต้อง (สำคัญมาก ระบบจะไม่ทำงานหากเขตเวลาไม่ตรง):
   - ไปที่เมนู **File → Settings (ไฟล์ → การตั้งค่า)**
   - ตั้ง **Time zone (เขตเวลา)** เป็น **`(GMT+07:00) Bangkok` (`Asia/Bangkok`)** แล้วกด **Save settings**
3. ตั้งค่าการแชร์ไฟล์ (**Share / แชร์**):
   - ตั้ง **General access** เป็น **Restricted (จำกัด)** ห้ามเปิดเป็นลิงก์สาธารณะ
   - เพิ่มบัญชี Google ของแอดมินที่ต้องใช้งานเป็นรายบุคคลด้วยสิทธิ์ **Editor** เท่านั้น
4. คัดลอก **Spreadsheet ID** จาก URL ของชีตเก็บไว้:
   ```text
   https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit
   ```

---

## ขั้นตอนที่ 2: สร้างโครงการ Apps Script หลักและวางไฟล์

1. เข้าไปที่ [script.google.com](https://script.google.com) ด้วยบัญชี **เจ้าของระบบ** แล้วกด **New project (โครงการใหม่)** (แนะนำให้สร้างเป็น Standalone Project แยกจากชีต เช่นตั้งชื่อ `DocDue Web App`)
2. ไปที่ **Project Settings (การตั้งค่าโครงการ)** ด้านซ้าย แล้วติ๊กเปิด:
   - **`Show "appsscript.json" manifest file in editor`** (แสดงไฟล์ Manifest `appsscript.json` ในตัวแก้ไข)
3. กลับมาที่หน้า **Editor (ตัวแก้ไข)** แล้วสร้าง/วางโค้ดให้ครบ **5 ไฟล์** ตามตารางนี้ (กดปุ่ม `+` เพื่อเพิ่มไฟล์ Script หรือ HTML ให้ชื่อตรงเป๊ะ):

   | ชื่อไฟล์ใน Apps Script Editor | ประเภทไฟล์ | ไฟล์ต้นฉบับใน Repository | หมายเหตุ |
   | --- | --- | --- | --- |
   | `Code.gs` | Script | [`apps-script/Code.gs`](../apps-script/Code.gs) | วางทับไฟล์ `Code.gs` เดิม |
   | `Index.html` | HTML | [`apps-script/Index.html`](../apps-script/Index.html) | ชื่อต้องขึ้นต้นด้วยตัวใหญ่ `Index` |
   | `PrivacyPolicy.html` | HTML | [`apps-script/PrivacyPolicy.html`](../apps-script/PrivacyPolicy.html) | หน้า `?privacy=1` |
   | `appsscript.json` | Manifest | [`apps-script/appsscript.json`](../apps-script/appsscript.json) | วางทับไฟล์ `appsscript.json` เดิม |
   | `Setup.gs` | Script | [`tools/Setup.gs`](../tools/Setup.gs) | **ใช้ชั่วคราวตอนติดตั้ง แล้วลบออกในขั้นตอนที่ 7** |

4. กด **Save (บันทึกโปรเจ็กต์ไปยังไดรฟ์)** (`Ctrl + S`)

> **แนะนำ:** สามารถตรวจสอบความครบถ้วนของไฟล์ที่คัดลอกเทียบกับค่า SHA-256 ใน [`apps-script/build-result.json`](../apps-script/build-result.json) ได้

---

## ขั้นตอนที่ 3: ตั้งค่า Script Properties และสร้างตารางฐานข้อมูล

1. ไปที่ **Project Settings (การตั้งค่าโครงการ) → Script Properties (คุณสมบัติสคริปต์)** แล้วกด **Add script property**:

   | Property | ค่าที่ต้องใส่ | จำเป็นไหม |
   | --- | --- | --- |
   | `SPREADSHEET_ID` | รหัสชีตจากขั้นตอนที่ 1 | **จำเป็น** |
   | `DOCDUE_ORG_NAME` | ชื่อองค์กรที่จะให้แสดงในอีเมลทดสอบ (เช่น `บริษัท ABC จำกัด`) | ไม่บังคับ |
   | `DOCDUE_ATTACHMENT_SERVICE_URL` | URL `/exec` ของบริการไฟล์แนบ *(เพิ่มในขั้นตอนที่ 5)* | เมื่อใช้ไฟล์แนบ |
   | `DOCDUE_ATTACHMENT_SERVICE_SECRET` | รหัสลับ Hex 64 ตัวอักษร *(เพิ่มในขั้นตอนที่ 5)* | เมื่อใช้ไฟล์แนบ |

   ดูรูปแบบตัวอย่างได้ที่ [`apps-script/script-properties.example.json`](../apps-script/script-properties.example.json)

2. กลับไปหน้า **Editor** เลือกไฟล์ `Setup.gs` เลือกฟังก์ชัน **`setupDocDueDatabase`** บนแถบด้านบน แล้วกด **Run (เรียกใช้)**
3. เมื่อ Google ขอสิทธิ์อนุญาต (Authorization) ให้กด **Review permissions** → เลือกบัญชีเจ้าของระบบ → กด **Allow**
4. ตรวจสอบใน Execution log ว่าขึ้นข้อความ:
   `DocDue: 7 tables and 3 branches ready.`
5. เปิดดูใน Google Sheets จะพบแท็บใหม่ครบ 7 แท็บ:
   `Documents`, `Branches` (มี 3 สาขาตั้งต้น: นวนคร, สุวรรณภูมิ, ชลบุรี — แก้ไข/เพิ่มสาขาในแท็บนี้ได้), `Recipients`, `NotificationJobs`, `NotificationAttempts`, `AuditLog` และ `DocumentPayloadParts`

> **หมายเหตุ:** คำสั่ง `setupDocDueDatabase` ใช้สำหรับชีตใหม่เท่านั้น ระบบจะปฏิเสธอัตโนมัติหากพบข้อมูลเดิมอยู่แล้วเพื่อป้องกันการเขียนทับ

---

## ขั้นตอนที่ 4: เผยแพร่ Web App และสร้างแท็บรายงาน (`Report`)

1. ใน Apps Script Editor กดปุ่ม **Deploy (การทำให้ใช้งานได้) → New deployment (การทำให้ใช้งานได้รายการใหม่)**
2. กดรูปเฟืองข้าง Select type เลือก **Web app (เว็บแอป)** แล้วตั้งค่าดังนี้:
   - **Description (คำอธิบาย):** `DocDue v1`
   - **Execute as (ดำเนินการในฐานะ):** **`User accessing the web app`** *(ผู้ใช้ที่เข้าถึงเว็บแอปนี้)*
   - **Who has access (ผู้ที่มีสิทธิ์เข้าถึง):** **`Anyone with Google account`** *(ทุกคนที่มีบัญชี Google — ใช้สำหรับให้ทีมงาน Editor เข้าได้หลายคน หรือเลือก `Only myself` หากใช้คนเดียว)*
   > แม้ตั้งเป็น "ทุกคนที่มีบัญชี Google" ตัวแอปจะตรวจสิทธิ์จาก Google Sheets ทุกคำขอ บัญชีที่ไม่ได้รับแชร์สิทธิ์ Editor บนชีตจะถูกปฏิเสธทันทีโดยไม่เห็นข้อมูลใดๆ
3. กด **Deploy** แล้วคัดลอก **Web app URL** (`https://script.google.com/macros/s/.../exec`) เก็บไว้ใช้งาน
4. *(แนะนำ)* สร้างแท็บรายงาน **`Report`** และ **`Report - ปิดแล้ว`** บน Google Sheets อัตโนมัติ:
   - ในไฟล์ `Setup.gs` เพิ่มฟังก์ชันเรียกสั้นๆ ชั่วคราว (ใส่ URL `/exec` ของข้อ 3):
     ```javascript
     function runReportSetupOnce() {
       setupDocDueReports_('https://script.google.com/macros/s/ใส่รหัสเว็บแอปของคุณ/exec');
     }
     ```
   - กด Save เลือก **`runReportSetupOnce`** แล้วกด **Run**
   - เปิด Google Sheets จะเห็นแท็บ `Report` (เอกสารที่กำลังติดตาม) และ `Report - ปิดแล้ว` พร้อมสูตรดึงข้อมูลและลิงก์เปิดไฟล์เอกสารอัตโนมัติ

---

## ขั้นตอนที่ 5: ติดตั้งระบบไฟล์แนบ PDF/DOCX (ไม่บังคับแต่แนะนำ)

ระบบไฟล์แนบแยกเป็นโปรเจกต์ Apps Script ที่รันในฐานะ **เจ้าของชีต** เพื่อเก็บไฟล์ PDF/DOCX (ไม่เกิน 5 MiB) ในโฟลเดอร์ Google Drive ส่วนตัวที่ไม่ได้แชร์ให้ใคร ทำให้เมื่อถอดสิทธิ์ Editor ออกจากชีต บุคคลนั้นจะเปิดไฟล์แนบไม่ได้ทันที

### 5.1 เตรียมโฟลเดอร์และไฟล์ Ledger ใน Google Drive (ด้วยบัญชีเจ้าของระบบ)
1. สร้างโฟลเดอร์ใหม่ใน My Drive ชื่อ **`DocDue Attachments`** — **ห้ามแชร์โฟลเดอร์นี้ให้ใครเด็ดขาด (`Restricted`)** แล้วคัดลอก Folder ID จาก URL (`https://drive.google.com/drive/folders/<FOLDER_ID>`)
2. สร้าง Google Sheets เปล่าอีก 1 ไฟล์ใน My Drive ชื่อ **`DocDue Attachment Ledger`** — **ห้ามแชร์ให้ใครเด็ดขาด (`Restricted`)**:
   - เปลี่ยนชื่อแท็บแรกเป็น **`Attachments`**
   - ใส่หัวตารางในแถวที่ 1 (คอลัมน์ A–E) ให้ตรงเป๊ะ:
     `requestId` | `actor` | `fingerprint` | `fileId` | `createdAt`
   - คัดลอก Spreadsheet ID ของไฟล์ Ledger นี้เก็บไว้
3. สร้างรหัสลับ HMAC ความยาว **64 ตัวอักษรฐานสิบหก (`0-9a-f`)** 1 ชุด (เช่นรันใน terminal: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`)

### 5.2 สร้างโครงการ Apps Script แยกสำหรับ `attachment-service`
1. เข้า [script.google.com](https://script.google.com) ด้วยบัญชี **เจ้าของระบบ** กด **New project** ตั้งชื่อว่า `DocDue Attachment Service`
2. ใน **Project Settings** ติ๊กเปิด `Show "appsscript.json" manifest file in editor`
3. วางไฟล์ 2 ไฟล์:
   - `Code.gs` ← [`apps-script/attachment-service/Code.gs`](../apps-script/attachment-service/Code.gs)
   - `appsscript.json` ← [`apps-script/attachment-service/appsscript.json`](../apps-script/attachment-service/appsscript.json)
   *(ไฟล์ `appsscript.json` นี้เปิดใช้งาน Advanced Drive Service v3 ไว้ให้แล้ว)*
4. ใน **Project Settings → Script Properties** ของ `DocDue Attachment Service` เพิ่มค่า **4 ตัว**:

   | Property | ค่าที่ใส่ |
   | --- | --- |
   | `SPREADSHEET_ID` | รหัสชีตฐานข้อมูลหลักจากขั้นตอนที่ 1 |
   | `DOCDUE_ATTACHMENT_FOLDER_ID` | รหัสโฟลเดอร์ `DocDue Attachments` จากข้อ 5.1 |
   | `DOCDUE_ATTACHMENT_LEDGER_ID` | รหัสชีต `DocDue Attachment Ledger` จากข้อ 5.1 |
   | `DOCDUE_ATTACHMENT_SERVICE_SECRET` | รหัสลับ Hex 64 ตัวอักษรที่สร้างไว้ |

5. กด **Save** แล้วกด **Deploy → New deployment → Web app**:
   - **Execute as:** **`Me`** *(บัญชีเจ้าของระบบ)*
   - **Who has access:** **`Anyone`** *(ทุกคน — ระบบป้องกันด้วยลายเซ็น HMAC-SHA256 และตรวจสิทธิ์ Editor บนชีตทุกคำขอ จึงไม่มีใครเรียกตรงได้หากไม่มีรหัสลับ 64 หลัก)*
6. กด **Deploy**, อนุญาตสิทธิ์ Google เมื่อระบบถาม แล้วคัดลอก **Web app URL** ของ `attachment-service`

### 5.3 เชื่อมโครงการหลักกับ `attachment-service`
1. กลับไปที่โครงการ **DocDue Web App (โครงการหลัก)** → **Project Settings → Script Properties**
2. เพิ่ม Property อีก 2 ตัว:
   - `DOCDUE_ATTACHMENT_SERVICE_URL` = URL `/exec` ของ `attachment-service` จากข้อ 5.2
   - `DOCDUE_ATTACHMENT_SERVICE_SECRET` = รหัสลับ Hex 64 ตัวอักษรชุดเดียวกัน

---

## ขั้นตอนที่ 6: ติดตั้ง Trigger แจ้งเตือนอีเมลและ Auto-Archive

1. ในโครงการ **DocDue Web App (โครงการหลัก)** เปิดไฟล์ `Setup.gs`
2. เลือกฟังก์ชัน **`setupDocDueTrigger`** แล้วกด **Run** ด้วยบัญชี **เจ้าของระบบ**
   - ระบบจะตรวจสิทธิ์ส่งอีเมล (`MailApp`) และติดตั้ง Trigger `runNotificationTrigger_` ทุก 5 นาที (ส่งแจ้งเตือนรายวันช่วง **08:00–09:00 น. เวลาไทย** งานค้างส่งต่อภายในวัน และตรวจ **Auto-Archive** อัตโนมัติวันละครั้งหลังรอบเช้าเสร็จ)
3. *(แนะนำ หากต้องการให้ Editor กดส่งอีเมลทดสอบจากหน้าเว็บได้)* เพิ่มฟังก์ชันชั่วคราวใน `Setup.gs`:
   ```javascript
   function setupDocDueEmailTestQueue() {
     installEmailTestTrigger_();
   }
   ```
   กด Save เลือก **`setupDocDueEmailTestQueue`** แล้วกด **Run**
4. เปิดเมนู **Triggers (ทริกเกอร์)** ด้านซ้ายของ Apps Script Editor ตรวจสอบว่ามี Trigger ครบ **2 ตัว**:
   - `runNotificationTrigger_` — Time-driven (ทุก 5 นาที)
   - `runEmailTestTrigger_` — Time-driven (ทุก 5 นาที)

---

## ขั้นตอนที่ 7: ลบไฟล์ชั่วคราว `Setup.gs` และตรวจสอบความพร้อม

1. กลับไปหน้า **Editor** คลิกจุดสามจุดข้างไฟล์ **`Setup.gs`** แล้วเลือก **Delete (ลบ)** จากนั้นกด **Save**
2. อัปเดต Deployment เดิมให้ใช้โค้ดที่ลบ `Setup.gs` ออกแล้ว:
   - ไปที่ **Deploy → Manage deployments (จัดการการทำให้ใช้งานได้)**
   - กดรูปดินสอ **Edit (แก้ไข)** → ช่อง Version เลือก **New version** → กด **Deploy** *(การอัปเดตวิธีนี้จะรักษา URL `/exec` เดิมไว้เสมอ)*
3. ทดสอบระบบด้วยฟังก์ชัน **`verifySetup_`** (เลือก `verifySetup_` ใน `Code.gs` แล้วกด **Run**):
   - ยืนยันผล `ok: true` ใน Execution log
4. เปิด **Web app URL** ด้วยเบราว์เซอร์:
   - ทดสอบเข้าด้วยบัญชี **เจ้าของระบบ** และบัญชี **Editor** (ครั้งแรก Google จะให้กดอนุญาตสิทธิ์)
   - ตรวจว่า Dashboard โหลดปกติ แสดงการ์ด **สุขภาพการแจ้งเตือนอีเมล** และ **พื้นที่ชีตและ Auto-Archive**
   - เปิดเมนู **ผู้รับอีเมล** เพิ่มรายชื่อและอีเมล แล้วกด **ส่งทดสอบ** เพื่อยืนยันว่าได้รับอีเมลจริง
   - ทดลองสร้างเอกสาร 1 รายการ (แนบ PDF ทดสอบได้) แล้วกด **เปิดไฟล์แนบ** จากนั้นกด **ปิดรายการ** เพื่อยืนยันการทำงานครบวงจร
   - ทดสอบเปิดด้วยบัญชี Google อื่นที่ **ไม่ได้แชร์สิทธิ์ชีต** เพื่อยืนยันว่าระบบปฏิเสธการเข้าถึงอย่างถูกต้อง

---

## การดูแลระบบระยะยาว & Auto-Archive

### การทำงานของ Auto-Archive (อัตโนมัติ)
แต่ละแท็บใน Google Sheets มีเพดานความปลอดภัย **10,000 แถวข้อมูล** ระบบมี **Auto-Archive** ทำงานให้อัตโนมัติวันละครั้งหลังรอบแจ้งเตือนเช้าเสร็จ:
- **เก็บย้อนหลังในชีตหลัก 365 วัน** สำหรับแท็บ Log (`NotificationJobs`, `NotificationAttempts`, `AuditLog` และ `DocumentPayloadParts` ที่ไม่มีอ้างอิง)
- **โหมดเร่งย้ายอัตโนมัติ (Safety Valve)**: หากแท็บ Log ใดใช้พื้นที่ถึง **75% (7,500 แถว)** ระบบจะลดเกณฑ์เก็บชั่วคราวเป็น **90 วัน** เพื่อป้องกันไม่ให้ชน 10,000 แถว
- **ไฟล์ Archive รายปี**: ระบบจะสร้างไฟล์ `DocDue-Archive-YYYY` ใน My Drive ของเจ้าของชีตโดยอัตโนมัติ **เฉพาะเมื่อมีแถวที่ต้องย้ายจริง** และแตกภาคต่อ (`-2`, `-3`) เมื่อไฟล์ปีนั้นใกล้เต็ม โดยใช้สิทธิ์ `spreadsheets` เดิม (ไม่ต้องขอสิทธิ์ Drive เพิ่ม)
- **ความปลอดภัยของข้อมูล**: ยืนยันการเขียนอ่านทวนในไฟล์ Archive ครบ 100% ก่อนจึงค่อยเคลียร์แถวออกจากชีตหลัก ไม่ย้ายเอกสารใน `Documents`, ไม่ย้ายงานค้าง (`pending:*`, `conflict:*`, `needs_review`, `needs_fix`) และไม่ย้ายงานแจ้งเตือนของเอกสารที่ยัง `active` เพื่อกันส่งอีเมลซ้ำ
- **ตั้งค่าปลายทางเอง (ไม่บังคับ)**: หากต้องการกำหนดไฟล์ Archive เอง ให้เพิ่ม `DOCDUE_ARCHIVE_SPREADSHEET_ID` ใน Script Properties

### คำสั่งสำหรับเจ้าของชีตใน Apps Script Editor
*(รันได้เฉพาะเจ้าของชีตจาก Apps Script Editor เท่านั้น ไม่เปิดให้เรียกจากหน้าเว็บ)*

| ฟังก์ชัน | หน้าที่ |
| --- | --- |
| `verifySetup_()` | ตรวจโครงสร้างฐานข้อมูล ความจุทุกแท็บ และสถานะ Auto-Archive |
| `archiveOldLogs_()` | สั่งรัน Auto-Archive ทันที (รองรับ `archiveOldLogs_({ dryRun: true })` เพื่อดูจำนวนแถวที่จะย้ายโดยไม่แก้ไขข้อมูล) |
| `reviewNotificationJobs_()` | ตรวจรายชื่องานส่งอีเมลที่ติดสถานะ `needs_review` / `needs_fix` พร้อมรหัสยืนยันสำหรับส่งซ้ำ |
| `reviewDocumentConflicts_()` | ตรวจรายการบันทึกเอกสารที่ติดสถานะขัดแย้ง (`conflict:*`) |
| `listUnreferencedAttachments_()` | ตรวจรายชื่อไฟล์ในโฟลเดอร์ Drive ที่ไม่มีเอกสารใดอ้างอิงแล้ว (อ่านอย่างเดียว ไม่ลบไฟล์อัตโนมัติ) |

### การแก้ไขซอร์สโค้ดและบิลด์ `Index.html` ใหม่ในอนาคต
หากต้องการปรับแก้หน้าตาหรือข้อความใน `src/` (`main.jsx`, `RecipientsDialog.jsx`, `model.js`, `api.js`, `styles.css`):
1. ติดตั้ง Node.js 22.12+ แล้วรัน `npm ci` ในโฟลเดอร์โครงการ
2. ทดลองแก้ไขและดูตัวอย่างในเครื่องด้วย `npm run dev` (เปิด `http://127.0.0.1:5173/` ข้อมูลจำลอง ไม่แตะ Google Sheets จริง)
3. เมื่อแก้ไขเสร็จ รันคำสั่งสร้างไฟล์สำหรับ Apps Script:
   ```sh
   npm run build:gas -- session-37
   ```
   *(เปลี่ยนเลขหลัง `session-` เป็นเลขถัดไปทุกครั้ง)* คำสั่งนี้จะอัปเดต `apps-script/Index.html` และ `apps-script/build-result.json` พร้อมสร้างชุดไฟล์พร้อมติดตั้งใน `outputs/session-37/`

### การอัปเดตเวอร์ชันใหม่ขึ้น Production
1. สำรองไฟล์ Google Sheets ฐานข้อมูลเก็บไว้ 1 ชุดก่อนอัปเดตทุกครั้ง
2. วางโค้ด `apps-script/Code.gs` และ `apps-script/Index.html` รุ่นใหม่ทับใน Apps Script Editor แล้วกด Save (ไม่ต้องแก้ไข `appsscript.json` เว้นแต่มีแจ้งเปลี่ยน)
3. ไปที่ **Deploy → Manage deployments → Edit → เลือก New version → กด Deploy** เพื่ออัปเดตโดยใช้ URL เดิมตลอดไป
