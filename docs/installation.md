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

3. ใน **Project Settings → Script properties** เพิ่ม `SPREADSHEET_ID` เป็นส่วนระหว่าง `/d/` และ `/edit` ของ URL ชีตที่สร้างในข้อ 1 ใช้ [ไฟล์ตัวอย่าง](../apps-script/script-properties.example.json) ดูชื่อค่า หากต้องการเริ่มโดยยังไม่เปิด LINE ให้เว้น `LINE_CHANNEL_ACCESS_TOKEN` ไว้ก่อน
4. จาก Editor เลือก `setupDocDueDatabase` แล้วกด **Run** ด้วยบัญชีเจ้าของชีต อนุญาตสิทธิ์ Google เมื่อระบบถาม ผลสำเร็จจะสร้างหกแท็บพร้อมหัวคอลัมน์และสาขา นวนคร สุวรรณภูมิ และชลบุรี ในแท็บ `Branches` คำสั่งนี้ใช้สำหรับชีตใหม่หรือแท็บที่มีแค่หัวตารางและสาขาตั้งต้นเท่านั้น สำรองไฟล์ก่อนติดตั้งหากชีตมีข้อมูลเดิม

## 2. เผยแพร่ Web App

1. ใน Editor เลือก **Deploy → New deployment → Web app** ตั้ง **Execute as** เป็น **User accessing the web app** และ **Who has access** เป็น **Anyone with Google account** สำหรับใช้งานหลายบัญชี หากใช้เฉพาะเจ้าของให้เลือก **Only myself** แอปตรวจสิทธิ์ของชีตอีกครั้งทุกคำขอ
2. เปิด URL `/exec` ที่แสดงหลังเผยแพร่ด้วยบัญชีเจ้าของและ Editor ให้ทั้งสองบัญชียอมรับสิทธิ์ Google ตามที่แอปใช้ ตรวจว่า Dashboard โหลดและเห็นข้อมูลของชีต ทดลองบันทึกรายการสมมติที่ปิดแจ้งเตือนในชีตทดสอบ แล้วโหลดหน้าใหม่เพื่อดูว่าข้อมูลคงอยู่ ใช้อีกบัญชีที่ไม่มีสิทธิ์แชร์ชีตเพื่อตรวจว่าระบบปฏิเสธการเข้าถึง
3. เมื่อต้องการอัปเดตแอปโดยเก็บ URL เดิม ให้เปิด **Deploy → Manage deployments** แก้ deployment เดิม แล้วเลือก **New version** คงการตั้งค่าสิทธิ์เดิมและตรวจ URL หลังอัปเดต [คู่มือ Web Apps ของ Google](https://developers.google.com/apps-script/guides/web)

## 3. เปิด LINE และตั้ง Trigger

1. เปิด Messaging API ของ LINE Official Account แล้วออก channel access token สำหรับช่องทางนั้น ใส่ Token ตรงใน **Apps Script → Project Settings → Script properties** ใต้ชื่อ `LINE_CHANNEL_ACCESS_TOKEN` เก็บ Token ไว้ฝั่ง Apps Script และเก็บ LINE user ID ในหน้าตั้งผู้รับของแอป [วิธีออก Token ของ LINE](https://developers.line.biz/en/docs/basics/channel-access-token/)
2. ให้ผู้รับเพิ่ม OA เป็นเพื่อน แล้วรับ **LINE user ID** จาก provider เดียวกับช่องทาง Messaging API ผ่านวิธีที่ LINE รองรับ เปิดเมนู **ผู้รับ LINE** ใน DocDue เพิ่มรายชื่อแอดมิน ยืนยันปลายทางก่อนทดสอบ และตรวจข้อความจากแชตจริง [วิธีรับ user ID ของ LINE](https://developers.line.biz/en/docs/messaging-api/getting-user-ids/)
3. เมื่อพร้อมส่งอัตโนมัติ ให้บัญชีเจ้าของชีตรัน `setupDocDueTrigger` จาก Apps Script Editor ตรวจที่หน้า **Triggers** ว่ามี `runNotificationTrigger_` รายวันเพียงรายการเดียวในช่วง **08:00–09:00 น. เวลาไทย** จากนั้นนำไฟล์ `Setup.gs` ออกจาก Editor และเผยแพร่ Web App เวอร์ชันใหม่บน deployment เดิม [คู่มือ Installable Triggers ของ Google](https://developers.google.com/apps-script/guides/triggers/installable)
4. ในฟอร์มเอกสาร เลือกเปิดเตือน รอบเตือน และผู้รับ ระบบจะตรวจแต่ละวันตามเวลาไทย หลังรอบแรกตรวจ **Executions** และชีต `NotificationJobs` กับ `NotificationAttempts` ถ้ามีผล `accepted` หมายถึง LINE API รับคำขอแล้ว การยืนยันว่าถึงปลายทางให้ดูแชตผู้รับ

## สร้าง HTML ใหม่หลังแก้ frontend

1. รัน `npm run prototype` แล้วเปิด `http://127.0.0.1:5173/tools/build.html` ในเบราว์เซอร์ที่เข้าถึง CDN ได้
2. กด **สร้าง Index.html** หนึ่งครั้ง ระบบใช้ Babel เวอร์ชันที่ระบุในหน้า build และเขียน `apps-script/Index.html` กับ `apps-script/build-result.json` จากนั้นรัน `npm test` และ `npm run build` อีกครั้ง
3. ใช้ `apps-script/Index.html` ที่สร้างใหม่ในการอัปเดต Apps Script ตามขั้นตอนข้อ 2

## ดูแลข้อมูลและกู้คืน

- เก็บสำเนาชีตทั้งไฟล์ในพื้นที่ที่จำกัดสิทธิ์ผู้ดูแลก่อนเปลี่ยนโครงสร้างหรือเวอร์ชัน บันทึกเวอร์ชัน Web App คู่กับสำเนาและตรวจว่าข้อมูลอยู่ครบทั้งหกแท็บ
- ซ้อมอ่านสำเนาในโครงการ Apps Script แยกโดยตั้ง `SPREADSHEET_ID` ให้ชี้สำเนา เว้น Token และ Trigger ไว้ ตรวจ Dashboard ประวัติ และผลส่งก่อนใช้แผนกู้คืนกับข้อมูลจริง
- ก่อนสลับไปใช้สำเนา ให้พักการส่งและตรวจผลการส่งที่เกิดหลังเวลาสำรอง เทียบเอกสาร รอบ ผู้รับ และงานที่ยังไม่แน่ชัดก่อนเปิดการแจ้งเตือนอีกครั้งเพื่อป้องกันการส่งซ้ำ
