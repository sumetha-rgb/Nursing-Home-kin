-- =============================================================================
-- KIN Care Management — โครงสร้างฐานข้อมูล (PostgreSQL 14+)
-- ใช้ SQL มาตรฐานของ PostgreSQL ไม่มีฟีเจอร์เฉพาะของ Neon ย้ายไปฐานข้อมูล PostgreSQL อื่นได้ทันที
--   รันซ้ำได้ (IF NOT EXISTS)  ·  สร้างด้วย: npm run db:setup
--
-- ทุกตารางมีคอลัมน์ร่วม:
--   id          รหัสรายการ (text; หน้าเว็บสร้างเป็น UUID หรือเลขรหัสเดิมของรายการ)
--   sort_order  ลำดับการแสดงผล (ค่ามากอยู่บน)
--   created_at / updated_at
-- ชื่อคน/สาขาเก็บเป็นข้อความ (snapshot) ตามที่หน้าเว็บใช้ในตอนนี้
-- ถ้าต้องการผูก foreign key ภายหลัง ให้เพิ่มคอลัมน์ resident_id / branch_id แล้วเติมค่าจากชื่อ
-- =============================================================================

-- ชุดข้อมูลที่เคยใส่ข้อมูลตั้งต้นแล้ว (ป้องกันการใส่ข้อมูลตัวอย่างซ้ำหลังผู้ใช้ลบจนว่าง)
CREATE TABLE IF NOT EXISTS app_seed (
  collection  text PRIMARY KEY,
  seeded_at   timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- องค์กร
CREATE TABLE IF NOT EXISTS branches (
  id             text PRIMARY KEY,
  branch_code    text,
  name           text NOT NULL,
  legal_entity   text,
  phone          text,
  address        text,
  bed_count      integer,
  ownership_type text,          -- HQ / F (Franchise) / B (NJY GROUP)
  branch_type    text,          -- Nursing Home / Central Services / POS / HQ
  selling_point  text,
  email          text,
  status         text,          -- เปิด / ปิด / ภายใน
  lat_long       text,
  image_url      text,
  license_no     text,
  bank_name      text,
  main_account   text,
  sub_account    text,
  sort_order     double precision NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE branches IS 'สาขา';

CREATE TABLE IF NOT EXISTS staff_users (
  id            text PRIMARY KEY,
  full_name     text NOT NULL,
  contract_type text,           -- B / MF / F
  access_level  text,           -- Nurse / Cashier / Head Nurse / Branch Admin / Global Admin
  branch_name   text,
  status        text,           -- ทำงาน / ลาออก / พักงาน
  sort_order    double precision NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE staff_users IS 'ผู้ใช้งานระบบและพนักงาน';

-- ---------------------------------------------------------------- ผู้รับบริการและสัญญา
CREATE TABLE IF NOT EXISTS residents (
  id               text PRIMARY KEY,
  full_name        text NOT NULL,
  age              integer,
  room             text,
  branch_name      text,
  chronic_diseases text,
  status           text,        -- เข้าอยู่ / แอดมิท รพ. / ย้ายออก
  sort_order       double precision NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE residents IS 'ผู้รับบริการ (ผู้สูงอายุ)';

CREATE TABLE IF NOT EXISTS contracts (
  id            text PRIMARY KEY,
  contract_no   text,
  branch_name   text,
  resident_name text,
  employer_name text,
  monthly_fee   numeric(12,2),
  status        text,           -- ใช้งานอยู่ / สิ้นสุดสัญญา / รอชำระเงินมัดจำ
  sort_order    double precision NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE contracts IS 'สัญญาบริการ';

CREATE TABLE IF NOT EXISTS care_assessments (
  id               text PRIMARY KEY,
  plan_name        text NOT NULL,
  resident_name    text,
  chronic_diseases text,
  relative_phone   text,
  estimated_price  numeric(12,2),
  note             text,
  sort_order       double precision NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE care_assessments IS 'ใบประเมินภาวะและแผนการดูแล (ใบเสนอราคา)';

-- ---------------------------------------------------------------- งานดูแล
CREATE TABLE IF NOT EXISTS master_tasks (
  id          text PRIMARY KEY,
  task_code   text,
  task_name   text NOT NULL,
  instruction text,
  category    text,
  shift       text,             -- กะเช้า / กะดึก / ทั้งสองกะ
  branch_name text,
  profession  text,
  sort_order  double precision NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE master_tasks IS 'คลังงานมาตรฐาน';

CREATE TABLE IF NOT EXISTS facility_tasks (
  id            text PRIMARY KEY,
  task_name     text NOT NULL,
  category      text,
  schedule      text,           -- เวลา / ความถี่
  dispatch_mode text,           -- จ่ายเอง (Manual) / สร้างอัตโนมัติ (Routine)
  sort_order    double precision NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE facility_tasks IS 'งานทั่วไปประจำสาขา';

CREATE TABLE IF NOT EXISTS daily_tasks (
  id             text PRIMARY KEY,
  work_date      date NOT NULL,
  resident_name  text,
  task_name      text NOT NULL,
  assignee       text,
  scheduled_time time,
  shift          text,          -- กะเช้า / กะดึก (ตัดกะ 07:00)
  status         text,          -- รอทำ / เสร็จแล้ว / ตรวจแล้ว
  instruction    text,
  vital_signs    text,
  submitted_time time,
  sort_order     double precision NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS daily_tasks_date ON daily_tasks (work_date);
COMMENT ON TABLE daily_tasks IS 'งานประจำวันที่ต้องตรวจ แยกตามวันที่';

CREATE TABLE IF NOT EXISTS task_logs (
  id            text PRIMARY KEY,
  work_date     date,
  branch_name   text,
  resident_name text,
  category      text,
  task_name     text,
  performed_by  text,
  status        text,
  submitted_at  time,
  sort_order    double precision NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE task_logs IS 'ทะเบียนงานรายวัน (ข้อมูลงาน Table)';

CREATE TABLE IF NOT EXISTS caregiver_tasks (
  id             text PRIMARY KEY,
  resident_name  text,
  title          text NOT NULL,
  scheduled_time time,
  instruction    text,
  done_time      time,
  note           text,
  sort_order     double precision NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE caregiver_tasks IS 'งานของพนักงานในแอป CG2';

CREATE TABLE IF NOT EXISTS shift_handovers (
  id            text PRIMARY KEY,
  topic_type    text,           -- เฝ้าระวังอาการ / คำสั่งแพทย์ / ญาติฝากแจ้ง / งานค้าง
  resident_name text,
  detail        text,
  written_by    text,
  written_at    text,
  sort_order    double precision NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE shift_handovers IS 'สมุดส่งเวร';

-- ---------------------------------------------------------------- สุขภาพ นัดหมาย ร้องเรียน เอกสาร
CREATE TABLE IF NOT EXISTS health_logs (
  id            text PRIMARY KEY,
  recorded_at   timestamp,
  resident_name text,
  vital_signs   text,
  o2_sat        text,
  dtx           text,
  weight_height text,
  other_info    text,
  note          text,
  recorded_by   text,
  sort_order    double precision NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE health_logs IS 'บันทึกสัญญาณชีพและสุขภาพ';

CREATE TABLE IF NOT EXISTS appointments (
  id            text PRIMARY KEY,
  appt_date     date,
  appt_time     time,
  resident_name text,
  purpose       text,
  caregiver     text,
  sort_order    double precision NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE appointments IS 'นัดหมาย / พาทำธุระ';

CREATE TABLE IF NOT EXISTS complaints (
  id            text PRIMARY KEY,
  reported_at   timestamp,
  branch_name   text,
  issue         text,
  contact_phone text,
  status        text,           -- รอดำเนินการ / กำลังดำเนินการ / แก้ไขแล้ว
  sort_order    double precision NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE complaints IS 'เรื่องร้องเรียน';

CREATE TABLE IF NOT EXISTS official_documents (
  id         text PRIMARY KEY,
  title      text NOT NULL,
  doc_type   text,
  doc_date   date,
  status     text,
  sort_order double precision NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE official_documents IS 'เอกสารและระเบียบราชการ';

-- ---------------------------------------------------------------- ยา
CREATE TABLE IF NOT EXISTS drug_catalog (
  id         text PRIMARY KEY,
  drug_name  text NOT NULL,
  properties text,
  sort_order double precision NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE drug_catalog IS 'ฐานข้อมูลยา (Master Drugs)';

CREATE TABLE IF NOT EXISTS resident_medications (
  id             text PRIMARY KEY,
  resident_name  text NOT NULL,
  drug_name      text NOT NULL,
  indication     text,
  directions     text,          -- วิธีทานตามฉลาก
  storage        text,
  dosage_form    text,
  is_bulk        boolean NOT NULL DEFAULT false,   -- ยาขวด/ยาทา ไม่แพ็คซอง
  dose           numeric(8,2),
  timing         text,
  meals          text[] NOT NULL DEFAULT '{}',     -- เช้า / กลางวัน / เย็น / ก่อนนอน
  schedule_days  text[] NOT NULL DEFAULT '{}',     -- ว่าง = ทุกวัน
  warnings       text[] NOT NULL DEFAULT '{}',
  stock          numeric(10,2),
  unit           text,
  needs_fridge   boolean NOT NULL DEFAULT false,
  on_hold        boolean NOT NULL DEFAULT false,
  status         text,          -- ปกติ / ยาหมด / ยาหมดอายุ / ยางดใช้
  sort_order     double precision NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE resident_medications IS 'คลังยาของผู้รับบริการแต่ละคน';

CREATE TABLE IF NOT EXISTS medication_packs (
  id            text PRIMARY KEY,
  pack_date     date NOT NULL,
  resident_name text NOT NULL,
  meal          text NOT NULL,
  items         text[] NOT NULL DEFAULT '{}',
  qa_status     text NOT NULL DEFAULT 'รอตรวจ',   -- รอตรวจ / ตรวจผ่าน / แจ้งจัดยาผิด
  error_reason  text,                              -- สาเหตุตามหลัก 5R
  given         boolean NOT NULL DEFAULT false,
  packed_by     text,
  sort_order    double precision NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS medication_packs_date ON medication_packs (pack_date, resident_name);
COMMENT ON TABLE medication_packs IS 'ซองยาที่จัดแล้ว (ตะกร้ายา / QA)';

CREATE TABLE IF NOT EXISTS medication_rounds (
  id            text PRIMARY KEY,
  resident_name text NOT NULL,
  meal          text,
  medications   text[] NOT NULL DEFAULT '{}',
  shortage      text,
  done          boolean NOT NULL DEFAULT false,
  sort_order    double precision NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE medication_rounds IS 'คิวจ่ายยาของพนักงาน (แอป CG2)';

-- ---------------------------------------------------------------- บัญชีผู้ใช้และการเข้าสู่ระบบ
-- staff_users เป็นทั้งรายชื่อทีมและบัญชีล็อกอิน (access_level = Nurse / Branch Admin / Global Admin)
-- status: ทำงาน = เข้าสู่ระบบได้ · รออนุมัติ = สมัครเองรอผู้ดูแลอนุมัติ · พักงาน / ลาออก = เข้าไม่ได้
ALTER TABLE staff_users ADD COLUMN IF NOT EXISTS email         text;
ALTER TABLE staff_users ADD COLUMN IF NOT EXISTS password_hash text;   -- scrypt$salt$hash (ไม่เก็บรหัสผ่านจริง)
ALTER TABLE staff_users ADD COLUMN IF NOT EXISTS last_login_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS staff_users_email ON staff_users (lower(email));

CREATE TABLE IF NOT EXISTS sessions (
  id         text PRIMARY KEY,                 -- sha256 ของ token ใน cookie
  user_id    text NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);
COMMENT ON TABLE sessions IS 'การเข้าสู่ระบบที่ยังใช้งานอยู่';

-- ---------------------------------------------------------------- สาขาเจ้าของข้อมูล
-- server ใส่ให้อัตโนมัติ (หน้าเว็บไม่ต้องส่ง): สาขาของผู้บันทึก หรือสาขาของผู้รับบริการเมื่อผู้บริหารเป็นคนบันทึก
-- 'ทุกสาขา' = ข้อมูลส่วนกลาง ทุกสาขาเห็น แต่แก้ได้เฉพาะ Global Admin
-- บรรทัด UPDATE เติมสาขาให้ข้อมูลเดิมที่ยังว่าง (รันซ้ำได้)
ALTER TABLE care_assessments ADD COLUMN IF NOT EXISTS branch_name text;
ALTER TABLE daily_tasks ADD COLUMN IF NOT EXISTS branch_name text;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS branch_name text;
ALTER TABLE health_logs ADD COLUMN IF NOT EXISTS branch_name text;
ALTER TABLE caregiver_tasks ADD COLUMN IF NOT EXISTS branch_name text;
ALTER TABLE shift_handovers ADD COLUMN IF NOT EXISTS branch_name text;
ALTER TABLE resident_medications ADD COLUMN IF NOT EXISTS meal_plan jsonb;
ALTER TABLE resident_medications ADD COLUMN IF NOT EXISTS branch_name text;
ALTER TABLE medication_packs ADD COLUMN IF NOT EXISTS branch_name text;
ALTER TABLE medication_rounds ADD COLUMN IF NOT EXISTS branch_name text;
ALTER TABLE facility_tasks ADD COLUMN IF NOT EXISTS branch_name text;
ALTER TABLE official_documents ADD COLUMN IF NOT EXISTS branch_name text;
UPDATE care_assessments SET branch_name = COALESCE((SELECT r.branch_name FROM residents r WHERE r.full_name = care_assessments.resident_name LIMIT 1), 'ทุกสาขา') WHERE branch_name IS NULL;
UPDATE daily_tasks SET branch_name = COALESCE((SELECT r.branch_name FROM residents r WHERE r.full_name = daily_tasks.resident_name LIMIT 1), 'ทุกสาขา') WHERE branch_name IS NULL;
UPDATE appointments SET branch_name = COALESCE((SELECT r.branch_name FROM residents r WHERE r.full_name = appointments.resident_name LIMIT 1), 'ทุกสาขา') WHERE branch_name IS NULL;
UPDATE health_logs SET branch_name = COALESCE((SELECT r.branch_name FROM residents r WHERE r.full_name = health_logs.resident_name LIMIT 1), 'ทุกสาขา') WHERE branch_name IS NULL;
UPDATE caregiver_tasks SET branch_name = COALESCE((SELECT r.branch_name FROM residents r WHERE r.full_name = caregiver_tasks.resident_name LIMIT 1), 'ทุกสาขา') WHERE branch_name IS NULL;
UPDATE shift_handovers SET branch_name = COALESCE((SELECT r.branch_name FROM residents r WHERE r.full_name = shift_handovers.resident_name LIMIT 1), 'ทุกสาขา') WHERE branch_name IS NULL;
UPDATE resident_medications SET branch_name = COALESCE((SELECT r.branch_name FROM residents r WHERE r.full_name = resident_medications.resident_name LIMIT 1), 'ทุกสาขา') WHERE branch_name IS NULL;
UPDATE medication_packs SET branch_name = COALESCE((SELECT r.branch_name FROM residents r WHERE r.full_name = medication_packs.resident_name LIMIT 1), 'ทุกสาขา') WHERE branch_name IS NULL;
UPDATE medication_rounds SET branch_name = COALESCE((SELECT r.branch_name FROM residents r WHERE r.full_name = medication_rounds.resident_name LIMIT 1), 'ทุกสาขา') WHERE branch_name IS NULL;
UPDATE facility_tasks SET branch_name = 'ทุกสาขา' WHERE branch_name IS NULL;
UPDATE official_documents SET branch_name = 'ทุกสาขา' WHERE branch_name IS NULL;
CREATE INDEX IF NOT EXISTS care_assessments_branch ON care_assessments (branch_name);
CREATE INDEX IF NOT EXISTS daily_tasks_branch ON daily_tasks (branch_name);
CREATE INDEX IF NOT EXISTS appointments_branch ON appointments (branch_name);
CREATE INDEX IF NOT EXISTS health_logs_branch ON health_logs (branch_name);
CREATE INDEX IF NOT EXISTS caregiver_tasks_branch ON caregiver_tasks (branch_name);
CREATE INDEX IF NOT EXISTS shift_handovers_branch ON shift_handovers (branch_name);
CREATE INDEX IF NOT EXISTS resident_medications_branch ON resident_medications (branch_name);
CREATE INDEX IF NOT EXISTS medication_packs_branch ON medication_packs (branch_name);
CREATE INDEX IF NOT EXISTS medication_rounds_branch ON medication_rounds (branch_name);
CREATE INDEX IF NOT EXISTS facility_tasks_branch ON facility_tasks (branch_name);
CREATE INDEX IF NOT EXISTS official_documents_branch ON official_documents (branch_name);

-- ---------------------------------------------------------------- ประวัติการแก้ไข (Audit log)
-- บันทึกทุกการเพิ่ม/แก้/ลบข้อมูล การจัดการบัญชี และการเข้าสู่ระบบ (เขียนอย่างเดียว ไม่มีหน้าจอแก้ไข)
-- branch_name = สาขาของข้อมูลที่ถูกแก้ ใช้กำหนดว่า Branch Admin เห็นรายการไหน
-- before / after = ค่าก่อนและหลังแก้ ตามชื่อคอลัมน์ในฐานข้อมูล (ไม่เก็บรหัสผ่าน)
CREATE TABLE IF NOT EXISTS audit_logs (
  id           bigserial PRIMARY KEY,
  at           timestamptz NOT NULL DEFAULT now(),
  actor_id     text,
  actor_name   text,
  actor_role   text,
  actor_branch text,
  branch_name  text,
  area         text NOT NULL,
  action       text NOT NULL,
  record_id    text,
  summary      text,
  before       jsonb,
  after        jsonb,
  ip           text
);
CREATE INDEX IF NOT EXISTS audit_logs_at ON audit_logs (at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_branch ON audit_logs (branch_name, at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_record ON audit_logs (area, record_id);  -- ประวัติการเบิกยารายคน (area = pharmacy-drugs)
COMMENT ON TABLE audit_logs IS 'ประวัติการแก้ไขข้อมูลและการเข้าสู่ระบบ';

-- ---------------------------------------------------------------- รหัสผู้รับบริการ (foreign key)
-- ทุกตารางที่อ้างถึงผู้รับบริการเก็บ resident_id → residents.id (server ใส่ให้จากชื่อที่เลือก)
-- เปลี่ยนชื่อผู้รับบริการ = ระบบแก้ resident_name ในทุกตารางตาม resident_id · ลบผู้รับบริการ = ประวัติยังอยู่ (resident_id เป็น NULL)
-- UPDATE เติมรหัสให้ข้อมูลเดิม: จับคู่ชื่อ เลือกคนในสาขาเดียวกันก่อน (รันซ้ำได้)
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS resident_id text REFERENCES residents(id) ON DELETE SET NULL;
ALTER TABLE task_logs ADD COLUMN IF NOT EXISTS resident_id text REFERENCES residents(id) ON DELETE SET NULL;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS resident_id text REFERENCES residents(id) ON DELETE SET NULL;
ALTER TABLE health_logs ADD COLUMN IF NOT EXISTS resident_id text REFERENCES residents(id) ON DELETE SET NULL;
ALTER TABLE care_assessments ADD COLUMN IF NOT EXISTS resident_id text REFERENCES residents(id) ON DELETE SET NULL;
ALTER TABLE daily_tasks ADD COLUMN IF NOT EXISTS resident_id text REFERENCES residents(id) ON DELETE SET NULL;
ALTER TABLE caregiver_tasks ADD COLUMN IF NOT EXISTS resident_id text REFERENCES residents(id) ON DELETE SET NULL;
ALTER TABLE shift_handovers ADD COLUMN IF NOT EXISTS resident_id text REFERENCES residents(id) ON DELETE SET NULL;
ALTER TABLE resident_medications ADD COLUMN IF NOT EXISTS resident_id text REFERENCES residents(id) ON DELETE SET NULL;
ALTER TABLE medication_packs ADD COLUMN IF NOT EXISTS resident_id text REFERENCES residents(id) ON DELETE SET NULL;
ALTER TABLE medication_rounds ADD COLUMN IF NOT EXISTS resident_id text REFERENCES residents(id) ON DELETE SET NULL;
UPDATE contracts SET resident_id = (SELECT r.id FROM residents r WHERE r.full_name = contracts.resident_name ORDER BY (r.branch_name IS NOT DISTINCT FROM contracts.branch_name) DESC, r.created_at LIMIT 1) WHERE resident_id IS NULL AND resident_name IS NOT NULL;
UPDATE task_logs SET resident_id = (SELECT r.id FROM residents r WHERE r.full_name = task_logs.resident_name ORDER BY (r.branch_name IS NOT DISTINCT FROM task_logs.branch_name) DESC, r.created_at LIMIT 1) WHERE resident_id IS NULL AND resident_name IS NOT NULL;
UPDATE appointments SET resident_id = (SELECT r.id FROM residents r WHERE r.full_name = appointments.resident_name ORDER BY (r.branch_name IS NOT DISTINCT FROM appointments.branch_name) DESC, r.created_at LIMIT 1) WHERE resident_id IS NULL AND resident_name IS NOT NULL;
UPDATE health_logs SET resident_id = (SELECT r.id FROM residents r WHERE r.full_name = health_logs.resident_name ORDER BY (r.branch_name IS NOT DISTINCT FROM health_logs.branch_name) DESC, r.created_at LIMIT 1) WHERE resident_id IS NULL AND resident_name IS NOT NULL;
UPDATE care_assessments SET resident_id = (SELECT r.id FROM residents r WHERE r.full_name = care_assessments.resident_name ORDER BY (r.branch_name IS NOT DISTINCT FROM care_assessments.branch_name) DESC, r.created_at LIMIT 1) WHERE resident_id IS NULL AND resident_name IS NOT NULL;
UPDATE daily_tasks SET resident_id = (SELECT r.id FROM residents r WHERE r.full_name = daily_tasks.resident_name ORDER BY (r.branch_name IS NOT DISTINCT FROM daily_tasks.branch_name) DESC, r.created_at LIMIT 1) WHERE resident_id IS NULL AND resident_name IS NOT NULL;
UPDATE caregiver_tasks SET resident_id = (SELECT r.id FROM residents r WHERE r.full_name = caregiver_tasks.resident_name ORDER BY (r.branch_name IS NOT DISTINCT FROM caregiver_tasks.branch_name) DESC, r.created_at LIMIT 1) WHERE resident_id IS NULL AND resident_name IS NOT NULL;
UPDATE shift_handovers SET resident_id = (SELECT r.id FROM residents r WHERE r.full_name = shift_handovers.resident_name ORDER BY (r.branch_name IS NOT DISTINCT FROM shift_handovers.branch_name) DESC, r.created_at LIMIT 1) WHERE resident_id IS NULL AND resident_name IS NOT NULL;
UPDATE resident_medications SET resident_id = (SELECT r.id FROM residents r WHERE r.full_name = resident_medications.resident_name ORDER BY (r.branch_name IS NOT DISTINCT FROM resident_medications.branch_name) DESC, r.created_at LIMIT 1) WHERE resident_id IS NULL AND resident_name IS NOT NULL;
UPDATE medication_packs SET resident_id = (SELECT r.id FROM residents r WHERE r.full_name = medication_packs.resident_name ORDER BY (r.branch_name IS NOT DISTINCT FROM medication_packs.branch_name) DESC, r.created_at LIMIT 1) WHERE resident_id IS NULL AND resident_name IS NOT NULL;
UPDATE medication_rounds SET resident_id = (SELECT r.id FROM residents r WHERE r.full_name = medication_rounds.resident_name ORDER BY (r.branch_name IS NOT DISTINCT FROM medication_rounds.branch_name) DESC, r.created_at LIMIT 1) WHERE resident_id IS NULL AND resident_name IS NOT NULL;
CREATE INDEX IF NOT EXISTS contracts_resident ON contracts (resident_id);
CREATE INDEX IF NOT EXISTS task_logs_resident ON task_logs (resident_id);
CREATE INDEX IF NOT EXISTS appointments_resident ON appointments (resident_id);
CREATE INDEX IF NOT EXISTS health_logs_resident ON health_logs (resident_id);
CREATE INDEX IF NOT EXISTS care_assessments_resident ON care_assessments (resident_id);
CREATE INDEX IF NOT EXISTS daily_tasks_resident ON daily_tasks (resident_id);
CREATE INDEX IF NOT EXISTS caregiver_tasks_resident ON caregiver_tasks (resident_id);
CREATE INDEX IF NOT EXISTS shift_handovers_resident ON shift_handovers (resident_id);
CREATE INDEX IF NOT EXISTS resident_medications_resident ON resident_medications (resident_id);
CREATE INDEX IF NOT EXISTS medication_packs_resident ON medication_packs (resident_id);
CREATE INDEX IF NOT EXISTS medication_rounds_resident ON medication_rounds (resident_id);

-- ---------------------------------------------------------------- การให้ยา (เชื่อมแอปจัดยา → KinApp)
-- ซองยาที่ตรวจ QA ผ่านแล้ว = คิวจ่ายยาของพนักงานใน KinApp · กดจ่ายแล้วบันทึกผู้ให้ยาและเวลา (Medication Administration Record)
ALTER TABLE medication_packs ADD COLUMN IF NOT EXISTS given_by text;
ALTER TABLE medication_packs ADD COLUMN IF NOT EXISTS given_at timestamp;
ALTER TABLE medication_packs ADD COLUMN IF NOT EXISTS checked_by text;

-- ---------------------------------------------------------------- แจ้งเตือนสัญญาณชีพผิดปกติ
-- server สร้างให้เมื่อบันทึกสัญญาณชีพที่เกินเกณฑ์ (lib/vitals.ts) · 1 แถวต่อ 1 รายการบันทึก · status: open / acknowledged
CREATE TABLE IF NOT EXISTS care_alerts (
  id            text PRIMARY KEY,
  area          text NOT NULL,
  record_id     text,
  resident_id   text REFERENCES residents(id) ON DELETE SET NULL,
  resident_name text,
  branch_name   text,
  level         text NOT NULL,
  summary       text,
  items         jsonb,
  vital_text    text,
  created_by    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  status        text NOT NULL DEFAULT 'open',
  ack_by        text,
  ack_at        timestamptz,
  ack_note      text
);
CREATE INDEX IF NOT EXISTS care_alerts_open ON care_alerts (status, branch_name, created_at DESC);
CREATE INDEX IF NOT EXISTS care_alerts_resident ON care_alerts (resident_id, created_at DESC);
COMMENT ON TABLE care_alerts IS 'แจ้งเตือนสัญญาณชีพผิดปกติ รอพยาบาลรับทราบ';

-- ---------------------------------------------------------------- งานประจำวัน ↔ KinApp
-- ผู้จัดการมอบหมายงาน (จากคลังงานมาตรฐาน) → พนักงานส่งงานใน KinApp: บันทึกย่อ + ชื่อผู้ส่ง
ALTER TABLE daily_tasks ADD COLUMN IF NOT EXISTS note text;
ALTER TABLE daily_tasks ADD COLUMN IF NOT EXISTS done_by text;

-- ---------------------------------------------------------------- งานประจำ (ทำซ้ำทุกวัน)
-- ผู้จัดการสาขามอบหมายครั้งเดียว ระบบสร้างงานประจำวัน (daily_tasks) ให้เองทุกวันที่เปิดดูครั้งแรก
CREATE TABLE IF NOT EXISTS care_routines (
  id            text PRIMARY KEY,
  resident_id   text REFERENCES residents(id) ON DELETE CASCADE,
  resident_name text NOT NULL,
  branch_name   text,
  task_name     text NOT NULL,
  instruction   text,
  shift         text NOT NULL,
  sched_time    text NOT NULL,
  active        boolean NOT NULL DEFAULT true,
  created_by    text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS care_routines_active ON care_routines (active, branch_name);
COMMENT ON TABLE care_routines IS 'งานประจำของผู้รับบริการ สร้างเป็นงานประจำวันอัตโนมัติ';

-- ---------------------------------------------------------------- ตารางเวรและการเช็คชื่อ
-- เวร: เช้า 07:00–19:00 · ดึก 19:00–07:00 (ตัดกะ 07:00) · 1 คนมีได้ 1 แถวต่อวันต่อเวร
CREATE TABLE IF NOT EXISTS staff_shifts (
  id          text PRIMARY KEY,
  branch_name text NOT NULL,
  staff_id    text NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
  staff_name  text NOT NULL,
  shift_date  date NOT NULL,
  shift       text NOT NULL,
  created_by  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (staff_id, shift_date, shift)
);
CREATE INDEX IF NOT EXISTS staff_shifts_branch_date ON staff_shifts (branch_name, shift_date);
COMMENT ON TABLE staff_shifts IS 'ตารางเวรพนักงาน';

-- เช็คชื่อเข้า/ออกงาน: เวลา at มาจาก server · photo = รูปถ่ายสดย่อขนาด (JPEG data URL ประทับวันเวลาแล้ว)
CREATE TABLE IF NOT EXISTS attendance (
  id          text PRIMARY KEY,
  staff_id    text REFERENCES staff_users(id) ON DELETE SET NULL,
  staff_name  text NOT NULL,
  branch_name text,
  work_date   date NOT NULL,
  shift       text,
  kind        text NOT NULL,
  at          timestamptz NOT NULL DEFAULT now(),
  late_min    integer,
  photo       text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS attendance_branch_date ON attendance (branch_name, work_date);
CREATE INDEX IF NOT EXISTS attendance_staff_date ON attendance (staff_id, work_date);
COMMENT ON TABLE attendance IS 'การเช็คชื่อเข้า/ออกงานพร้อมรูปถ่าย';

-- รูปหลักฐานตอนพนักงานส่งงานจาก KinApp (โหลดแยกเฉพาะตอนเปิดตรวจงาน ไม่รวมในรายการงาน)
ALTER TABLE daily_tasks ADD COLUMN IF NOT EXISTS photo text;
ALTER TABLE daily_tasks ADD COLUMN IF NOT EXISTS photo_at timestamptz;

-- แบบประเมินความพึงพอใจจากครอบครัว/ญาติ (ส่งผ่านลิงก์หรือ QR ไม่ต้องเข้าสู่ระบบ)
CREATE TABLE IF NOT EXISTS satisfaction_surveys (
  id            text PRIMARY KEY,
  branch_name   text NOT NULL,
  rater_name    text,
  relation      text,
  resident_name text,
  score_overall int NOT NULL CHECK (score_overall BETWEEN 1 AND 5),
  score_care    int CHECK (score_care BETWEEN 1 AND 5),
  score_staff   int CHECK (score_staff BETWEEN 1 AND 5),
  score_food    int CHECK (score_food BETWEEN 1 AND 5),
  score_clean   int CHECK (score_clean BETWEEN 1 AND 5),
  comment       text,
  contact_phone text,
  source_ip     text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS satisfaction_surveys_branch ON satisfaction_surveys (branch_name, created_at DESC);
COMMENT ON TABLE satisfaction_surveys IS 'แบบประเมินความพึงพอใจจากครอบครัว (ลิงก์/QR สาธารณะ)';
-- เรื่องร้องเรียนที่ส่งจาก QR: ผู้แจ้ง หมวด และ IP (กันส่งซ้ำรัว ๆ)
ALTER TABLE complaints ADD COLUMN IF NOT EXISTS reporter text;
ALTER TABLE complaints ADD COLUMN IF NOT EXISTS category text;
ALTER TABLE complaints ADD COLUMN IF NOT EXISTS source_ip text;

-- ลิงก์รีวิวพนักงานสำหรับครอบครัว: 1 ลิงก์ต่อผู้รับบริการ (รหัสสุ่ม เดาไม่ได้ ยกเลิกได้ หมดอายุได้)
CREATE TABLE IF NOT EXISTS review_links (
  id            text PRIMARY KEY,
  token         text NOT NULL UNIQUE,
  resident_id   text REFERENCES residents(id) ON DELETE CASCADE,
  resident_name text NOT NULL,
  branch_name   text NOT NULL,
  created_by    text,
  active        boolean NOT NULL DEFAULT true,
  expires_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS review_links_resident ON review_links (resident_id);
COMMENT ON TABLE review_links IS 'ลิงก์รีวิวพนักงานที่ส่งให้ญาติของผู้รับบริการแต่ละคน';

-- รีวิวพนักงานจากครอบครัว (1 แถวต่อพนักงาน 1 คน · ส่งครั้งเดียวรีวิวได้หลายคน)
CREATE TABLE IF NOT EXISTS staff_reviews (
  id            text PRIMARY KEY,
  link_id       text REFERENCES review_links(id) ON DELETE SET NULL,
  submission_id text NOT NULL,
  branch_name   text NOT NULL,
  resident_id   text,
  resident_name text,
  staff_id      text NOT NULL,
  staff_name    text NOT NULL,
  rating        int NOT NULL CHECK (rating BETWEEN 1 AND 5),
  tags          text[] NOT NULL DEFAULT '{}',
  comment       text,
  rater_name    text,
  relation      text,
  source_ip     text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS staff_reviews_staff ON staff_reviews (staff_id, created_at DESC);
CREATE INDEX IF NOT EXISTS staff_reviews_branch ON staff_reviews (branch_name, created_at DESC);
COMMENT ON TABLE staff_reviews IS 'รีวิวพนักงานจากครอบครัว ใช้คิดคะแนน/KPI ของพนักงาน';

-- สมุดภาพประจำวันของครอบครัว: รูปงานที่พนักงานเลือกแชร์ (ผู้จัดการซ่อนภายหลังได้)
ALTER TABLE daily_tasks ADD COLUMN IF NOT EXISTS share_family boolean NOT NULL DEFAULT true;

-- ดาวและความเห็นจากผู้จัดการตอนตรวจงาน (ใช้คิด KPI ส่วน "ดาวจากผู้จัดการ")
ALTER TABLE daily_tasks ADD COLUMN IF NOT EXISTS review_stars int CHECK (review_stars BETWEEN 1 AND 5);
ALTER TABLE daily_tasks ADD COLUMN IF NOT EXISTS review_note text;
ALTER TABLE daily_tasks ADD COLUMN IF NOT EXISTS reviewed_by text;
ALTER TABLE daily_tasks ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;

-- น้ำหนัก KPI พนักงาน (แถวเดียว id = 'default' · ผู้บริหารแก้ได้ · รวมต้องเท่ากับ 100)
CREATE TABLE IF NOT EXISTS kpi_settings (
  id            text PRIMARY KEY,
  w_family      int NOT NULL DEFAULT 40,
  w_manager     int NOT NULL DEFAULT 30,
  w_tasks       int NOT NULL DEFAULT 20,
  w_punctual    int NOT NULL DEFAULT 10,
  updated_by    text,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (w_family + w_manager + w_tasks + w_punctual = 100)
);
INSERT INTO kpi_settings (id) VALUES ('default') ON CONFLICT DO NOTHING;
COMMENT ON TABLE kpi_settings IS 'น้ำหนักคะแนน KPI พนักงาน (ดาวครอบครัว/ดาวผู้จัดการ/งานที่ส่ง/มาตรงเวลา)';

-- ---------------------------------------------------------------- ห้องผู้ป่วยและรายละเอียดสัญญา
-- capacity = จำนวนผู้รับบริการที่พักในห้องได้ · คนในห้องนับจาก residents.room (สถานะที่ยังไม่ย้ายออก)
CREATE TABLE IF NOT EXISTS rooms (
  id            text PRIMARY KEY,
  room_no       text NOT NULL,
  branch_name   text,
  room_type     text,           -- ห้องเดี่ยว / ห้องคู่ / ห้องรวม / ห้องพิเศษ (VIP)
  capacity      integer NOT NULL DEFAULT 1,
  monthly_rate  numeric(12,2),
  status        text,           -- พร้อมใช้งาน / ปิดปรับปรุง
  note          text,
  sort_order    double precision NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE rooms IS 'ห้องผู้ป่วยของแต่ละสาขา';

-- ข้อมูลจากฟอร์มเปิดสัญญา (ยังไม่เก็บรูปบัตรประชาชน)
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS room               text;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS start_date         date;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS employer_id_no     text;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS employer_phone     text;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS employer_address   text;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS relationship       text;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS resident_id_no     text;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS resident_age       integer;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS included_services  text;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS extra_services     text;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS extra_fee          text;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS extra_package      text;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS prepaid            numeric(12,2);
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS deposit            numeric(12,2);
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS note               text;

-- ---------------------------------------------------------------- HN (IPD) และการเงิน
-- HN ออกโดย server ตอนเพิ่มผู้รับบริการ: KN + ปี พ.ศ. 2 หลัก + เดือน + ลำดับ 5 หลัก (บรรทัด UPDATE เติมให้รายชื่อเดิม รันซ้ำได้)
CREATE SEQUENCE IF NOT EXISTS hn_seq;
ALTER TABLE residents ADD COLUMN IF NOT EXISTS hn text;
UPDATE residents SET hn = 'KN' || lpad(((extract(year from created_at)::int + 543) % 100)::text, 2, '0') || to_char(created_at, 'MM') || lpad(nextval('hn_seq')::text, 5, '0') WHERE hn IS NULL OR hn = '';
CREATE UNIQUE INDEX IF NOT EXISTS residents_hn ON residents (hn);

-- ใบแจ้งหนี้ / ใบเสร็จรับเงิน (status ค้างชำระ = ใบแจ้งหนี้ · ชำระแล้ว = ใบเสร็จ · ยกเลิก)
-- doc_no ออกโดย server: KN-IV + ปีเดือนวัน + ลำดับของวัน · items_json = รายการ [{desc, qty, price, discount}]
-- slip = รูปหลักฐานการโอน (data URL) เก็บแยก ไม่ส่งไปกับรายการ (ดูผ่าน /api/billing)
CREATE TABLE IF NOT EXISTS invoices (
  id             text PRIMARY KEY,
  doc_no         text,
  doc_date       date,
  branch_name    text,
  resident_id    text REFERENCES residents(id) ON DELETE SET NULL,
  resident_name  text,
  hn             text,
  payer_name     text,
  payer_address  text,
  category       text,
  contract_no    text,
  items_json     text,
  total          numeric(12,2),
  discount       numeric(12,2),
  net            numeric(12,2),
  status         text,
  pay_cash       numeric(12,2),
  pay_credit     numeric(12,2),
  pay_transfer   numeric(12,2),
  paid_date      date,
  cashier        text,
  note           text,
  has_slip       boolean NOT NULL DEFAULT false,
  slip           text,
  slip_at        timestamptz,
  sort_order     double precision NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS invoices_doc_no ON invoices (doc_no);
COMMENT ON TABLE invoices IS 'ใบแจ้งหนี้และใบเสร็จรับเงิน';

-- ---------------------------------------------------------------- สิทธิ์รายบุคคล
-- permissions = รายการสิทธิ์ที่ติ๊กในหน้า "ทีมและสิทธิ์การใช้งาน" (lib/perms) · NULL = ใช้ค่าเริ่มต้นของตำแหน่ง
ALTER TABLE staff_users ADD COLUMN IF NOT EXISTS permissions text[];

-- รูปถ่ายบัตรประชาชนในสัญญา (data URL · เก็บแยก ไม่ส่งไปกับทะเบียนสัญญา · ดูผ่าน /api/idcards)
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS employer_id_photo text;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS resident_id_photo text;

-- เตียงรายเตียง: residents.bed = ป้ายเตียงในห้อง (A, B, C…) · rooms.floor = ชั้น/โซน ใช้จัดวางในแผนผังห้อง
ALTER TABLE residents ADD COLUMN IF NOT EXISTS bed text;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS floor text;

-- อัปเดตจากพยาบาลถึงครอบครัว (ข้อความ + รูป) แสดงในสมุดภาพประจำวันของญาติ
CREATE TABLE IF NOT EXISTS family_updates (
  id            text PRIMARY KEY,
  resident_id   text REFERENCES residents(id) ON DELETE CASCADE,
  resident_name text NOT NULL,
  branch_name   text NOT NULL,
  body          text,
  photo         text,
  posted_by     text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS family_updates_resident ON family_updates (resident_id, created_at DESC);
COMMENT ON TABLE family_updates IS 'อัปเดตจากพยาบาลถึงครอบครัว ข้อความและรูป';

-- รับชำระเป็นงวด: ใบแจ้งหนี้ 1 ใบรับได้หลายครั้ง (ค้างชำระ → ชำระบางส่วน → ชำระแล้ว) · แต่ละครั้งมีใบรับเงินและสลิปของตัวเอง
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS paid_total numeric(12,2) NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS invoice_payments (
  id          text PRIMARY KEY,
  invoice_id  text NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  pay_date    date,
  cash        numeric(12,2) NOT NULL DEFAULT 0,
  credit      numeric(12,2) NOT NULL DEFAULT 0,
  transfer    numeric(12,2) NOT NULL DEFAULT 0,
  amount      numeric(12,2) NOT NULL DEFAULT 0,
  cashier     text,
  note        text,
  slip        text,
  slip_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS invoice_payments_invoice ON invoice_payments (invoice_id, created_at);
COMMENT ON TABLE invoice_payments IS 'รายการรับชำระของใบแจ้งหนี้ (รับได้หลายงวด)';
-- เลขผู้เสียภาษีของผู้ชำระที่เป็นบริษัท (พิมพ์ในใบกำกับภาษี) · ref_no = ใบลดหนี้อ้างอิงใบเดิม
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS payer_tax_id text;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS payer_branch text;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS ref_no text;
-- wht = ภาษีหัก ณ ที่จ่ายที่ผู้ชำระหักไว้ (ตัดยอดค้างแต่ไม่ใช่เงินที่รับ) · kind: pay = รับเงิน · credit = ใบลดหนี้หักยอดค้าง
ALTER TABLE invoice_payments ADD COLUMN IF NOT EXISTS wht numeric(12,2) NOT NULL DEFAULT 0;
ALTER TABLE invoice_payments ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'pay';
-- ใบที่ชำระแล้วจากเดิม (รับครั้งเดียว) ย้ายเข้าเป็นงวดที่ 1
UPDATE invoices SET paid_total = net WHERE status = 'ชำระแล้ว' AND paid_total = 0;
INSERT INTO invoice_payments (id, invoice_id, pay_date, cash, credit, transfer, amount, cashier, slip, slip_at)
  SELECT 'p-' || i.id, i.id, i.paid_date, coalesce(i.pay_cash, 0), coalesce(i.pay_credit, 0), coalesce(i.pay_transfer, 0), i.net, i.cashier, i.slip, i.slip_at
  FROM invoices i WHERE i.status = 'ชำระแล้ว' AND NOT EXISTS (SELECT 1 FROM invoice_payments p WHERE p.invoice_id = i.id);

-- เปลี่ยนรหัสตำแหน่ง "พยาบาล" จาก Operation เป็น Nurse (ชื่อที่แสดงยังเป็น "พยาบาล") · รันซ้ำได้
UPDATE staff_users SET access_level = 'Nurse' WHERE access_level = 'Operation';

-- ======================================================================
-- กลุ่มที่ 2: ข้อมูลจริงแทนข้อมูลจำลอง
-- ======================================================================
-- ผู้จัดการกดชื่นชมงานที่พนักงานส่ง (แสดงในแดชบอร์ดและ KinApp)
CREATE TABLE IF NOT EXISTS kudos (
  id            text PRIMARY KEY,
  branch_name   text,
  staff_name    text NOT NULL,
  task_id       text,
  task_title    text,
  resident_name text,
  given_by      text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS kudos_staff ON kudos (staff_name, created_at DESC);
-- ข้อความกำลังใจถึงสาขา
CREATE TABLE IF NOT EXISTS branch_cheers (
  id          text PRIMARY KEY,
  branch_name text NOT NULL,
  message     text NOT NULL,
  sent_by     text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS branch_cheers_branch ON branch_cheers (branch_name, created_at DESC);
-- ผลงานพิเศษที่พนักงานส่งจาก KinApp
CREATE TABLE IF NOT EXISTS staff_bonus (
  id          text PRIMARY KEY,
  branch_name text,
  staff_name  text NOT NULL,
  title       text NOT NULL,
  note        text,
  photo       text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS staff_bonus_staff ON staff_bonus (staff_name, created_at DESC);
-- ใบเสนอราคา: เลขที่ วันที่ ระยะยืนราคา รายการ และสัญญาที่เปิดจากใบนี้
ALTER TABLE care_assessments ADD COLUMN IF NOT EXISTS doc_no text;
ALTER TABLE care_assessments ADD COLUMN IF NOT EXISTS quote_date date;
ALTER TABLE care_assessments ADD COLUMN IF NOT EXISTS valid_days int;
ALTER TABLE care_assessments ADD COLUMN IF NOT EXISTS payer_name text;
ALTER TABLE care_assessments ADD COLUMN IF NOT EXISTS care_level text;
ALTER TABLE care_assessments ADD COLUMN IF NOT EXISTS items_json text;
ALTER TABLE care_assessments ADD COLUMN IF NOT EXISTS contract_no text;
-- เอกสารระเบียบ: แนบไฟล์ได้
ALTER TABLE official_documents ADD COLUMN IF NOT EXISTS note text;
ALTER TABLE official_documents ADD COLUMN IF NOT EXISTS file_name text;
ALTER TABLE official_documents ADD COLUMN IF NOT EXISTS file_data text;
-- นัดหมาย: การเตรียมตัว (พิมพ์ในใบนัด)
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS prep text;

-- ======================================================================
-- กลุ่มที่ 3: งานพยาบาลและกายภาพ
-- ======================================================================
-- ประวัติและประเมินแรกรับ (1 แถวต่อผู้รับบริการ · ช่องเก็บเป็น JSON ตามแบบฟอร์ม)
CREATE TABLE IF NOT EXISTS resident_admissions (
  resident_id text PRIMARY KEY REFERENCES residents(id) ON DELETE CASCADE,
  branch_name text,
  data        jsonb NOT NULL DEFAULT '{}'::jsonb,
  assessed_by text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
-- บันทึกทางคลินิก: nurse = Nurse Note · problem = Problem list · insulin = ฉีดอินซูลิน · physio = กายภาพ (ประเมิน/Progress note) · referral = ใบส่งต่อ · aide = บันทึกผู้ช่วยพยาบาล (โน้ตรายเวร)
CREATE TABLE IF NOT EXISTS clinical_notes (
  id            text PRIMARY KEY,
  resident_id   text REFERENCES residents(id) ON DELETE CASCADE,
  resident_name text,
  branch_name   text,
  kind          text NOT NULL,
  title         text,
  body          text,
  data          jsonb NOT NULL DEFAULT '{}'::jsonb,
  status        text,
  author        text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS clinical_notes_resident ON clinical_notes (resident_id, kind, created_at DESC);
-- คอร์สกายภาพแบบนับครั้ง
CREATE TABLE IF NOT EXISTS physio_courses (
  id            text PRIMARY KEY,
  resident_id   text REFERENCES residents(id) ON DELETE CASCADE,
  resident_name text,
  branch_name   text,
  name          text NOT NULL,
  total         int NOT NULL,
  used          int NOT NULL DEFAULT 0,
  price         numeric(12,2),
  status        text NOT NULL DEFAULT 'ใช้งานอยู่',
  created_by    text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS physio_courses_resident ON physio_courses (resident_id);
-- เวชภัณฑ์: รายการในคลังของสาขา และการเบิกให้ผู้รับบริการ (เรียกเก็บเงินได้)
CREATE TABLE IF NOT EXISTS supply_items (
  id          text PRIMARY KEY,
  branch_name text,
  name        text NOT NULL,
  unit        text,
  price       numeric(12,2) NOT NULL DEFAULT 0,
  stock       int NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS supply_issues (
  id            text PRIMARY KEY,
  branch_name   text,
  resident_id   text REFERENCES residents(id) ON DELETE CASCADE,
  resident_name text,
  item_id       text,
  item_name     text,
  unit          text,
  qty           int NOT NULL,
  price         numeric(12,2) NOT NULL DEFAULT 0,
  issued_by     text,
  invoice_id    text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS supply_issues_resident ON supply_issues (resident_id, created_at DESC);
-- ข้อความในเอกสารที่ตั้งได้ (เช่น ข้อสัญญา) · ใช้กับทุกสาขา
CREATE TABLE IF NOT EXISTS doc_settings (
  key        text PRIMARY KEY,
  value      text,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- ใบเสนอราคาเดิมที่ยังไม่มีเลขที่: ออกเลขให้ตามลำดับที่สร้าง (รันซ้ำได้)
WITH n AS (SELECT id, row_number() OVER (ORDER BY created_at, id) AS k FROM care_assessments WHERE doc_no IS NULL OR doc_no = '')
UPDATE care_assessments c SET doc_no = 'QT-' || (extract(year FROM c.created_at AT TIME ZONE 'Asia/Bangkok')::int + 543) || '-' ||
    lpad(((SELECT coalesce(max(substring(doc_no from '([0-9]+)$')::int), 0) FROM care_assessments WHERE doc_no LIKE 'QT-%') + n.k)::text, 4, '0'),
  quote_date = coalesce(c.quote_date, (c.created_at AT TIME ZONE 'Asia/Bangkok')::date)
FROM n WHERE c.id = n.id;
-- คอร์สกายภาพ: ออกใบแจ้งหนี้แล้วหรือยัง (ดึงเข้าใบแจ้งหนี้ได้แบบเดียวกับเวชภัณฑ์)
ALTER TABLE physio_courses ADD COLUMN IF NOT EXISTS invoice_id text;
-- จ่ายเคสกายภาพ: นักกายภาพผู้รับผิดชอบ และแผนรายสัปดาห์ (plan_days 0 = อาทิตย์ … 6 = เสาร์ · plan_time HH:MM · plan_minutes นาทีต่อครั้ง)
ALTER TABLE physio_courses ADD COLUMN IF NOT EXISTS therapist_id text;
ALTER TABLE physio_courses ADD COLUMN IF NOT EXISTS therapist_name text;
ALTER TABLE physio_courses ADD COLUMN IF NOT EXISTS plan_days int[];
ALTER TABLE physio_courses ADD COLUMN IF NOT EXISTS plan_time text;
ALTER TABLE physio_courses ADD COLUMN IF NOT EXISTS plan_minutes int;
-- นัดแบบเลือกวันเอง (YYYY-MM-DD) · มีค่า = ใช้วันที่เหล่านี้แทนแผนรายสัปดาห์ (plan_days)
ALTER TABLE physio_courses ADD COLUMN IF NOT EXISTS plan_dates text[];
-- นักกายภาพหลายคนต่อคอร์ส: คนทำแต่ละนัด { "dow": { "5": {"id","name"} } = ทุกวันศุกร์ · "date": { "2026-11-13": {"id","name"} } = ทำแทนเฉพาะวันนั้น }
--  ไม่มีค่า = ผู้รับผิดชอบหลัก (therapist_id) ทำทุกนัด · ลำดับ: date > dow > therapist_id
ALTER TABLE physio_courses ADD COLUMN IF NOT EXISTS plan_slots jsonb;
-- การไปทำกายภาพแต่ละครั้ง: เช็คอินพร้อมรูป (เวลา server) → บันทึกพร้อมรูปงาน (ผูกกับ clinical_notes.id) · รูปเป็น data URL ย่อแล้ว ดึงเฉพาะตอนเปิดดู
CREATE TABLE IF NOT EXISTS physio_visits (
  id             text PRIMARY KEY,
  course_id      text NOT NULL REFERENCES physio_courses(id) ON DELETE CASCADE,
  resident_id    text,
  resident_name  text,
  branch_name    text,
  therapist_id   text,
  therapist_name text,
  checkin_at     timestamptz NOT NULL DEFAULT now(),
  checkin_photo  text NOT NULL,
  note_id        text,
  work_photo     text,
  done_at        timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS physio_visits_course ON physio_visits (course_id, checkin_at);
CREATE INDEX IF NOT EXISTS physio_visits_note ON physio_visits (note_id);
COMMENT ON TABLE physio_visits IS 'เช็คอินและรูปงานกายภาพแต่ละครั้ง';
ALTER TABLE clinical_notes ADD COLUMN IF NOT EXISTS invoice_id text;  -- กายภาพรายครั้งที่ยังไม่มีคอร์ส: ออกใบแจ้งหนี้แล้ว
-- ยาน้ำนับเป็นปริมาตร: ขนาดบรรจุต่อขวด (เช่น 1000 ml) · สต็อกและขนาดต่อครั้งเก็บเป็น ml
ALTER TABLE resident_medications ADD COLUMN IF NOT EXISTS pack_size numeric(12,2);
-- ยอดที่รับเข้าครั้งแรก (ใช้คำนวณ "ใช้ไปแล้ว" = รับเข้า − คงเหลือ)
ALTER TABLE resident_medications ADD COLUMN IF NOT EXISTS received_total numeric(12,2);
-- ยาที่รับเข้าก่อนมีช่องนี้: เริ่มนับการใช้ตั้งแต่ยอดคงเหลือปัจจุบัน (รันซ้ำได้)
UPDATE resident_medications SET received_total = stock WHERE received_total IS NULL;

-- ======================================================================
-- คลังยากลางของศูนย์ (ยาที่ศูนย์ซื้อเอง แยกจากยาของผู้ป่วย)
-- ======================================================================
-- รายการยา: ชื่อ หน่วย และราคาขายเดียวทุกสาขา (ผู้บริหารตั้ง)
CREATE TABLE IF NOT EXISTS stock_drugs (
  id         text PRIMARY KEY,
  name       text NOT NULL,
  unit       text NOT NULL DEFAULT 'เม็ด',
  form       text,
  price      numeric(12,2),
  min_qty    int NOT NULL DEFAULT 10,
  note       text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS stock_drugs_name ON stock_drugs (lower(name));
-- ล็อตในคลังของแต่ละสาขา (เลขล็อต วันหมดอายุ จำนวนคงเหลือ)
CREATE TABLE IF NOT EXISTS stock_lots (
  id          text PRIMARY KEY,
  branch_name text NOT NULL,
  drug_id     text NOT NULL REFERENCES stock_drugs(id) ON DELETE CASCADE,
  lot         text,
  expiry      date,
  qty         numeric(12,2) NOT NULL DEFAULT 0,
  cost        numeric(12,2),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stock_lots_branch ON stock_lots (branch_name, drug_id, expiry);
-- ทุกการเพิ่มลด: รับเข้า · เบิกให้ผู้ป่วย · ตรวจนับ · หมดอายุ/เสีย (ใคร เมื่อไร เท่าไร)
CREATE TABLE IF NOT EXISTS stock_moves (
  id            text PRIMARY KEY,
  branch_name   text NOT NULL,
  drug_id       text NOT NULL REFERENCES stock_drugs(id) ON DELETE CASCADE,
  lot_id        text,
  delta         numeric(12,2) NOT NULL,
  reason        text NOT NULL,
  resident_id   text REFERENCES residents(id) ON DELETE SET NULL,
  resident_name text,
  price         numeric(12,2),
  invoice_id    text,
  note          text,
  moved_by      text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stock_moves_drug ON stock_moves (branch_name, drug_id, created_at DESC);
CREATE INDEX IF NOT EXISTS stock_moves_resident ON stock_moves (resident_id) WHERE invoice_id IS NULL;
-- ยาในตะกร้าผู้ป่วยที่เบิกจากคลังกลาง: ที่มา (คลังศูนย์ / ญาตินำมา) + ยาคลังกลางที่ผูกไว้ (กดเติมจากคลังได้)
ALTER TABLE resident_medications ADD COLUMN IF NOT EXISTS source text;
ALTER TABLE resident_medications ADD COLUMN IF NOT EXISTS stock_drug_id text REFERENCES stock_drugs(id) ON DELETE SET NULL;
-- การเบิกที่เข้าตะกร้า: ผูกกับรายการยาในตะกร้า
ALTER TABLE stock_moves ADD COLUMN IF NOT EXISTS med_id text;
CREATE INDEX IF NOT EXISTS stock_moves_res ON stock_moves (resident_id, created_at DESC);
-- รอบการวัดรายบุคคล (lib/vitalPlan.ts): plan = { vs, o2, dtx, wt, ht: "2d"|"1d"|"3d"|"1w"|"2w"|"1m"|"off" } · ไม่มีแถว = ค่าเริ่มต้น
CREATE TABLE IF NOT EXISTS vital_plans (
  resident_id   text PRIMARY KEY REFERENCES residents(id) ON DELETE CASCADE,
  resident_name text,
  branch_name   text,
  plan          jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by    text,
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS health_logs_res_at ON health_logs (resident_id, recorded_at DESC);
-- เบิกยาจากตะกร้าผู้ป่วยตามจำนวนที่ใช้จริง (ยาน้ำ ยาขวด ยาทา ยาเมื่อมีอาการ) · เมนูเบิกยาในแอปห้องยา · ตัดคงเหลือใน resident_medications
CREATE TABLE IF NOT EXISTS med_withdrawals (
  id            text PRIMARY KEY,
  med_id        text,
  resident_id   text REFERENCES residents(id) ON DELETE SET NULL,
  resident_name text,
  branch_name   text,
  drug_name     text NOT NULL,
  qty           numeric(12,2) NOT NULL,
  unit          text,
  stock_before  numeric(12,2),
  stock_after   numeric(12,2),
  meal          text,
  note          text,
  withdrawn_by  text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS med_withdrawals_res ON med_withdrawals (resident_name, created_at DESC);
-- ยกเลิกการเบิกที่กดผิด: คืนคงเหลือแล้วเก็บรายการไว้ (ไม่ลบ) · คนเบิกเองภายใน 24 ชม. หรือหัวหน้าพยาบาลขึ้นไป
ALTER TABLE med_withdrawals ADD COLUMN IF NOT EXISTS voided_at   timestamptz;
ALTER TABLE med_withdrawals ADD COLUMN IF NOT EXISTS voided_by   text;
ALTER TABLE med_withdrawals ADD COLUMN IF NOT EXISTS void_reason text;
-- ให้ยาแบบใหม่ (ไม่มีจัดซอง/QA): การเบิก = บันทึกการให้ยาของมื้อนั้น · skip_reason = ไม่ได้ให้เพราะ… (qty 0 ไม่ตัดคงเหลือ)
ALTER TABLE med_withdrawals ADD COLUMN IF NOT EXISTS skip_reason text;
CREATE INDEX IF NOT EXISTS med_withdrawals_med_day ON med_withdrawals (med_id, created_at DESC);
-- รูปของแอปจัดยา: label = รูปฉลาก/กล่องยาตอนรับเข้า (ref = resident_medications.id) · pack = รูปซองยาที่จัดเสร็จ (ref = medication_packs.id)
-- แยกจากตารางหลัก เพื่อไม่ให้รูปติดไปกับข้อมูลที่ดึงอัตโนมัติทุก 20 วินาที
CREATE TABLE IF NOT EXISTS med_photos (
  kind        text NOT NULL,
  ref_id      text NOT NULL,
  branch_name text,
  photo       text NOT NULL,
  taken_by    text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, ref_id)
);
-- สัญญาจ้างแบบ KIN: โปรแกรม · วันสิ้นสุด · รายการค่าบริการ (JSON จากใบราคา) · ข้อมูลสุขภาพ · หักมัดจำห้องพัก
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS program       text;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS end_date      date;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS items_json    text;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS hospital      text;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS drug_allergy  text;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS food_allergy  text;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS room_deposit  numeric(12,2);
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS regular_meds  text;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS hospital_alt  text;  -- โรงพยาบาลสำรอง (ใกล้เคียง) ข้อ 3.8
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS room_vat      numeric(5,2);  -- อัตรา VAT ค่าห้อง (%) บวกเพิ่มในใบแจ้งหนี้ · ว่าง = อัตราเริ่มต้น 7 · 0 = ไม่มี VAT

-- บันทึกการทำงานส่วนกลาง (KinApp กด "ทำแล้ว · ถ่ายรูป") · นับเป็นผลงานใน KPI ส่วน "งานที่ส่ง"
CREATE TABLE IF NOT EXISTS facility_logs (
  id           text PRIMARY KEY,
  task_id      text,
  task_name    text NOT NULL,
  branch_name  text,
  done_by      text NOT NULL,
  done_by_id   text,
  work_date    date NOT NULL,
  photo        text,
  note         text,
  done_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS facility_logs_task ON facility_logs (task_id, done_at DESC);
CREATE INDEX IF NOT EXISTS facility_logs_month ON facility_logs (branch_name, work_date);
-- งานส่วนกลางแบบมอบหมาย (Manual): ผู้รับผิดชอบของแต่ละสาขา
CREATE TABLE IF NOT EXISTS facility_assignees (
  task_id      text NOT NULL,
  branch_name  text NOT NULL,
  assignee     text NOT NULL,
  assigned_by  text,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (task_id, branch_name)
);

-- ปิดยอดเงินรายวัน (หน้าการเงิน): แคชเชียร์นับเงินสดสิ้นวันเทียบกับยอดที่บันทึกรับชำระ · ผู้จัดการตรวจรับรอง
-- system_* = ยอดจากการรับชำระของวันนั้น ณ ตอนปิดยอด · ถ้ารับเงินของวันนั้นเพิ่มภายหลัง หน้าจอจะเตือนให้ปิดยอดใหม่
CREATE TABLE IF NOT EXISTS cash_closes (
  id               text PRIMARY KEY,
  branch_name      text NOT NULL,
  close_date       date NOT NULL,
  payments         int NOT NULL DEFAULT 0,
  system_cash      numeric(12,2) NOT NULL DEFAULT 0,
  system_transfer  numeric(12,2) NOT NULL DEFAULT 0,
  system_credit    numeric(12,2) NOT NULL DEFAULT 0,
  counted_cash     numeric(12,2) NOT NULL DEFAULT 0,
  note             text,
  closed_by        text,
  closed_at        timestamptz NOT NULL DEFAULT now(),
  approved_by      text,
  approved_at      timestamptz,
  UNIQUE (branch_name, close_date)
);

-- ใบราคาและรหัส (ราคากลางทุกสาขา · ผู้จัดการสาขาและผู้บริหารแก้ได้ที่หน้า "ใบราคาและรหัส")
-- code = รหัสหลัก เช่น NS-21 (รหัสเต็มของแต่ละราคาต่อท้ายหน่วย เช่น NS-21-M) · old_codes = รหัสที่เคยใช้ (ยังค้นหาเจอ ห้ามนำไปใช้ซ้ำ)
-- rates = [{unit, price, label?, next?: {price, from}}] · next = ราคาใหม่ที่ตั้งล่วงหน้า มีผลวันที่ from
-- ตารางว่าง = ระบบตั้งต้นจากใบราคาเดิม (lib/priceList.ts) ให้เองตอนเปิดใช้ครั้งแรก
CREATE TABLE IF NOT EXISTS price_items (
  id          text PRIMARY KEY,
  code        text NOT NULL UNIQUE,
  cat         text NOT NULL,
  sub         text NOT NULL,
  name        text NOT NULL,
  rates       jsonb NOT NULL DEFAULT '[]',
  old_codes   text[] NOT NULL DEFAULT '{}',
  active      boolean NOT NULL DEFAULT true,
  updated_by  text,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
-- ประวัติการแก้ใบราคา: ใคร แก้อะไร เมื่อไร เพราะอะไร
CREATE TABLE IF NOT EXISTS price_history (
  id          text PRIMARY KEY,
  item_id     text NOT NULL,
  code        text NOT NULL,
  action      text NOT NULL,
  detail      text,
  reason      text,
  by_name     text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS price_history_item ON price_history (item_id, created_at DESC);

-- ตามงาน: หัวหน้ากด "ตามงาน" ที่งานเลยเวลา → KinApp ขึ้นแถบแดงให้พยาบาล → พยาบาลส่งงาน หรือตอบว่าทำไม่ได้พร้อมเหตุผล
-- target = ผู้รับผิดชอบงาน (ว่าง = ทุกคนในสาขา) · seen = คนแรกที่เห็นใน KinApp · reply = เหตุผลที่ทำไม่ได้
CREATE TABLE IF NOT EXISTS task_nudges (
  id            text PRIMARY KEY,
  task_id       text NOT NULL,
  work_date     date NOT NULL,
  branch_name   text,
  task_name     text,
  resident_name text,
  target        text,
  message       text,
  sent_by       text NOT NULL,
  sent_at       timestamptz NOT NULL DEFAULT now(),
  seen_by       text,
  seen_at       timestamptz,
  reply         text,
  reply_by      text,
  replied_at    timestamptz
);
CREATE INDEX IF NOT EXISTS task_nudges_day ON task_nudges (branch_name, work_date);
CREATE INDEX IF NOT EXISTS task_nudges_task ON task_nudges (task_id, sent_at DESC);

-- ---------------------------------------------------------------- แจ้งเตือนบนโทรศัพท์ (Web Push)
-- โทรศัพท์แต่ละเครื่องที่พนักงานกด "เปิดการแจ้งเตือน" ใน KinApp · ส่งไม่สำเร็จเพราะเครื่องยกเลิกแล้ว (404/410) = ลบแถวนั้นเอง
CREATE TABLE IF NOT EXISTS push_subs (
  id          text PRIMARY KEY,
  user_id     text NOT NULL REFERENCES staff_users(id) ON DELETE CASCADE,
  endpoint    text NOT NULL UNIQUE,
  p256dh      text NOT NULL,
  auth        text NOT NULL,
  device      text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  last_ok_at  timestamptz
);
COMMENT ON TABLE push_subs IS 'เครื่องที่รับแจ้งเตือนของพนักงาน (Web Push)';
CREATE INDEX IF NOT EXISTS push_subs_user ON push_subs (user_id);

-- ---------------------------------------------------------------- รูปโปรไฟล์ (พนักงาน / ผู้รับบริการ)
-- แยกจากตารางรายชื่อ เพื่อไม่ให้หน้ารายชื่อโหลดรูปทุกคน · รูปย่อ JPEG ไม่เกิน 320px เก็บเป็น data URL
-- kind = staff (id ของ staff_users) | resident (id ของ residents)
CREATE TABLE IF NOT EXISTS profile_photos (
  kind        text NOT NULL,
  ref_id      text NOT NULL,
  photo       text NOT NULL,
  updated_by  text,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, ref_id)
);
COMMENT ON TABLE profile_photos IS 'รูปโปรไฟล์พนักงานและผู้รับบริการ';

-- ---------------------------------------------------------------- เป้ายอดขาย
-- เป้ายอดขายรายเดือนของแต่ละสาขา (ผู้บริหารตั้ง) · วัดผลด้วยรายได้ตามช่วงบริการ (lib/servicePeriod.ts revenueIn)
CREATE TABLE IF NOT EXISTS branch_targets (
  branch_name  text NOT NULL,
  month        text NOT NULL,           -- YYYY-MM
  amount       numeric(14,2) NOT NULL,  -- บาท (รวม VAT)
  updated_by   text,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (branch_name, month)
);
COMMENT ON TABLE branch_targets IS 'เป้ายอดขายรายเดือนของแต่ละสาขา';

-- ---------------------------------------------------------------- ข้อเสนอปรับปรุงตามตำแหน่ง (13 พ.ย. 2569)
-- รับชำระ: เลขอ้างอิงการโอน (เทียบรายการธนาคาร) · card_ref เพิ่มไว้แล้วแต่ไม่ใช้ (13 พ.ย. 2569 ไม่เก็บเลขอนุมัติบัตร)
ALTER TABLE invoice_payments ADD COLUMN IF NOT EXISTS transfer_ref text;
ALTER TABLE invoice_payments ADD COLUMN IF NOT EXISTS card_ref text;
-- คอร์สกายภาพ: รหัสในใบราคา · expires_on เพิ่มไว้แล้วแต่ยังไม่ใช้ (13 พ.ย. 2569 ให้พักเรื่องวันหมดอายุคอร์สไว้ก่อน)
ALTER TABLE physio_courses ADD COLUMN IF NOT EXISTS price_code text;
ALTER TABLE physio_courses ADD COLUMN IF NOT EXISTS expires_on date;
-- ใบเสนอราคา: วันนัดโทรติดตาม และผลการโทรล่าสุด
ALTER TABLE care_assessments ADD COLUMN IF NOT EXISTS follow_up date;
ALTER TABLE care_assessments ADD COLUMN IF NOT EXISTS follow_note text;

-- รายงานเหตุการณ์ไม่พึงประสงค์ (หกล้ม ยาผิด แผลใหม่ สำลัก อื่นๆ) · พยาบาลรายงานจาก KinApp · หัวหน้าพยาบาล/ผู้จัดการรับทราบพร้อมการแก้ไข
CREATE TABLE IF NOT EXISTS incidents (
  id              text PRIMARY KEY,
  resident_id     text REFERENCES residents(id) ON DELETE SET NULL,
  resident_name   text NOT NULL,
  branch_name     text,
  kind            text NOT NULL,
  severity        text NOT NULL,
  detail          text,
  photo           text,
  occurred_at     timestamptz NOT NULL DEFAULT now(),
  reported_by     text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  ack_by          text,
  ack_at          timestamptz,
  action          text,
  family_at       timestamptz,
  family_by       text
);
CREATE INDEX IF NOT EXISTS incidents_branch ON incidents (branch_name, created_at DESC);
CREATE INDEX IF NOT EXISTS incidents_resident ON incidents (resident_id, created_at DESC);
COMMENT ON TABLE incidents IS 'รายงานเหตุการณ์ไม่พึงประสงค์ และการรับทราบของหัวหน้า';

-- บันทึกแผลเป็นลำดับเวลา (รูป + ขนาด) ทุกครั้งที่ทำแผล
CREATE TABLE IF NOT EXISTS wound_logs (
  id            text PRIMARY KEY,
  resident_id   text REFERENCES residents(id) ON DELETE CASCADE,
  resident_name text NOT NULL,
  branch_name   text,
  site          text NOT NULL,
  stage         text,
  length_cm     numeric(5,1),
  width_cm      numeric(5,1),
  photo         text,
  note          text,
  author        text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wound_logs_resident ON wound_logs (resident_id, created_at DESC);
COMMENT ON TABLE wound_logs IS 'บันทึกแผล (รูป ขนาด ระดับ) เรียงตามเวลา';

-- โปรแกรมออกกำลังกายที่บ้าน: เอาออกจากระบบแล้ว 13 พ.ย. 2569 (ไม่ใช้) · ตารางคงไว้ ไม่มีที่ไหนอ่าน/เขียน
CREATE TABLE IF NOT EXISTS home_programs (
  id            text PRIMARY KEY,
  resident_id   text REFERENCES residents(id) ON DELETE CASCADE,
  resident_name text NOT NULL,
  branch_name   text,
  items         jsonb NOT NULL DEFAULT '[]',
  active        boolean NOT NULL DEFAULT true,
  created_by    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS home_programs_resident ON home_programs (resident_id, active);
CREATE TABLE IF NOT EXISTS home_program_logs (
  program_id  text NOT NULL REFERENCES home_programs(id) ON DELETE CASCADE,
  item_idx    int NOT NULL,
  done_date   date NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (program_id, item_idx, done_date)
);
COMMENT ON TABLE home_programs IS 'โปรแกรมออกกำลังกายที่บ้านของผู้รับบริการ';

-- คนรอเข้าพัก (ห้องเต็ม) ต่อจากใบเสนอราคา
CREATE TABLE IF NOT EXISTS waitlist (
  id          text PRIMARY KEY,
  branch_name text NOT NULL,
  name        text NOT NULL,
  phone       text,
  room_type   text,
  quote_no    text,
  note        text,
  status      text NOT NULL DEFAULT 'รอ',
  created_by  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  done_at     timestamptz
);
CREATE INDEX IF NOT EXISTS waitlist_branch ON waitlist (branch_name, status, created_at);
COMMENT ON TABLE waitlist IS 'คนรอเข้าพัก เรียงตามลำดับที่ขอ';

-- บัญชี/ช่องทางรับเงินของบริษัท: ตอนรับชำระแคชเชียร์เลือกว่าเงินโอนเข้าบัญชีไหน / รูดบัตรเครื่องไหน (17 พ.ย. 2569)
--  kind: transfer = บัญชีธนาคารรับโอน · card = เครื่องรูดบัตร EDC / ช่องทางบัตร · branch_name 'ทุกสาขา' = ใช้ได้ทุกสาขา
--  แคชเชียร์ ผู้จัดการ ผู้บริหาร (สิทธิ์ใบแจ้งหนี้และใบเสร็จ) เพิ่ม/แก้/ปิดใช้ได้ · ไม่ลบ (ปิดใช้แทน)
CREATE TABLE IF NOT EXISTS pay_accounts (
  id          text PRIMARY KEY,
  branch_name text NOT NULL DEFAULT 'ทุกสาขา',
  kind        text NOT NULL,
  name        text NOT NULL,
  detail      text,
  active      boolean NOT NULL DEFAULT true,
  sort_order  double precision NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE pay_accounts IS 'บัญชีธนาคาร/เครื่องรูดบัตรของบริษัท ที่แคชเชียร์เลือกตอนรับชำระ';
INSERT INTO pay_accounts (id, branch_name, kind, name, detail, sort_order) VALUES
  ('pa-kbank', 'ทุกสาขา', 'transfer', 'กสิกรไทย', '047-1-4-7576-9', 1),
  ('pa-scb', 'ทุกสาขา', 'transfer', 'ไทยพาณิชย์', NULL, 2),
  ('pa-edc', 'ทุกสาขา', 'card', 'เครื่องรูดบัตร EDC', NULL, 3),
  ('pa-card', 'ทุกสาขา', 'card', 'บัตรเครดิต (ลิงก์ชำระเงิน)', NULL, 4)
ON CONFLICT (id) DO NOTHING;
-- ชุดข้อมูลผ่าน /api/data ต้องมี updated_at (sort_order ระบบใส่เองตอนเพิ่ม)
ALTER TABLE pay_accounts ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
-- sort_order แบบเดียวกับตารางอื่นที่บันทึกผ่าน /api/data (ระบบใส่เวลาเป็นมิลลิวินาที เกินขนาด int)
ALTER TABLE pay_accounts ALTER COLUMN sort_order TYPE double precision;
-- รับชำระแต่ละงวด: เงินโอนเข้าบัญชีไหน / รูดบัตรเครื่องไหน (เก็บชื่อตอนรับเงิน แก้ชื่อบัญชีภายหลังไม่กระทบประวัติ)
ALTER TABLE invoice_payments ADD COLUMN IF NOT EXISTS transfer_account text;
ALTER TABLE invoice_payments ADD COLUMN IF NOT EXISTS card_account text;
-- แยกรูดบัตร EDC ออกจากบัตรเครดิต: edc = ส่วนของยอดบัตร (credit) ที่รูดผ่านเครื่อง EDC · credit ยังเป็นยอดบัตรทั้งหมด (รายงานเดิมไม่เปลี่ยน)
ALTER TABLE invoice_payments ADD COLUMN IF NOT EXISTS edc numeric(12,2) NOT NULL DEFAULT 0;
ALTER TABLE invoice_payments ADD COLUMN IF NOT EXISTS edc_account text;
-- ประเภทบัญชีรับเงินเพิ่ม edc (เครื่องรูดบัตร) · ตัวอย่างเลขบัญชี/เครื่อง (จำลอง รอเลขจริง)
UPDATE pay_accounts SET kind = 'edc', name = 'EDC กสิกรไทย', detail = 'TID 70418823' WHERE id = 'pa-edc' AND kind = 'card';
UPDATE pay_accounts SET detail = '408-2-61534-7' WHERE id = 'pa-scb' AND detail IS NULL;
INSERT INTO pay_accounts (id, branch_name, kind, name, detail, sort_order) VALUES
  ('pa-bbl', 'ทุกสาขา', 'transfer', 'กรุงเทพ', '215-0-84426-3', 5),
  ('pa-ktb', 'ทุกสาขา', 'transfer', 'กรุงไทย', '982-6-03157-1', 6),
  ('pa-edc-scb', 'ทุกสาขา', 'edc', 'EDC ไทยพาณิชย์', 'TID 51263094', 7)
ON CONFLICT (id) DO NOTHING;

-- หมวดย่อยของใบราคา (ผู้จัดการ/ผู้บริหารเพิ่ม เปลี่ยนชื่อ ปิดใช้ได้ · 17 พ.ย. 2569) · start = เลขเริ่มของช่วงรหัส (NS + 50 = NS-5x)
--  ตั้งต้นจาก CATS ใน lib/priceList.ts ตอนเปิดหน้าใบราคาครั้งแรก (/api/prices) · price_items.sub เก็บเป็นชื่อหมวดย่อย (เปลี่ยนชื่อ = อัปเดตรายการตาม)
CREATE TABLE IF NOT EXISTS price_subs (
  id          text PRIMARY KEY,
  cat         text NOT NULL,
  name        text NOT NULL,
  start_no    int NOT NULL,
  active      boolean NOT NULL DEFAULT true,
  updated_by  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cat, start_no),
  UNIQUE (cat, name)
);
COMMENT ON TABLE price_subs IS 'หมวดย่อยของใบราคา และช่วงรหัสของแต่ละหมวดย่อย';

-- ชุดตัวเลือกที่ผู้ใช้แก้เองได้ (lib/optionLists.ts) · grp = หน้าเจ้าของ (contracts/billing/tasks/physio) · list_key = ชื่อชุด
--  ตั้งต้นจากค่าเดิมในโค้ดตอนเปิดหน้าครั้งแรก (id = <list_key>-<ลำดับ>) · ปิดใช้แทนการลบ (ข้อมูลเก่าที่เคยเลือกยังอยู่)
CREATE TABLE IF NOT EXISTS option_lists (
  id          text PRIMARY KEY,
  grp         text NOT NULL,
  list_key    text NOT NULL,
  value       text NOT NULL,
  active      boolean NOT NULL DEFAULT true,
  sort_order  double precision NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS option_lists_grp ON option_lists (grp, list_key);
COMMENT ON TABLE option_lists IS 'ชุดตัวเลือกในฟอร์มที่ผู้ใช้เพิ่ม/แก้/ปิดใช้ได้';

-- ฝ่าย (BU) สำหรับรายงาน "รายได้ตามบริษัทและฝ่าย" (18 พ.ย. 2569) · cats = หมวดในใบราคาที่เป็นของฝ่ายนี้ (RM ห้อง · MD ค่าบริการทางการแพทย์ · NS · CR · EQ · PT · OT)
--  company = บริษัทที่เป็นรายได้ (ว่าง = บริษัทของสาขาที่ออกใบ) · ใช้เป็นรายงานภายใน ไม่กระทบเอกสารลูกค้า · ผู้บริหารแก้ได้ที่หน้าตั้งค่า
CREATE TABLE IF NOT EXISTS bu_divisions (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  cats        text[] NOT NULL DEFAULT '{}',
  company     text,
  active      boolean NOT NULL DEFAULT true,
  sort_order  double precision NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE bu_divisions IS 'ฝ่าย (BU): หมวดในใบราคาไหนเป็นของฝ่ายไหน และเป็นรายได้ของบริษัทไหน';

-- เลขที่ใบเสร็จ / ใบกำกับภาษีของแต่ละงวดรับเงิน (18 พ.ย. 2569): <ตัวหน้าบริษัท>-RC + ปีเดือนวันที่รับเงิน (พ.ศ.) + ลำดับของวัน 4 หลัก
--  KN<รหัสสาขา>-RC… ทุกบริษัท (lib/billCodes · ก่อน 23 ธ.ค. 2569 ทีทรีฯ = KN-RC… คิน ออริจิ้นฯ = KO-RC…) · งวดก่อนหน้านี้ว่าง = ใช้เลขเดิม (เลขใบแจ้งหนี้ หรือ เลขใบ-งวด) ไม่เปลี่ยนย้อนหลัง
--  มัดจำค่าห้องตอนจอง (23 ธ.ค. 2569) = KN<รหัสสาขา>-DPRC… นับลำดับแยกจาก RC · ใบแจ้งหนี้มัดจำ = KN<รหัสสาขา>-DPIV…
ALTER TABLE invoice_payments ADD COLUMN IF NOT EXISTS receipt_no text;
CREATE UNIQUE INDEX IF NOT EXISTS invoice_payments_receipt_no ON invoice_payments (receipt_no) WHERE receipt_no IS NOT NULL;

-- เวลากะของสาขา (25 พ.ย. 2569 · 26 พ.ย. ตั้งเองได้อิสระ): 2 กะต่อกันครบ 24 ชม. · day_min = นาทีที่เริ่มกะเช้า · night_min = นาทีที่เริ่มกะดึก (นับจากเที่ยงคืน)
--  กะเช้า = day → night (วันเดียวกัน) · กะดึก = night → day ของวันถัดไป · ไม่มีแถว = 07:00 / 19:00 (lib/shifts)
--  ผู้จัดการสาขาตั้งได้ที่หน้าตารางเวร (/api/roster op shift_start) · ใช้ทั้งเช็คชื่อมาสาย KPI รอบวัดสัญญาณชีพ งานประจำวัน KinApp
--  แยกตารางจาก branches (หน้าข้อมูลสาขาบันทึกแบบแทนที่ทั้งแถว ค่าจะหาย)
CREATE TABLE IF NOT EXISTS branch_shifts (
  branch_name text PRIMARY KEY,
  day_min     smallint NOT NULL,
  night_min   smallint NOT NULL,
  updated_by  text,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- นัดหมาย: การเดินทาง (เดินทางเอง / รถพยาบาลของศูนย์ …) และสถานที่ที่ไป (25 พ.ย. 2569)
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS travel text;
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS place text;

-- ช่วงเวลาทำงาน (25 พ.ย. 2569): งานมีเวลาเริ่ม (scheduled_time) ถึงเวลาสิ้นสุด (end_time) เช่น อาหารเช้า 07:00–08:00
--  มี end_time = เลยเวลาเมื่อเลยเวลาสิ้นสุด · ไม่มี = เลยเวลาเมื่อเลยเวลาเริ่ม 30 นาที (แบบเดิม) · งานประจำเก็บช่วงเวลาไว้สร้างทุกวัน
ALTER TABLE daily_tasks ADD COLUMN IF NOT EXISTS end_time time;
ALTER TABLE care_routines ADD COLUMN IF NOT EXISTS end_time text;

-- รายการงาน (26 พ.ย. 2569): เวลาแนะนำ ("07:00–08:00, 12:00–13:00") และทำเมื่อไร ("ทุกวัน" / "ครั้งเดียว" / "จ. พ. ศ.") · ใช้เติมให้ตอนมอบหมายงาน
ALTER TABLE master_tasks ADD COLUMN IF NOT EXISTS suggest_times text;
ALTER TABLE master_tasks ADD COLUMN IF NOT EXISTS repeat_rule text;
-- งานของสาขาที่แก้จากงานส่วนกลาง: replaces_code = รหัสงานส่วนกลางที่แทน · สาขานั้นเห็นงานของตัวเองแทนงานส่วนกลาง (ลบงานของสาขา = กลับไปใช้ของส่วนกลาง)
ALTER TABLE master_tasks ADD COLUMN IF NOT EXISTS replaces_code text;
-- งานส่วนกลาง: คำแนะนำเพิ่มเติม (พนักงานเห็นใน KinApp ตอนส่งงาน)
ALTER TABLE facility_tasks ADD COLUMN IF NOT EXISTS instruction text;
-- งานประจำทำเฉพาะบางวัน: days = วันในสัปดาห์ ISO คั่นด้วย , (1 = จันทร์ … 7 = อาทิตย์) · NULL = ทุกวัน
ALTER TABLE care_routines ADD COLUMN IF NOT EXISTS days text;

-- ราคาของสาขา (26 พ.ย. 2569): ผู้จัดการสาขาตั้งราคาของสาขาตัวเอง · ไม่มีแถว = ใช้ราคากลาง (price_items)
--  rates = ราคาตามลำดับราคาของรายการกลาง (หน่วยต้องตรงกัน) · next = ราคาที่ตั้งล่วงหน้า
CREATE TABLE IF NOT EXISTS price_branch (
  item_id     text NOT NULL REFERENCES price_items(id) ON DELETE CASCADE,
  branch_name text NOT NULL,
  rates       jsonb NOT NULL,
  updated_by  text,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (item_id, branch_name)
);
-- ปิด/เปิดใช้เฉพาะสาขา (null = ตามราคากลาง)
ALTER TABLE price_branch ADD COLUMN IF NOT EXISTS active boolean;
-- รายการเฉพาะสาขา (null = ทุกสาขา)
ALTER TABLE price_items ADD COLUMN IF NOT EXISTS branch_name text;

-- นักกายภาพไม่ว่าง (26 พ.ย. 2569): ลา / ป่วย / ประชุม · start_min/end_min ว่าง = ทั้งวัน · ใช้ในตารางว่าง หน้าต่างวางนัด และเตือนนัดทับ
CREATE TABLE IF NOT EXISTS physio_blocks (
  id             text PRIMARY KEY,
  therapist_id   text NOT NULL,
  therapist_name text,
  branch_name    text,
  date           date NOT NULL,
  start_min      int,
  end_min        int,
  reason         text,
  created_by     text,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS physio_blocks_date ON physio_blocks (date, therapist_id);

-- เวลางานนักกายภาพรายคน (26 พ.ย. 2569): ไม่มีแถว = 08:00–19:00 ทุกวัน · days = วันที่เข้างาน (0 = อาทิตย์ … 6 = เสาร์ · ว่าง = ทุกวัน)
CREATE TABLE IF NOT EXISTS physio_hours (
  therapist_id text PRIMARY KEY,
  start_min    int NOT NULL,
  end_min      int NOT NULL,
  days         int[],
  updated_by   text,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

-- เวชภัณฑ์ของผู้ป่วย (ญาตินำมา · 30 พ.ย. 2569): แยกจากคลังสาขา ไม่เรียกเก็บเงิน · รับเข้า / เบิกใช้ / ตรวจนับ มีประวัติทุกครั้ง
CREATE TABLE IF NOT EXISTS resident_supplies (
  id            text PRIMARY KEY,
  branch_name   text,
  resident_id   text REFERENCES residents(id) ON DELETE CASCADE,
  resident_name text,
  name          text NOT NULL,
  unit          text,
  stock         numeric(10,2) NOT NULL DEFAULT 0,
  note          text,
  created_by    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS resident_supplies_res ON resident_supplies (resident_id);
COMMENT ON TABLE resident_supplies IS 'เวชภัณฑ์ของผู้ป่วยที่ญาตินำมา (ไม่คิดเงิน)';
-- kind: รับเข้า (qty บวก) · เบิกใช้ (qty = จำนวนที่ใช้) · ตรวจนับ (qty = ส่วนต่าง นับจริง − ในระบบ) · stock_after = คงเหลือหลังทำรายการ
CREATE TABLE IF NOT EXISTS resident_supply_moves (
  id            text PRIMARY KEY,
  supply_id     text REFERENCES resident_supplies(id) ON DELETE CASCADE,
  branch_name   text,
  resident_id   text,
  resident_name text,
  name          text,
  unit          text,
  kind          text NOT NULL,
  qty           numeric(10,2) NOT NULL,
  stock_after   numeric(10,2),
  note          text,
  by_name       text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS resident_supply_moves_res ON resident_supply_moves (resident_id, created_at DESC);

-- สิทธิ์ตามตำแหน่ง (2 ธ.ค. 2569): ตั้งค่าเริ่มต้นของแต่ละตำแหน่งที่หน้า "ทีมและสิทธิ์การใช้งาน" (/api/roleperms)
--  branch_name = "" ทุกสาขา (ผู้บริหารองค์กรตั้ง) · ชื่อสาขา = เฉพาะสาขานั้น (ผู้จัดการสาขาตั้ง ทับค่าทุกสาขา)
--  ลำดับที่ใช้: ค่าของสาขา → ค่าทุกสาขา → ค่าในโค้ด (ROLE_PERMS) · ผู้บริหารองค์กรได้ทุกสิทธิ์เสมอ (ไม่มีแถว)
--  คนที่ติ๊กสิทธิ์รายคนไว้ (staff_users.permissions) ไม่เปลี่ยนตาม
CREATE TABLE IF NOT EXISTS role_perms (
  role        text NOT NULL,
  branch_name text NOT NULL DEFAULT '',
  perms       text[] NOT NULL,
  updated_by  text,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role, branch_name)
);
COMMENT ON TABLE role_perms IS 'ค่าเริ่มต้นสิทธิ์ของแต่ละตำแหน่ง (ทับค่าในโค้ด)';

-- ======================================================================
-- KIN Account (แอปบัญชี /account · 2 ธ.ค. 2569) · แยกบริษัทด้วยรหัส KN / KO (lib/account companyOfLegal)
--  ผังบัญชีและกฎการลงบัญชีแก้ได้ในแอป (เมนู 1) · ทุกหน้าอ่านจากตารางเหล่านี้
--  รายการบัญชี (acc_journals/acc_lines) แก้หรือลบไม่ได้ · ผิดให้กลับรายการ (reversed_by) · งวดที่ปิดแล้วลงไม่ได้
-- ======================================================================
CREATE TABLE IF NOT EXISTS acc_accounts (
  company     text NOT NULL,
  code        text NOT NULL,
  name        text NOT NULL,
  type        text NOT NULL,            -- A สินทรัพย์ · L หนี้สิน · Q ส่วนของเจ้าของ · R รายได้ · X ค่าใช้จ่าย
  active      boolean NOT NULL DEFAULT true,
  note        text,
  updated_by  text,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company, code)
);
CREATE TABLE IF NOT EXISTS acc_settings (
  company     text NOT NULL,
  key         text NOT NULL,            -- rules = กฎการลงบัญชี (lib/account Rules)
  value       jsonb NOT NULL,
  updated_by  text,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company, key)
);
CREATE TABLE IF NOT EXISTS acc_periods (
  company     text NOT NULL,
  period      text NOT NULL,            -- YYYY-MM
  locked      boolean NOT NULL DEFAULT false,
  locked_by   text,
  locked_at   timestamptz,
  PRIMARY KEY (company, period)
);
CREATE TABLE IF NOT EXISTS acc_journals (
  id           text PRIMARY KEY,
  company      text NOT NULL,
  no           text NOT NULL,           -- JV6911-0001 (ต่อบริษัท ต่อเดือน)
  doc_date     date NOT NULL,
  branch_name  text,
  src          text NOT NULL,           -- inv pay cn refund bill billpay req dep bank jv open rev
  src_id       text,                    -- เอกสารต้นทาง (กันลงซ้ำ)
  ref          text,                    -- เลขที่เอกสารที่แสดง
  descr        text,
  meta         jsonb,
  reversed_by  text,
  created_by   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company, no)
);
CREATE UNIQUE INDEX IF NOT EXISTS acc_journals_src ON acc_journals (src, src_id) WHERE src_id IS NOT NULL AND reversed_by IS NULL;
CREATE INDEX IF NOT EXISTS acc_journals_date ON acc_journals (company, doc_date);
CREATE TABLE IF NOT EXISTS acc_lines (
  id          text PRIMARY KEY,
  journal_id  text NOT NULL REFERENCES acc_journals(id) ON DELETE CASCADE,
  line        integer NOT NULL,
  account     text NOT NULL,
  dr          numeric(14,2) NOT NULL DEFAULT 0,
  cr          numeric(14,2) NOT NULL DEFAULT 0,
  memo        text
);
CREATE INDEX IF NOT EXISTS acc_lines_journal ON acc_lines (journal_id);
CREATE INDEX IF NOT EXISTS acc_lines_account ON acc_lines (account);
CREATE TABLE IF NOT EXISTS acc_vendors (
  id          text PRIMARY KEY,
  company     text NOT NULL,
  name        text NOT NULL,
  vtype       text NOT NULL DEFAULT 'นิติบุคคล',   -- นิติบุคคล (ภ.ง.ด.53) · บุคคลธรรมดา (ภ.ง.ด.3)
  tax_id      text,
  tax_branch  text,
  address     text,
  phone       text,
  bank_info   text,
  account     text,                    -- บัญชีค่าใช้จ่ายที่ใช้บ่อย
  wht_rate    numeric(5,2) NOT NULL DEFAULT 0,
  credit_days integer NOT NULL DEFAULT 30,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS acc_bills (
  id           text PRIMARY KEY,
  company      text NOT NULL,
  branch_name  text,
  no           text NOT NULL,           -- BL6911-0001
  doc_date     date NOT NULL,
  due_date     date NOT NULL,
  vendor_id    text,
  vendor_name  text NOT NULL,
  vtype        text NOT NULL,
  ref          text,                    -- เลขที่ใบกำกับ / บิลของผู้ขาย
  lines        jsonb NOT NULL,          -- [{ desc, account, amount }]
  vat_rate     numeric(5,2) NOT NULL DEFAULT 0,
  sub          numeric(14,2) NOT NULL,
  vat          numeric(14,2) NOT NULL DEFAULT 0,
  total        numeric(14,2) NOT NULL,
  wht_rate     numeric(5,2) NOT NULL DEFAULT 0,
  wht          numeric(14,2) NOT NULL DEFAULT 0,
  status       text NOT NULL DEFAULT 'ค้างจ่าย',   -- ค้างจ่าย · จ่ายแล้ว · ยกเลิก
  pay_date     date,
  pay_account  text,
  pv_no        text,
  note         text,
  created_by   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company, no)
);
CREATE TABLE IF NOT EXISTS acc_requests (
  id           text PRIMARY KEY,
  company      text NOT NULL,
  branch_name  text,
  no           text NOT NULL,
  req_date     date NOT NULL,
  by_name      text NOT NULL,
  descr        text NOT NULL,
  account      text NOT NULL,
  amount       numeric(14,2) NOT NULL,
  status       text NOT NULL DEFAULT 'รออนุมัติ',  -- รออนุมัติ · อนุมัติแล้ว · จ่ายแล้ว · ไม่อนุมัติ
  approver     text,
  decided_at   timestamptz,
  reason       text,
  pay_date     date,
  pay_account  text,
  created_by   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company, no)
);
CREATE TABLE IF NOT EXISTS acc_assets (
  id           text PRIMARY KEY,
  company      text NOT NULL,
  code         text NOT NULL,
  name         text NOT NULL,
  branch_name  text,
  acquire_date date NOT NULL,
  cost         numeric(14,2) NOT NULL,
  salvage      numeric(14,2) NOT NULL DEFAULT 1,
  life_months  integer NOT NULL,
  account      text NOT NULL DEFAULT '1210',
  status       text NOT NULL DEFAULT 'ใช้งาน',     -- ใช้งาน · ตัดจำหน่าย
  created_by   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company, code)
);
CREATE TABLE IF NOT EXISTS acc_bank_lines (
  id          text PRIMARY KEY,
  company     text NOT NULL,
  account     text NOT NULL,
  stmt_date   date NOT NULL,
  descr       text,
  amount      numeric(14,2) NOT NULL,   -- เงินเข้า + · เงินออก −
  line_id     text,                     -- จับคู่กับ acc_lines.id
  created_by  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS acc_bank_lines_acc ON acc_bank_lines (company, account, stmt_date);

-- ผลตรวจรายบุคคล (9 ธ.ค. 2569): การรับรู้ความจำ TMSE · ผลแลป · X-ray · แต่ละครั้งมีวันที่ หัวข้อ คะแนน (TMSE) รูปหลายรูป และบันทึก
CREATE TABLE IF NOT EXISTS resident_records (
  id            text PRIMARY KEY,
  resident_id   text REFERENCES residents(id) ON DELETE CASCADE,
  resident_name text NOT NULL,
  branch_name   text,
  kind          text NOT NULL,            -- tmse | lab | xray
  rec_date      date,
  title         text,
  score         int,
  photos        text,                     -- JSON array: "blob:<path>" หรือ data URL
  note          text,
  author        text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS resident_records_res ON resident_records (resident_id, kind, rec_date DESC);
-- ADL ของพยาบาล (11 ธ.ค. 2569): รายข้อ Barthel / MORSE {barthel:{a:[…],total}, morse:{…}} · ชนิดอื่นไม่ใช้
ALTER TABLE resident_records ADD COLUMN IF NOT EXISTS data jsonb;
COMMENT ON TABLE resident_records IS 'ผลตรวจรายบุคคล: TMSE ผลแลป X-ray ADL (รูปและบันทึก)';

-- สรุปรายสัปดาห์จาก AI ต่อผู้รับบริการ (จันทร์–อาทิตย์ · 1 แถวต่อคนต่อสัปดาห์ · สร้างใหม่ทับของเดิม)
--  summary = ผลแบบมีโครงสร้าง (ภาพรวม ด้านพยาบาล ด้านทีมฟื้นฟู สิ่งที่ต้องติดตาม) · sources = จำนวนบันทึกแต่ละชนิดที่ใช้สรุป
CREATE TABLE IF NOT EXISTS resident_week_summaries (
  resident_id   text NOT NULL REFERENCES residents(id) ON DELETE CASCADE,
  week_start    date NOT NULL,
  branch_name   text,
  summary       jsonb NOT NULL,
  sources       jsonb NOT NULL DEFAULT '{}'::jsonb,
  model         text,
  made_by       text,
  made_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (resident_id, week_start)
);
COMMENT ON TABLE resident_week_summaries IS 'สรุปรายสัปดาห์จาก AI (พยาบาล + ทีมฟื้นฟู) ต่อผู้รับบริการ';

-- แบบประเมินทีมฟื้นฟูรายเดือน (กายภาพบำบัด PT · กิจกรรมบำบัด OT) · ครั้งแรก = Pre-test · เดือนละครั้ง = Post-test
--  scores = { barthel: 20, morse: 15, berg: 30, tug: 25.4, ... } ตาม lib/rehabEval · ไม่ได้ประเมินข้อไหน = ไม่มี key
CREATE TABLE IF NOT EXISTS rehab_evals (
  id            text PRIMARY KEY,
  resident_id   text REFERENCES residents(id) ON DELETE CASCADE,
  resident_name text NOT NULL,
  branch_name   text,
  disc          text NOT NULL,            -- PT | OT
  eval_date     date NOT NULL,
  scores        jsonb NOT NULL DEFAULT '{}'::jsonb,
  note          text,
  author        text,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rehab_evals_res ON rehab_evals (resident_id, disc, eval_date);
COMMENT ON TABLE rehab_evals IS 'แบบประเมินทีมฟื้นฟูรายเดือน (PT/OT) Pre-test และ Post-test';

-- ตารางทีมฟื้นฟูจาก Google Sheet (24 ธ.ค. 2569 · lib/rehabSheet) · ทางเดียว ชีต → ระบบ
--  rehab_sheets      = การเชื่อมของแต่ละสาขา · key_hash = sha256 ของรหัสที่สคริปต์ในชีตใช้ส่งข้อมูล (ไม่เก็บรหัสจริง)
--  rehab_sheet_days  = ตารางที่อ่านแล้วของแต่ละวัน (SheetDay) · วันที่มีในนี้ใช้แทนแผนในคอร์สตอนแสดง
--  rehab_sheet_names = ที่หัวหน้าจับคู่ไว้ · ref ว่าง = ไม่ต้องดึง/ไม่อยู่ในระบบ
CREATE TABLE IF NOT EXISTS rehab_sheets (
  branch      text PRIMARY KEY,
  key_hash    text NOT NULL UNIQUE,
  key_hint    text,
  is_on       boolean NOT NULL DEFAULT true,
  since       date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Bangkok')::date,
  sheet_url   text,
  last_at     timestamptz,
  last_tab    text,
  log         jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS rehab_sheet_days (
  branch      text NOT NULL REFERENCES rehab_sheets(branch) ON DELETE CASCADE,
  day         date NOT NULL,
  gid         text NOT NULL,
  data        jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (branch, day)
);
CREATE TABLE IF NOT EXISTS rehab_sheet_names (
  branch      text NOT NULL REFERENCES rehab_sheets(branch) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('staff', 'resident', 'course')),
  name        text NOT NULL,
  ref         text,
  made_by     text,
  made_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (branch, kind, name)
);
COMMENT ON TABLE rehab_sheets IS 'การเชื่อมตารางทีมฟื้นฟูกับ Google Sheet ต่อสาขา';
COMMENT ON TABLE rehab_sheet_days IS 'ตารางทีมฟื้นฟูรายวันที่อ่านจาก Google Sheet';
COMMENT ON TABLE rehab_sheet_names IS 'จับคู่ชื่อใน Google Sheet กับบัญชี ผู้รับบริการ และคอร์ส';
