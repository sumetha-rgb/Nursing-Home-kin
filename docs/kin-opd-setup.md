# ตั้งค่าการเชื่อม KIN OPD (สำหรับผู้ดูแล KIN Care)

ไฟล์นี้ไม่ต้องส่งให้ KIN OPD ส่งแค่ `kin-opd-api.md` และส่งคีย์แยกต่างหาก

## 1. ทดสอบกับสำเนาชีต

1. เปิดชีตลาดพร้าว 71 > ไฟล์ > ทำสำเนา (ไม่แชร์ให้ใคร มีชื่อผู้รับบริการ)
2. script.google.com > โปรเจกต์ใหม่ > วางโค้ดจาก `scripts/kin-opd-sheet-writer.gs` · ไม่ต้องแก้สคริปต์เดิมที่อ่านชีต
3. Project Settings > Time zone เป็น Bangkok > Script Properties ใส่ 2 ค่า
   - `KIN_SHEET` = รหัสไฟล์ของ**สำเนา** (ส่วนหลัง `/d/` ในลิงก์)
   - `KIN_WRITE_KEY` = รหัสสุ่มอย่างน้อย 32 ตัว
4. เรียกฟังก์ชัน `kinSetup` 1 ครั้ง แล้วอนุญาตสิทธิ์ ดูใน log ว่าเป็นชื่อสำเนา
5. Deploy > New deployment > Web app > Execute as: Me > Who has access: Anyone > เก็บลิงก์ `/exec`
6. ใส่ใน `.env` ของเครื่อง: `REHAB_WRITE_URL` (ลิงก์ `/exec`), `REHAB_WRITE_KEY`, `KIN_OPD_KEY_HASH`

ระหว่างใช้สำเนา นัดที่เพิ่มจะลงเฉพาะสำเนา ไม่เข้าฐานข้อมูลตาราง (คำตอบเป็น `synced: false`) มีเพียงประวัติที่ขึ้นต้น `[ทดสอบกับสำเนาชีต]`

สร้างคีย์ของ KIN OPD (บรรทัดแรก = คีย์ที่ส่งให้ KIN OPD · บรรทัดที่สอง = `KIN_OPD_KEY_HASH`):

```
node -e "const c=require('crypto'),k=c.randomBytes(32).toString('base64url');console.log(k);console.log(c.createHash('sha256').update(k).digest('hex'))"
```

## 2. ใช้กับชีตจริง

เปลี่ยน `KIN_SHEET` เป็นรหัสชีตจริง แล้วใส่ค่าทั้ง 3 ตัวใน Vercel · ใช้คีย์คนละชุดกับตอนทดสอบ

## ปิดการใช้งาน

- หยุดเพิ่มนัด: ลบ `REHAB_WRITE_URL` ใน Vercel แล้ว redeploy (ยังดูตารางได้)
- ตัดสิทธิ์ KIN OPD ทั้งหมด: ลบหรือเปลี่ยน `KIN_OPD_KEY_HASH` แล้ว redeploy
- หยุดเขียนชีตทันที: Apps Script > Deploy > Manage deployments > Archive
