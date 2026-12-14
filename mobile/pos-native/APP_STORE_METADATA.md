# StoreOS POS 1.0.0 — App Store Connect metadata

ข้อความที่จะกรอกใน App Store Connect สำหรับรุ่น 1.0.0 (แผน: `Plan/StoreOS iOS App Store Review Release v1.html`)
ห้ามเขียนรหัสผ่านบัญชีรีวิวลงไฟล์นี้ — กรอกใน App Store Connect เท่านั้น

## App Information
- Name: StoreOS POS
- Subtitle (TH, ≤30): ขายหน้าร้าน รับเงิน ออกใบเสร็จ
- Primary category: Business · Secondary: Productivity
- Age rating: 4+ (ไม่มีเนื้อหาที่ต้องจำกัด)
- Privacy Policy URL: https://www.store-os.online/privacy-policy
- Support URL: https://www.store-os.online
- Marketing URL: https://www.store-os.online

## Version 1.0.0 (ภาษาไทย)
**Promotional text**
แอปขายหน้าร้านสำหรับร้านที่ใช้ StoreOS — ขายเร็ว รับเงินสดหรือ QR และดูบิลได้จาก iPhone และ iPad

**Description**
StoreOS POS คือแอปขายหน้าร้านสำหรับร้านกาแฟ ร้านอาหาร และร้านค้าที่ใช้ระบบ StoreOS

• ขายสินค้าเร็ว: ค้นหาเมนู เลือกขนาดและตัวเลือก ใส่หมายเหตุ
• รับชำระเงินสด พร้อมคำนวณเงินทอน หรือรับผ่าน QR พร้อมเพย์ (สำหรับร้านที่เปิดใช้)
• ใบเสร็จบนหน้าจอ และพิมพ์ผ่านเครื่องพิมพ์ใบเสร็จ WiFi (ESC/POS)
• เปิด–ปิดกะเงินสด ตรวจส่วนต่างเงินในลิ้นชัก
• พักบิลและเรียกบิลกลับมาทำต่อ
• ประวัติบิลวันนี้และรายละเอียดการชำระ
• ค้นหาลูกค้าด้วยเบอร์โทร ใช้คูปองและส่วนลดท้ายบิล สะสมแต้ม

ต้องมีบัญชี StoreOS ของร้าน เจ้าของร้านสมัครและเพิ่มพนักงานได้ที่ store-os.online

**Keywords** (≤100)
POS,ขายหน้าร้าน,แคชเชียร์,ใบเสร็จ,ร้านกาแฟ,ร้านอาหาร,พร้อมเพย์,คูปอง,สะสมแต้ม,StoreOS

**What's New**: รุ่นแรก

## App Review Information
- Sign-in required: Yes
- User name: appreview@store-os.online
- Password: (ผู้ใช้ตั้งเองผ่านลิงก์ตั้งรหัส แล้วกรอกใน App Store Connect)
- Contact: ชื่อ/เบอร์/อีเมลของผู้ดูแล (ผู้ใช้กรอกเอง)

**Notes (English)**
StoreOS POS is a business (B2B) point-of-sale app for merchants who already use the StoreOS web back office (https://www.store-os.online). Store owners create their business account and add staff on the website; the app does not offer account sign-up or any digital purchases.

Demo account: the credentials above sign in to an isolated demo store "StoreOS Review Café" with sample products. Nothing is charged.

Suggested test flow:
1. Sign in → choose "StoreOS Review Café" → "เปิดหน้าขาย" (Open sales).
2. Tap products to add them (ลาเต้ has hot/iced options, ชาไทยเย็น has a sweetness choice).
3. Optional: "ลูกค้า / ส่วนลด / คูปอง" → coupon code REVIEW10 gives 10% off.
4. "รับชำระเงิน" (Take payment) → Cash → enter amount → confirm. The receipt is shown on screen.
5. "เพิ่มเติม" (More) → cash shift, parked bills, printers, settings (privacy policy, terms, account deletion link).

Payments: the app records in-store payments for physical goods and services sold by the merchant (cash, or a PromptPay QR from the merchant's own payment provider when the store enables it). It is not used to buy digital content. QR payment is disabled for the demo store.
Printing is optional: receipts are always visible on screen; a LAN (Wi-Fi) ESC/POS receipt printer can be configured under More → Printers if available. The Local Network permission is requested only when the user prints to a LAN printer.
Bluetooth: used only to connect to a Bluetooth LE receipt printer the user picks under More → Printers → "ค้นหาเครื่องพิมพ์ Bluetooth". The app initializes Bluetooth and shows the permission prompt only after the user taps that button. No other Bluetooth device data is collected or sent off the device.
Account deletion: Settings → "ขอลบบัญชีและข้อมูล" opens https://www.store-os.online/account-deletion.
The app UI is in Thai.

## App Privacy (Data types)
| Data | Linked to user | Tracking | Purpose |
|---|---|---|---|
| Contact Info: Email Address (บัญชีพนักงาน) | Yes | No | App Functionality |
| Contact Info: Name, Phone Number (ลูกค้าของร้านที่พนักงานบันทึก) | Yes | No | App Functionality |
| Purchases: Purchase History (บิลขาย) | Yes | No | App Functionality |
| User ID | Yes | No | App Functionality |
ไม่ใช้ข้อมูลเพื่อโฆษณาหรือ tracking · ไม่มี third-party analytics SDK ในแอป

## Screenshots ที่ต้องมี
- iPhone 6.9" (1320×2868 หรือ 1290×2796) อย่างน้อย 3 รูป: หน้าขาย, ชำระเงิน, ใบเสร็จ/ประวัติบิล
- iPad 13" (2064×2752 หรือ 2048×2732) อย่างน้อย 3 รูป
- ถ่ายจาก build 1.0.0 ด้วยบัญชีรีวิวเท่านั้น

---

## Version 1.1.0 (ภาษาไทย) — ฟีเจอร์เทียบเว็บ v2 (แผน `Plan/StoreOS Native Web Parity v2.html`)
> ส่วนนี้เพิ่มใหม่สำหรับรุ่น 1.1.0 · ข้อมูล 1.0.0 ด้านบนคงไว้ตามเดิม

**What's New**
• QR พร้อมเพย์ของร้าน: ลูกค้าสแกนจ่าย แคชเชียร์ตรวจเงินเข้าแล้วกดยืนยัน
• โต๊ะ: เปิดโต๊ะพร้อม QR สั่งอาหาร สั่งเข้าโต๊ะ ดูบิลโต๊ะ และเก็บเงินทั้งโต๊ะ (เงินสด/พร้อมเพย์)
• คิวครัวตามสถานี และพิมพ์ตั๋วครัวเข้าเครื่องพิมพ์ WiFi ของแต่ละสถานี
• ออเดอร์ออนไลน์จากหน้าเว็บร้าน: รับออเดอร์ เลือกคนส่ง เก็บเงินปลายทาง รับเงินคืนจากคนส่ง
• รหัสสมาชิก: ระดับสมาชิก คูปองตามระดับ และใช้แพ็กซื้อล่วงหน้า

**Notes (English) เพิ่มจาก 1.0.0**
New in 1.1.0 (all features are part of the merchant's StoreOS back office and appear only when the store enables them; nothing is unlocked remotely in the binary): table service with table QR ordering, a kitchen queue, kitchen ticket printing to the store's own Wi-Fi printers, online-order handling for orders placed on the merchant's website, member codes with membership tiers and prepaid passes (bought on the merchant's website, not in the app). PromptPay QR shows the merchant's own PromptPay account; the cashier confirms receipt manually. (Before submitting: state here which of these features are enabled in the review demo store.)
