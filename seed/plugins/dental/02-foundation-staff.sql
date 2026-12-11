-- Dental plugin: demo dental staff (foundation DB, `staff`). Staff records only:
-- no login accounts. Their working hours are core staff schedules in
-- 11-core-clinical-master.sql (same UUIDv5 ids). Core staff search knows only
-- the generic staff types, so dentists are `physician`, the hygienist
-- `technician` and the dental assistants `nurse`; the qualification says which.
-- Names, phone numbers and licence numbers are fictitious. Idempotent.

WITH ns AS (
  SELECT '6ba7b811-9dad-11d1-80b4-00c04fd430c8'::uuid AS dns
)
INSERT INTO staff (
  id, tenant_id, prefix, first_name, last_name, middle_name, date_of_birth, gender, nationality,
  phone_number, email, employee_id, staff_type, license_number, license_expiry,
  qualification, languages, display_name, status, created_at, updated_at
) VALUES
(uuid_generate_v5((SELECT dns FROM ns), 'staff:DENTIST:ANIL_MENON'), '11111111-1111-1111-1111-111111111111', 'Dr', 'Anil', 'Menon', NULL, DATE '1983-05-04', 'male', 'India', '+971520000101', 'anil.menon@demo.example', 'DEN001', 'physician', 'DEMO-DEN-001', DATE '2028-12-31', 'BDS', ARRAY['English','Malayalam','Hindi'], 'Dr Anil Menon', 'active', NOW(), NOW()),
(uuid_generate_v5((SELECT dns FROM ns), 'staff:DENTIST:SARA_HADDAD'), '11111111-1111-1111-1111-111111111111', 'Dr', 'Sara', 'Haddad', NULL, DATE '1987-10-19', 'female', 'Jordan', '+971520000102', 'sara.haddad@demo.example', 'DEN002', 'physician', 'DEMO-DEN-002', DATE '2028-06-30', 'BDS', ARRAY['Arabic','English'], 'Dr Sara Haddad', 'active', NOW(), NOW()),
(uuid_generate_v5((SELECT dns FROM ns), 'staff:DENTIST:ROHAN_PILLAI'), '11111111-1111-1111-1111-111111111111', 'Dr', 'Rohan', 'Pillai', NULL, DATE '1979-02-11', 'male', 'India', '+971520000103', 'rohan.pillai@demo.example', 'DEN003', 'physician', 'DEMO-DEN-003', DATE '2028-03-31', 'MDS (Endodontics)', ARRAY['English','Malayalam'], 'Dr Rohan Pillai', 'active', NOW(), NOW()),
(uuid_generate_v5((SELECT dns FROM ns), 'staff:HYGIENIST:MEERA_NAIR'), '11111111-1111-1111-1111-111111111111', NULL, 'Meera', 'Nair', NULL, DATE '1992-07-23', 'female', 'India', '+971520000104', 'meera.nair@demo.example', 'HYG001', 'technician', 'DEMO-HYG-001', DATE '2027-12-31', 'Dental hygienist', ARRAY['English','Malayalam'], 'Meera Nair', 'active', NOW(), NOW()),
(uuid_generate_v5((SELECT dns FROM ns), 'staff:DENTAL_ASSISTANT:JOSEPH_THOMAS'), '11111111-1111-1111-1111-111111111111', NULL, 'Joseph', 'Thomas', NULL, DATE '1994-01-30', 'male', 'India', '+971520000105', NULL, 'DAS001', 'nurse', NULL, NULL, 'Dental assistant', ARRAY['English','Malayalam'], 'Joseph Thomas', 'active', NOW(), NOW()),
(uuid_generate_v5((SELECT dns FROM ns), 'staff:DENTAL_ASSISTANT:FATMA_KHALIL'), '11111111-1111-1111-1111-111111111111', NULL, 'Fatma', 'Khalil', NULL, DATE '1996-09-14', 'female', 'Egypt', '+971520000106', NULL, 'DAS002', 'nurse', NULL, NULL, 'Dental assistant', ARRAY['Arabic','English'], 'Fatma Khalil', 'active', NOW(), NOW())
ON CONFLICT (id) DO NOTHING;
