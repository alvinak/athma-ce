-- Dental plugin: four dental chairs in the Main Hospital outpatient department
-- (foundation DB, `spaces`). Chairs are ordinary spaces of type `dental_chair`;
-- their working hours are core space schedules (11-core-clinical-master.sql) and
-- their board settings are plugin chair configs (10-catalog.sql), all keyed by
-- the same UUIDv5 ids. Idempotent.

WITH ns AS (
  SELECT '6ba7b811-9dad-11d1-80b4-00c04fd430c8'::uuid AS dns
), refs AS (
  SELECT f.id AS facility_id, d.id AS department_id
  FROM facilities f
  JOIN departments d ON d.facility_id = f.id AND d.code = 'OPD'
  WHERE f.code = 'MAIN-HOSP'
  LIMIT 1
)
INSERT INTO spaces (id, facility_id, department_id, clinic_id, name, space_number, space_type, floor_number, equipment, capacity, is_active, created_at, updated_at)
SELECT uuid_generate_v5((SELECT dns FROM ns), v.key), refs.facility_id, refs.department_id, NULL, v.name, v.number, 'dental_chair', '1',
       v.equipment::jsonb, 1, TRUE, NOW(), NOW()
FROM refs, (VALUES
  ('space:DENTAL:MAIN:01', 'Dental Chair 1', 'DC-01', '["intraoral_camera","rotary_endo","apex_locator"]'),
  ('space:DENTAL:MAIN:02', 'Dental Chair 2', 'DC-02', '["intraoral_camera","ultrasonic_scaler"]'),
  ('space:DENTAL:MAIN:03', 'Dental Chair 3 (Surgery)', 'DC-03', '["surgical_motor","physiodispenser","intraoral_camera"]'),
  ('space:DENTAL:MAIN:04', 'Dental Chair 4 (Hygiene)', 'DC-04', '["ultrasonic_scaler","air_polisher"]')
) AS v(key, name, number, equipment)
ON CONFLICT (id) DO NOTHING;
