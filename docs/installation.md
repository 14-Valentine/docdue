# ติดตั้งและดูแล DocDue

## 1. เตรียม Google Sheets และ Apps Script

1. ใช้บัญชี Google ของผู้ดูแลสร้าง Google Sheets เปล่าใน My Drive ตั้ง **General access** เป็น **Restricted** และตั้งเขตเวลาเป็น **Asia/Bangkok** แชร์สิทธิ์ Editor ให้เฉพาะแอดมินที่ต้องจัดการข้อมูล เพิ่มบัญชีเป็นรายบุคคล
2. สร้างโครงการ Apps Script แยกสำหรับชีตนี้ เปิด **Project Settings** เปิดตัวเลือกแสดง `appsscript.json` แล้วคัดลอกไฟล์ต่อไปนี้เข้า Editor ด้วยชื่อเดิม

   | ไฟล์ | ตำแหน่งต้นฉบับ |
   | --- | --- |
   | `Code.gs` | [`apps-script/Code.gs`](../apps-script/Code.gs) |
   | `Index.html` | [`apps-script/Index.html`](../apps-script/Index.html) |
   | `PrivacyPolicy.html` | [`apps-script/PrivacyPolicy.html`](../apps-script/PrivacyPolicy.html) |
   | `appsscript.json` | [`apps-script/appsscript.json`](../apps-script/appsscript.json) |
   | `Setup.gs` | [`tools/Setup.gs`](../tools/Setup.gs) |

   หากต้องการเปิดใช้งานฟีเจอร์แนบไฟล์สัญญา (PDF/DOCX ไม่เกิน 5 MiB) ให้สร้างโครงการ Apps Script แยกสำหรับบริการไฟล์แนบด้วยบัญชีเจ้าของชีต ใช้ไฟล์ [`apps-script/attachment-service/Code.gs`](../apps-script/attachment-service/Code.gs) และ [`apps-script/attachment-service/appsscript.json`](../apps-script/attachment-service/appsscript.json) เปิด Advanced Drive Service v3 และตั้งค่า Script Properties `SPREADSHEET_ID` และ `DOCDUE_ATTACHMENT_SERVICE_SECRET` ให้ตรงกับ `DOCDUE_ATTACHMENT_SERVICE_URL` และ `DOCDUE_ATTACHMENT_SERVICE_SECRET` ในโครงการหลัก จากนั้นรัน `setupAttachmentStorage_` ครั้งเดียวจาก Editor ด้วยบัญชีเจ้าของ ฟังก์ชันนี้จะสร้างโฟลเดอร์ `DocDue Attachments` และชีต `DocDue Attachment Ledger` พร้อมแท็บ `Attachments` และหัวตาราง แล้วบันทึก `DOCDUE_ATTACHMENT_FOLDER_ID` และ `DOCDUE_ATTACHMENT_LEDGER_ID` ใน Script Properties ให้อัตโนมัติ รันซ้ำได้โดยไม่สร้างไฟล์ซ้ำ สิทธิ์ `drive.file` จำกัดการเข้าถึงเฉพาะโฟลเดอร์ ชีตบันทึก และไฟล์ที่บริการนี้สร้างขึ้นเท่านั้น

3. ใน **Project Settings → Script properties** เพิ่ม `SPREADSHEET_ID` เป็นส่วนระหว่าง `/d/` และ `/edit` ของ URL ชีตที่สร้างในข้อ 1 ดูชื่อค่าจาก [ไฟล์ตัวอย่าง](../apps-script/script-properties.example.json)
4. จาก Editor เลือก `setupDocDueDatabase` แล้วกด **Run** ด้วยบัญชีเจ้าของชีต อนุญาตสิทธิ์ Google เมื่อระบบถาม ผลสำเร็จจะสร้างเจ็ดแท็บ (`Documents`, `Branches`, `Recipients`, `NotificationJobs`, `NotificationAttempts`, `AuditLog`, `DocumentPayloadParts`) พร้อมหัวคอลัมน์และสาขา นวนคร สุวรรณภูมิ และชลบุรี ในแท็บ `Branches` คำสั่งนี้ใช้สำหรับชีตใหม่หรือแท็บที่มีแค่หัวตารางและสาขาตั้งต้นเท่านั้น สำรองไฟล์ก่อนติดตั้งหากชีตมีข้อมูลเดิม
5. หากต้องการแท็บรายงานแบบกรองได้ใน Google Sheets (`Report` และ `Report - ปิดแล้ว` ที่มีแถวกรอง Plain Text แถวที่ 2 พร้อม dropdown สาขา และสูตร `FILTER`+`SEARCH` แถวที่ 3) ให้สร้างฟังก์ชันเรียก `setupDocDueReports_('URL_ของ_Web_App')` หรืออัปเกรดสูตรเดิมด้วย `setupDocDueReports_('URL_ของ_Web_App', { updateFormulas: true })` ด้วยบัญชีเจ้าของชีต แล้วลบฟังก์ชันชั่วคราวออกหลังรันสำเร็จ

## 2. เผยแพร่ Web App

1. ใน Editor เลือก **Deploy → New deployment → Web app** ตั้ง **Execute as** เป็น **User accessing the web app** และ **Who has access** เป็น **Anyone with Google account** สำหรับใช้งานหลายบัญชี หากใช้เฉพาะเจ้าของให้เลือก **Only myself** แอปตรวจสิทธิ์ของชีตอีกครั้งทุกคำขอ
2. เปิด URL `/exec` ที่แสดงหลังเผยแพร่ด้วยบัญชีเจ้าของและ Editor ให้ทั้งสองบัญชียอมรับสิทธิ์ Google ตามที่แอปใช้ ตรวจว่า Dashboard โหลดและเห็นข้อมูลของชีต ทดลองบันทึกรายการสมมติที่ปิดแจ้งเตือนในชีตทดสอบ แล้วโหลดหน้าใหม่เพื่อดูว่าข้อมูลคงอยู่ ใช้อีกบัญชีที่ไม่มีสิทธิ์แชร์ชีตเพื่อตรวจว่าระบบปฏิเสธการเข้าถึง
3. เมื่อต้องการอัปเดตแอปโดยเก็บ URL เดิม ให้เปิด **Deploy → Manage deployments** แก้ deployment เดิม แล้วเลือก **New version** คงการตั้งค่าสิทธิ์เดิมและตรวจ URL หลังอัปเดต [คู่มือ Web Apps ของ Google](https://developers.google.com/apps-script/guides/web)

## 3. ตั้งอีเมลและ Trigger

1. เปิดเมนู **ผู้รับอีเมล** เพิ่มผู้ดูแลและยืนยันอีเมลปลายทาง เจ้าของส่งทดสอบได้โดยตรง ส่วน Editor ขอส่งผ่านคิวของบัญชีเจ้าของ
2. ให้บัญชีเจ้าของชีตรัน `setupDocDueTrigger` เพื่อให้สิทธิ์ MailApp และติดตั้ง `runNotificationTrigger_` ทุก 5 นาที โดยเริ่มคิวแจ้งเตือนประจำวันช่วง **08:00–09:00 น. เวลาไทย**
3. หากต้องการให้ Editor ขอส่งทดสอบ ให้เพิ่มฟังก์ชันชั่วคราว `function setupDocDueEmailTestQueue() { installEmailTestTrigger_(); }` ใน `Setup.gs` แล้วรัน `setupDocDueEmailTestQueue` ด้วยบัญชีเจ้าของชีต ตรวจในหน้า **Triggers** ว่ามี `runEmailTestTrigger_` และ `runNotificationTrigger_` อย่างละหนึ่งตัวและทั้งคู่รันทุก 5 นาที จากนั้นนำ `Setup.gs` ออกจาก Editor และเผยแพร่เวอร์ชันใหม่บน deployment เดิม [คู่มือ Installable Triggers ของ Google](https://developers.google.com/apps-script/guides/triggers/installable)
4. ในฟอร์มเอกสาร เลือกเปิดเตือน รอบเตือน และผู้รับ หลังรอบแรกตรวจ **Executions**, `NotificationJobs` และ `NotificationAttempts` สถานะ `accepted` หมายถึง MailApp รับคำขอแล้ว ตรวจกล่องขาเข้าของผู้รับเพื่อยืนยันว่าอีเมลถึงปลายทาง

## สร้าง HTML ใหม่หลังแก้ frontend

1. รัน `npm run build:gas -- session-N` (เปลี่ยน `N` เป็นหมายเลขเซสชันใหม่) คำสั่งนี้ใช้ `esbuild` รวม React และไอคอนลงใน `apps-script/Index.html` และบันทึกชุดติดตั้งใน `outputs/session-N/` (ไม่โหลด JavaScript จาก CDN ตอนรันจริง)
2. หากต้องการปุ่มกดคัดลอกไฟล์แต่ละตัว รัน `npm run prototype` แล้วเปิด `http://127.0.0.1:5173/tools/build.html` ตรวจ SHA-256 เทียบกับ `build-result.json` จากนั้นรัน `npm test` และ `npm run build`
3. ใช้ `Code.gs` ที่รากของชุดติดตั้งสำหรับระบบหลักช่วง **08:00–09:00 น.** หากซ้อมส่งในโครงการและชีตแยก ให้ใช้ `test-10/Code.gs` จากเซสชันเดียวกันสำหรับช่วง **10:00–11:00 น.** และใช้อีเมลผู้รับทดสอบที่ยืนยันแล้ว

## เฝ้าระวังพื้นที่ของชีต และ Auto-Archive

หน้า Dashboard แสดงการ์ด **สุขภาพพื้นที่ชีต** (`StorageHealthCard`) ที่รายงานจำนวนแถวที่ใช้ใน `Documents`, `AuditLog`, `NotificationJobs`, `NotificationAttempts` และ `DocumentPayloadParts` พร้อมสถานะ **Auto-Archive** ซึ่งย้ายบันทึกประวัติเก่าเกินกำหนดของ `NotificationJobs`, `NotificationAttempts` และ `AuditLog` ไปเก็บในไฟล์ Google Sheets สำรองรายปี (`DocDue-Archive-YYYY`) ใน My Drive ของเจ้าของชีตโดยอัตโนมัติ (ไม่แตะต้องแท็บ `Documents`)

นอกจากนี้ ให้ผู้ดูแลตรวจสัปดาห์ละครั้งและบันทึกวันที่ ชื่อแท็บ แถวสุดท้าย จำนวนที่ใช้ และจำนวนที่เหลือ แต่ละแท็บมีเพดาน **10,000 แถวข้อมูล** โดยแถวที่ 1 เป็นหัวตาราง คำนวณจำนวนที่ใช้จาก `getLastRow() - 1` จึงรวมแถวว่างคั่นก่อนแถวสุดท้ายไว้ด้วย จำนวนที่เหลือคือ `max(0, 10000 - จำนวนที่ใช้)` เมื่อแถวสุดท้ายอยู่ที่ 8,001 แม้มีแถวว่างคั่น ให้บันทึกว่าใช้ 8,000 เหลือ 2,000 แถว เมื่อแถวสุดท้ายอยู่ที่ 9,001 ให้บันทึกว่าใช้ 9,000 เหลือ 1,000 แถว

หากต้องการตัวเลขเดียวกับที่ระบบใช้ ให้รันตัวอย่างนี้ในโครงการ Apps Script แยกด้วยบัญชีผู้ดูแล ใส่รหัสชีตของสภาพแวดล้อมที่จะตรวจ แล้วอ่านผลจาก Execution log โค้ดอ่านเฉพาะตำแหน่งแถวสุดท้ายและแสดงยอดรวม หากพบ `missing_table_or_header` ให้ตรวจว่ามีแท็บและหัวตารางถูกต้องก่อนใช้ผล

```javascript
function inspectDocDueCapacity() {
  const book = SpreadsheetApp.openById('ใส่รหัสชีตที่จะตรวจ');
  const limit = 10000;
  const report = ['Documents', 'AuditLog', 'NotificationJobs', 'NotificationAttempts', 'DocumentPayloadParts'].map(table => {
    const sheet = book.getSheetByName(table);
    const lastRow = sheet ? sheet.getLastRow() : 0;
    if (lastRow < 1) return { table, status: 'missing_table_or_header' };
    const used = lastRow - 1;
    return { table, lastRow, used, remaining: Math.max(0, limit - used) };
  });
  console.log(JSON.stringify(report));
}
```

| จำนวนแถวที่ใช้ต่อแท็บ | สิ่งที่ผู้ดูแลต้องทำ |
| --- | --- |
| ต่ำกว่า 8,000 | บันทึกยอดตามรอบรายสัปดาห์ |
| 8,000–8,999 | เทียบกับยอดครั้งก่อนเพื่อคาดการณ์เวลาใกล้เต็ม ระบุผู้รับผิดชอบและเริ่มวางแผนสำรองกับวิธีรักษาประวัติ |
| 9,000–9,999 | แจ้งเจ้าของระบบ เตรียมแผนแก้ไขและนัดซ้อมในสำเนาก่อนเต็ม ตรวจยอดทุกวันจนกว่าจะจัดการความเสี่ยงได้ |
| ตั้งแต่ 10,000 | ตรวจข้อความผิดพลาดใน Web App และ Executions แล้วแจ้งเจ้าของทันที แถวสุดท้ายที่ 10,001 คือเต็ม หากเกินแถว 10,001 การอ่านแท็บนั้นอาจถูกปฏิเสธด้วย `DATA_LIMIT` |

| แท็บ | ผลกระทบเมื่อเต็ม |
| --- | --- |
| `Documents` | เพิ่มเอกสารและสร้างรอบต่ออายุใหม่ไม่ได้ การอ่านและแก้ไขแถวเดิมยังทำได้หากแท็บที่เกี่ยวข้องมีพื้นที่ |
| `AuditLog` | บันทึกการเพิ่ม แก้ไข ปิด และต่ออายุเอกสารไม่ได้ รวมถึงการบันทึกผู้รับและการส่งอีเมลทดสอบที่ต้องเพิ่มประวัติ |
| `NotificationJobs` | สร้างงานแจ้งเตือนใหม่ไม่ได้ เอกสารที่ถึงรอบอาจพลาดการเตือน |
| `NotificationAttempts` | ส่งแจ้งเตือนในรอบที่ต้องเพิ่มบันทึกการส่งไม่ได้ แม้จะมีงานในคิวแล้ว |
| `DocumentPayloadParts` | เก็บข้อมูลผู้รับหรือ AuditLog ที่มีขนาดเกิน 45,000 ตัวอักษรไม่ได้ |

ก่อนจัดการข้อมูล ให้เจ้าของอนุมัติแผนและทำสำเนาตามขั้นตอนกู้คืนด้านล่าง ตรวจรายการเขียนค้างใน `AuditLog` และ `PENDING_RECIPIENT_*` แล้วเทียบ `NotificationJobs` กับ `NotificationAttempts` สำหรับงาน `accepted` และงานที่ยังยืนยันผลไม่ได้ เช่น `sending`, `retry` และ `needs_review` เทียบกับกล่องขาเข้าของผู้รับเมื่อจำเป็น ซ้อมในสำเนาที่ยังไม่ติดตั้ง Trigger ตรวจว่าประวัติยังอ่านได้และงานเดิมยังจับคู่กับผลส่งได้ หากเทียบผลส่งหรือกระทบยอดข้อมูลไม่ได้ ให้หยุดก่อนเปลี่ยนชีตหลักและพักการส่งจนกว่าเจ้าของจะตรวจสอบเสร็จ

## ดูแลข้อมูลและกู้คืน

- เก็บสำเนาชีตทั้งไฟล์ในพื้นที่ที่จำกัดสิทธิ์ผู้ดูแลก่อนเปลี่ยนโครงสร้างหรือเวอร์ชัน บันทึกเวอร์ชัน Web App คู่กับสำเนาและตรวจว่าข้อมูลอยู่ครบทั้งเจ็ดแท็บข้อมูลหลัก (และแท็บ `Report` / `Report - ปิดแล้ว` หากติดตั้งไว้)
- ซ้อมอ่านสำเนาในโครงการ Apps Script แยกโดยตั้ง `SPREADSHEET_ID` ให้ชี้สำเนา ยังไม่ติดตั้ง Trigger ตรวจ Dashboard ประวัติ และผลส่งก่อนใช้แผนกู้คืนกับข้อมูลจริง
- ก่อนสลับไปใช้สำเนา ให้พักการส่งและตรวจผลการส่งที่เกิดหลังเวลาสำรอง เทียบเอกสาร รอบ ผู้รับ และงานที่ยังไม่แน่ชัดก่อนเปิดการแจ้งเตือนอีกครั้งเพื่อป้องกันการส่งซ้ำ
