# ติดตั้ง DocDue

ใช้บัญชี Google เดียวกันเป็นเจ้าของชีต สร้างโครงการ Apps Script เผยแพร่ Web App และติดตั้ง Trigger บัญชีนี้จะเป็นผู้ส่งอีเมล

## 1. สร้างฐานข้อมูล

1. สร้าง Google Sheets ใหม่ ตั้ง **File → Settings → Time zone** เป็น **Asia/Bangkok** หรือชื่อเวลาท้องถิ่น **(GMT+07:00) Bangkok** ตั้ง **Share → General access** เป็น **Restricted** และแชร์สิทธิ์ Editor ให้เฉพาะผู้ดูแลเอกสารที่ต้องใช้แอป
2. สร้างโครงการใหม่ใน [Google Apps Script](https://script.google.com/) จำกัดสิทธิ์แก้โครงการไว้ที่ผู้ดูแล จาก **Project Settings** เปิดการแสดงไฟล์ manifest `appsscript.json`
3. คัดลอกเนื้อหาไฟล์ลงใน Apps Script ตั้งชื่อไฟล์ตามตาราง

   | ไฟล์ใน Apps Script | ไฟล์จากชุดติดตั้ง |
   | --- | --- |
   | `Code.gs` | [Code.gs](../apps-script/Code.gs) |
   | `Index.html` | [Index.html](../apps-script/Index.html) |
   | `PrivacyPolicy.html` | [PrivacyPolicy.html](../apps-script/PrivacyPolicy.html) |
   | `appsscript.json` | [appsscript.json](../apps-script/appsscript.json) |
   | `Setup.gs` | [Setup.gs](../tools/Setup.gs) |

4. ใน **Project Settings → Script Properties** ตั้ง `SPREADSHEET_ID` เป็นส่วนระหว่าง `/d/` กับ `/edit` ของ URL ชีตที่สร้าง เก็บค่านี้ในโครงการ Apps Script และเก็บข้อมูลบัญชีจริงและค่าตั้งต้นไว้ในระบบของผู้ดูแล
5. เลือกฟังก์ชัน `setupDocDueDatabase` ใน Apps Script Editor แล้วกด **Run** และอนุญาตสิทธิ์ด้วยบัญชีเจ้าของชีต คำสั่งจะสร้างหกแท็บและเพิ่มสามสาขาเริ่มต้น ใช้ขั้นตอนนี้กับชีตใหม่ โปรดสำรองข้อมูลและตรวจความเข้ากันได้ก่อนติดตั้งในชีตที่มีข้อมูล
6. เมื่อต้องการเปิดอีเมลอัตโนมัติ ให้รัน `setupDocDueTrigger` ด้วยบัญชีเจ้าของและให้สิทธิ์ส่งอีเมล ในหน้า **Triggers** ตรวจว่ามี `runNotificationTrigger_` รายวันช่วง 08:00–09:00 น. เวลาไทย และ `runEmailTestTrigger_` ทุก 5 นาที อย่างละหนึ่งตัว จากนั้นนำไฟล์ `Setup.gs` ออกจากโครงการ Apps Script ก่อนเผยแพร่

ทบทวน `PrivacyPolicy.html` ก่อนเผยแพร่ โดยระบุชื่อผู้ให้บริการ ช่องทางติดต่อ และแนวทางจัดเก็บข้อมูลของหน่วยงาน

## 2. เผยแพร่ Web App

1. ไปที่ **Deploy → New deployment → Web app** ตั้ง **Execute as** เป็น **User accessing the web app** และ **Who has access** เป็น **Anyone with Google account** เมื่อต้องการให้ Editor เข้าใช้ หรือเลือก **Only myself** สำหรับบัญชีเจ้าของเท่านั้น แอปตรวจสิทธิ์ของชีตในแต่ละคำขอ
2. เปิด URL ที่ลงท้ายด้วย `/exec` ด้วยบัญชีเจ้าของและ Editor ตรวจว่าทั้งสองเปิด Dashboard ได้ ลองด้วยบัญชี Google ที่ไม่มีสิทธิ์ในชีตและตรวจว่าดูข้อมูลไม่ได้ ถ้าลงชื่อหลายบัญชี ให้ใช้หน้าต่างไม่ระบุตัวตนและลงชื่อเพียงบัญชีที่กำลังตรวจ
3. เมื่อต้องการอัปเดตโดยใช้ URL เดิม ให้ไปที่ **Deploy → Manage deployments → Edit → New version** แล้วตรวจการตั้งค่า **Execute as** และ **Who has access** อีกครั้ง

## 3. ตรวจการแจ้งเตือน

1. เปิด **ผู้รับอีเมล** เพิ่มผู้รับที่เปิดใช้งานและใช้กล่องจดหมายที่ยืนยันได้ เจ้าของกด **ส่งทดสอบ** เพื่อส่งโดยตรง ส่วน Editor กดส่งทดสอบเพื่อเข้าคิวและกด **ตรวจสถานะ** หลัง Trigger ทำงาน
2. ในการตรวจรอบจริง ให้ใช้โครงการและชีตทดสอบพร้อมเอกสารตัวอย่าง เปิดการเตือน เลือกรอบกับผู้รับ และตรวจ **Executions**, `NotificationJobs` และ `NotificationAttempts` หลังรอบเช้า สถานะ `accepted` หมายถึง MailApp รับคำขอส่ง ให้ตรวจกล่องจดหมายเพื่อยืนยันว่าได้รับ
3. ถ้าการส่งมีผลไม่แน่ชัด ให้ตรวจกล่องจดหมายและประวัติก่อนส่งอีกครั้ง การส่งทดสอบบันทึกใน `AuditLog` ส่วนการเตือนเอกสารบันทึกใน `NotificationJobs` และ `NotificationAttempts`

เอกสารอ้างอิงจาก Google [Web Apps](https://developers.google.com/apps-script/guides/web) และ [Installable Triggers](https://developers.google.com/apps-script/guides/triggers/installable)
