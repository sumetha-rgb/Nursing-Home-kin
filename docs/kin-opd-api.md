# คู่มือ API ตารางทีมฟื้นฟู สำหรับ KIN OPD

ใช้แสดงตารางทีมฟื้นฟูสาขาลาดพร้าว 71 และเพิ่มนัดใหม่ นัดที่เพิ่มจะลงใน Google Sheet ของทีม และขึ้นใน KIN Care

| ทำได้ | ทำไม่ได้ |
|---|---|
| ดูตาราง ครั้งละไม่เกิน 31 วัน | แก้หรือยกเลิกนัด (ให้แก้ที่ Google Sheet) |
| เพิ่มนัดลงเวลาที่ว่าง | เพิ่มในวันที่ทีมยังไม่ได้สร้างตารางในชีต |

## ก่อนเริ่ม

- ที่อยู่: `https://nursing-home-kin.vercel.app/api/opd/schedule`
- คีย์: ขอจากผู้ดูแล KIN Care ซึ่งจะส่งให้แยกจากคู่มือนี้
- ส่งคีย์ทุกครั้งใน header: `Authorization: Bearer <คีย์>`

**ข้อกำหนด**

1. เก็บคีย์ใน environment variable ฝั่งเซิร์ฟเวอร์เท่านั้น ห้ามใส่ในโค้ดหน้าเว็บ และห้าม commit หน้าเว็บต้องเรียกผ่านเซิร์ฟเวอร์ของ KIN OPD
2. หน้าตารางและ API ของ KIN OPD ที่ส่งต่อข้อมูลนี้ต้องล็อกอิน admin ก่อน เพราะมีชื่อผู้รับบริการ
3. โหลดเมื่อเปิดหน้า เปลี่ยนช่วงวันที่ กดรีเฟรช และหลังเพิ่มนัด ไม่ต้องดึงซ้ำอัตโนมัติ
4. ไม่ต้องบันทึกตารางลงฐานข้อมูลของ KIN OPD

## ดูตาราง

`GET /api/opd/schedule?from=2027-01-04&to=2027-01-10`

วันที่เป็น ค.ศ. เวลาทั้งหมดเป็นเวลาไทย

```json
{
  "branch": "ลาดพร้าว 71",
  "updatedAt": "2027-01-04 09:12",
  "sheetUrl": "https://docs.google.com/spreadsheets/d/...",
  "canAdd": true,
  "days": [
    {
      "date": "2027-01-04",
      "therapists": [{ "name": "แนน", "unit": "OPD" }],
      "appointments": [
        {
          "id": "2027-01-04:B25", "therapist": "แนน", "unit": "OPD",
          "start": "13:00", "end": "14:00",
          "patient": "คุณ ตัวอย่าง ทดสอบ", "room": null, "opd": true,
          "service": "PT", "no": "1", "total": 10, "place": null
        }
      ],
      "busy": [{ "therapist": "แนน", "start": "12:00", "end": "13:00", "allDay": false }]
    }
  ]
}
```

- `days` มีเฉพาะวันที่มีในชีต วันที่ไม่อยู่ในรายการ = ทีมยังไม่ได้สร้างตาราง ไม่ได้แปลว่าว่าง
- `busy` = ไม่ว่าง ถ้า `allDay` เป็น `true` คือหยุดทั้งวัน (`start` และ `end` เป็น `null`)
- `no` เป็นข้อความ เพราะบางนัดนับหลายครั้ง เช่น `"7+8"`
- `id` มาจากตำแหน่งในชีต เปลี่ยนได้เมื่อทีมย้ายช่อง อย่าเก็บไว้อ้างอิงระยะยาว
- `sheetUrl` ใช้ทำปุ่ม "แก้ที่ Google Sheet" (admin ต้องมีสิทธิ์ในชีตเอง)
- `canAdd` เป็น `false` = ตอนนี้ดูได้อย่างเดียว ให้ซ่อนปุ่มเพิ่มนัด

## เพิ่มนัด

`POST /api/opd/schedule` พร้อม `Content-Type: application/json`

```json
{
  "requestId": "7f0c1a52-3f0e-4c36-9d43-0a2f5f1f9b11",
  "date": "2027-01-04",
  "start": "14:00",
  "minutes": 60,
  "therapist": "แนน",
  "patient": "ตัวอย่าง ทดสอบ",
  "service": "PT",
  "no": 1,
  "total": 10,
  "note": "มาครั้งแรก"
}
```

| ช่อง | กติกา |
|---|---|
| `requestId` | สร้างใหม่ 1 ค่าต่อ 1 นัด (UUID) ถ้าต้องส่งซ้ำให้ใช้ค่าเดิม |
| `date` | YYYY-MM-DD ค.ศ. ห้ามย้อนหลัง |
| `start` | HH:MM ลงท้าย 00, 15, 30 หรือ 45 |
| `minutes` | 15–120 และหาร 15 ลงตัว |
| `therapist` | ต้องตรงกับ `therapists[].name` ของวันนั้น |
| `patient` | ชื่อภาษาไทยไม่เกิน 3 คำ ไม่ใส่เบอร์โทร ถ้าไม่มีคำนำหน้า ระบบเติม "คุณ" ให้ |
| `service` | `PT` `OT` `ST` หรือ `PMS` |
| `no`, `total` | ครั้งที่ / จำนวนครั้งของคอร์ส ส่งคู่กัน หรือไม่ส่งทั้งคู่ |
| `note` | ไม่บังคับ ไม่เกิน 100 ตัวอักษร ไม่ใส่เบอร์โทรหรืออาการ ทุกคนที่เปิดชีตเห็นข้อความนี้ |

สำเร็จได้ `201` ใช้เวลาหลายวินาที เพราะต้องอ่านและเขียน Google Sheet ให้ปิดปุ่มระหว่างรอ และตั้งเวลารอฝั่ง KIN OPD อย่างน้อย 60 วินาที

```json
{ "ok": true, "id": "2027-01-04:B29", "cell": "B29", "repeated": false, "synced": true }
```

- `repeated: true` (`200`) = นัดนี้เคยเพิ่มสำเร็จแล้ว ไม่ได้เพิ่มซ้ำ
- `synced: false` = ลงชีตแล้ว แต่ยังไม่ขึ้นใน KIN Care **ห้ามเพิ่มใหม่** ตารางจะตามมาเมื่อชีตถูกแก้ครั้งถัดไป หรือเช้าวันรุ่งขึ้น

## เมื่อเพิ่มไม่ได้

คำตอบเป็น `{ "error": "ข้อความภาษาไทย", "code": "..." }` แสดง `error` ให้ผู้ใช้ได้เลย

| `code` | HTTP | ความหมาย | ควรทำ |
|---|---|---|---|
| `invalid` | 400 | ข้อมูลไม่ถูกต้อง | แก้ตามข้อความ |
| `unauthorized` | 401 | คีย์ไม่ถูกต้อง | ตรวจคีย์ |
| `taken` | 409 | เวลานี้ไม่ว่างแล้ว | โหลดตารางใหม่ เลือกเวลาอื่น |
| `changed` | 409 | ชีตเพิ่งเปลี่ยน | โหลดตารางใหม่ แล้วลองอีกครั้ง |
| `off`, `off_hours` | 409 | นักบำบัดหยุด หรือนอกเวลางาน | เลือกเวลาหรือคนอื่น |
| `no_day`, `no_therapist`, `no_time` | 409 | ไม่พบวัน ชื่อ หรือแถวเวลาในชีต | ให้ทีมตรวจชีต |
| `request_reused` | 409 | `requestId` ใช้กับนัดอื่นแล้ว | สร้างค่าใหม่ |
| `unreadable` | 422 | เขียนแล้วระบบจะอ่านผิด จึงไม่เขียน | ปรับชื่อหรือหมายเหตุ หรือเพิ่มที่ชีต |
| `add_off`, `sheet_off` | 503 | ปิดการเพิ่มนัด หรือปิดการใช้ชีต | แจ้งผู้ดูแล KIN Care |
| `sheet_down`, `busy` | 503 | ยังไม่ได้เพิ่ม | ลองใหม่ด้วย `requestId` เดิม |
| `unknown` | 504 | **ยังไม่รู้ผล** อาจเพิ่มไปแล้ว | ส่งซ้ำด้วย `requestId` และข้อมูลเดิมทุกช่อง |

ถ้าการเชื่อมต่อหลุดโดยไม่ได้คำตอบ ให้ทำเหมือน `unknown` ระบบจำ `requestId` ไว้ 7 วัน

## ตัวอย่างโค้ด (ฝั่งเซิร์ฟเวอร์ ของ KIN OPD)

```js
const URL_ = "https://nursing-home-kin.vercel.app/api/opd/schedule";
const headers = { Authorization: `Bearer ${process.env.KIN_CARE_KEY}` };

export async function getSchedule(from, to) {
  const r = await fetch(`${URL_}?from=${from}&to=${to}`, { headers, cache: "no-store" });
  const data = await r.json();
  if (!r.ok) throw Object.assign(new Error(data.error), { code: data.code });
  return data;
}

// appt ต้องมี requestId ที่สร้างตอนเปิดฟอร์ม ไม่ใช่สร้างใหม่ทุกครั้งที่กดบันทึก
export async function addAppointment(appt) {
  const r = await fetch(URL_, {
    method: "POST", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify(appt), signal: AbortSignal.timeout(60_000),
  });
  const data = await r.json();
  if (!r.ok) throw Object.assign(new Error(data.error), { code: data.code });
  return data;
}
```
