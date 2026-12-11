-- Dental plugin: permissions, dental roles and role grants (foundation DB).
-- Generated from plugins/dental/athma-plugin.json; keep the two in step.
-- Idempotent: safe to re-run.

INSERT INTO permissions (id, code, name, description, resource, action, created_at, updated_at) VALUES
  ('00000000-0000-0000-0046-000000000001', 'dental.chart.read', 'Dental: Chart Read', 'Dental: Chart Read', 'dental', 'read', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000002', 'dental.chart.write', 'Dental: Chart Write', 'Dental: Chart Write', 'dental', 'write', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000003', 'dental.perio.read', 'Dental: Perio Read', 'Dental: Perio Read', 'dental', 'read', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000004', 'dental.perio.write', 'Dental: Perio Write', 'Dental: Perio Write', 'dental', 'write', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000005', 'dental.alert.read', 'Dental: Alert Read', 'Dental: Alert Read', 'dental', 'read', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000006', 'dental.alert.write', 'Dental: Alert Write', 'Dental: Alert Write', 'dental', 'write', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000007', 'dental.clinical.read', 'Dental: Clinical Read', 'Dental: Clinical Read', 'dental', 'read', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000008', 'dental.clinical.write', 'Dental: Clinical Write', 'Dental: Clinical Write', 'dental', 'write', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000009', 'dental.plan.read', 'Dental: Plan Read', 'Dental: Plan Read', 'dental', 'read', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000010', 'dental.plan.write', 'Dental: Plan Write', 'Dental: Plan Write', 'dental', 'write', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000011', 'dental.consent.read', 'Dental: Consent Read', 'Dental: Consent Read', 'dental', 'read', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000012', 'dental.consent.write', 'Dental: Consent Write', 'Dental: Consent Write', 'dental', 'write', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000013', 'dental.image.read', 'Dental: Image Read', 'Dental: Image Read', 'dental', 'read', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000014', 'dental.image.write', 'Dental: Image Write', 'Dental: Image Write', 'dental', 'write', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000015', 'dental.lab.read', 'Dental: Lab Read', 'Dental: Lab Read', 'dental', 'read', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000016', 'dental.lab.write', 'Dental: Lab Write', 'Dental: Lab Write', 'dental', 'write', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000017', 'dental.billing.read', 'Dental: Billing Read', 'Dental: Billing Read', 'dental', 'read', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000018', 'dental.billing.write', 'Dental: Billing Write', 'Dental: Billing Write', 'dental', 'write', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000019', 'dental.schedule.read', 'Dental: Schedule Read', 'Dental: Schedule Read', 'dental', 'read', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000020', 'dental.schedule.write', 'Dental: Schedule Write', 'Dental: Schedule Write', 'dental', 'write', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000021', 'dental.board.read', 'Dental: Board Read', 'Dental: Board Read', 'dental', 'read', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000022', 'dental.board.write', 'Dental: Board Write', 'Dental: Board Write', 'dental', 'write', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000023', 'dental.reports.read', 'Dental: Reports Read', 'Dental: Reports Read', 'dental', 'read', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000024', 'dental.reports.write', 'Dental: Reports Write', 'Dental: Reports Write', 'dental', 'write', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000025', 'dental.catalog.read', 'Dental: Catalog Read', 'Dental: Catalog Read', 'dental', 'read', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000026', 'dental.catalog.write', 'Dental: Catalog Write', 'Dental: Catalog Write', 'dental', 'write', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000027', 'dental.procedure.complete', 'Dental: Procedure Complete', 'Dental: Procedure Complete', 'dental', 'complete', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000028', 'dental.plan.approve', 'Dental: Plan Approve', 'Dental: Plan Approve', 'dental', 'approve', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000029', 'dental.plan.present', 'Dental: Plan Present', 'Dental: Plan Present', 'dental', 'present', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000030', 'dental.consent.capture', 'Dental: Consent Capture', 'Dental: Consent Capture', 'dental', 'capture', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000031', 'dental.rx.write', 'Dental: Rx Write', 'Dental: Rx Write', 'dental', 'write', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000032', 'dental.billing.post', 'Dental: Billing Post', 'Dental: Billing Post', 'dental', 'post', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000033', 'dental.schedule.book', 'Dental: Schedule Book', 'Dental: Schedule Book', 'dental', 'book', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000034', 'dental.schedule.manage', 'Dental: Schedule Manage', 'Dental: Schedule Manage', 'dental', 'manage', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000035', 'dental.board.update', 'Dental: Board Update', 'Dental: Board Update', 'dental', 'update', NOW(), NOW()),
  ('00000000-0000-0000-0046-000000000036', 'dental.recall.manage', 'Dental: Recall Manage', 'Dental: Recall Manage', 'dental', 'manage', NOW(), NOW())
ON CONFLICT (code) DO NOTHING;

-- Dental roles for the demo tenant
INSERT INTO roles (id, tenant_id, code, name, description, is_system, created_at, updated_at) VALUES
  ('00000000-0000-0000-0000-000000000201', '11111111-1111-1111-1111-111111111111', 'dentist', 'Dentist', 'General dentist', FALSE, NOW(), NOW()),
  ('00000000-0000-0000-0000-000000000202', '11111111-1111-1111-1111-111111111111', 'dental_specialist', 'Dental Specialist', 'Specialist dentist (endodontist, periodontist, orthodontist, oral surgeon); approves treatment plans', FALSE, NOW(), NOW()),
  ('00000000-0000-0000-0000-000000000203', '11111111-1111-1111-1111-111111111111', 'hygienist', 'Dental Hygienist', 'Dental hygienist', FALSE, NOW(), NOW()),
  ('00000000-0000-0000-0000-000000000204', '11111111-1111-1111-1111-111111111111', 'dental_assistant', 'Dental Assistant', 'Chairside dental assistant', FALSE, NOW(), NOW()),
  ('00000000-0000-0000-0000-000000000205', '11111111-1111-1111-1111-111111111111', 'dental_front_office', 'Dental Front Office', 'Dental reception and treatment coordinator', FALSE, NOW(), NOW())
ON CONFLICT (tenant_id, code) DO NOTHING;

-- Super admin and tenant admin get every dental permission
INSERT INTO role_permissions (id, role_id, permission_id, created_at)
SELECT gen_random_uuid(), r.id, p.id, NOW()
FROM roles r CROSS JOIN permissions p
WHERE r.tenant_id = '11111111-1111-1111-1111-111111111111' AND r.code IN ('super_admin', 'tenant_admin') AND p.code LIKE 'dental.%'
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Dentist: core permissions copied from physician, plus dental permissions
INSERT INTO role_permissions (id, role_id, permission_id, created_at)
SELECT gen_random_uuid(), r.id, rp.permission_id, NOW()
FROM roles r
JOIN roles base ON base.tenant_id = r.tenant_id AND base.code = 'physician'
JOIN role_permissions rp ON rp.role_id = base.id
JOIN permissions p ON p.id = rp.permission_id AND p.code NOT LIKE 'oncology.%'
WHERE r.tenant_id = '11111111-1111-1111-1111-111111111111' AND r.code = 'dentist'
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO role_permissions (id, role_id, permission_id, created_at)
SELECT gen_random_uuid(), r.id, p.id, NOW()
FROM roles r JOIN permissions p ON p.code IN ('dental.alert.read', 'dental.alert.write', 'dental.billing.post', 'dental.billing.read', 'dental.billing.write', 'dental.board.read', 'dental.board.update', 'dental.board.write', 'dental.catalog.read', 'dental.chart.read', 'dental.chart.write', 'dental.clinical.read', 'dental.clinical.write', 'dental.consent.capture', 'dental.consent.read', 'dental.consent.write', 'dental.image.read', 'dental.image.write', 'dental.lab.read', 'dental.lab.write', 'dental.perio.read', 'dental.perio.write', 'dental.plan.present', 'dental.plan.read', 'dental.plan.write', 'dental.procedure.complete', 'dental.recall.manage', 'dental.reports.read', 'dental.reports.write', 'dental.rx.write', 'dental.schedule.book', 'dental.schedule.manage', 'dental.schedule.read', 'dental.schedule.write')
WHERE r.tenant_id = '11111111-1111-1111-1111-111111111111' AND r.code = 'dentist'
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Dental Specialist: core permissions copied from physician, plus dental permissions
INSERT INTO role_permissions (id, role_id, permission_id, created_at)
SELECT gen_random_uuid(), r.id, rp.permission_id, NOW()
FROM roles r
JOIN roles base ON base.tenant_id = r.tenant_id AND base.code = 'physician'
JOIN role_permissions rp ON rp.role_id = base.id
JOIN permissions p ON p.id = rp.permission_id AND p.code NOT LIKE 'oncology.%'
WHERE r.tenant_id = '11111111-1111-1111-1111-111111111111' AND r.code = 'dental_specialist'
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO role_permissions (id, role_id, permission_id, created_at)
SELECT gen_random_uuid(), r.id, p.id, NOW()
FROM roles r JOIN permissions p ON p.code IN ('dental.alert.read', 'dental.alert.write', 'dental.billing.post', 'dental.billing.read', 'dental.billing.write', 'dental.board.read', 'dental.board.update', 'dental.board.write', 'dental.catalog.read', 'dental.chart.read', 'dental.chart.write', 'dental.clinical.read', 'dental.clinical.write', 'dental.consent.capture', 'dental.consent.read', 'dental.consent.write', 'dental.image.read', 'dental.image.write', 'dental.lab.read', 'dental.lab.write', 'dental.perio.read', 'dental.perio.write', 'dental.plan.approve', 'dental.plan.present', 'dental.plan.read', 'dental.plan.write', 'dental.procedure.complete', 'dental.recall.manage', 'dental.reports.read', 'dental.reports.write', 'dental.rx.write', 'dental.schedule.book', 'dental.schedule.manage', 'dental.schedule.read', 'dental.schedule.write')
WHERE r.tenant_id = '11111111-1111-1111-1111-111111111111' AND r.code = 'dental_specialist'
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Dental Hygienist: core permissions copied from nurse, plus dental permissions
INSERT INTO role_permissions (id, role_id, permission_id, created_at)
SELECT gen_random_uuid(), r.id, rp.permission_id, NOW()
FROM roles r
JOIN roles base ON base.tenant_id = r.tenant_id AND base.code = 'nurse'
JOIN role_permissions rp ON rp.role_id = base.id
JOIN permissions p ON p.id = rp.permission_id AND p.code NOT LIKE 'oncology.%'
WHERE r.tenant_id = '11111111-1111-1111-1111-111111111111' AND r.code = 'hygienist'
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO role_permissions (id, role_id, permission_id, created_at)
SELECT gen_random_uuid(), r.id, p.id, NOW()
FROM roles r JOIN permissions p ON p.code IN ('dental.alert.read', 'dental.alert.write', 'dental.board.read', 'dental.board.update', 'dental.catalog.read', 'dental.chart.read', 'dental.chart.write', 'dental.clinical.read', 'dental.clinical.write', 'dental.consent.capture', 'dental.consent.read', 'dental.image.read', 'dental.image.write', 'dental.perio.read', 'dental.perio.write', 'dental.plan.read', 'dental.procedure.complete', 'dental.recall.manage', 'dental.schedule.read')
WHERE r.tenant_id = '11111111-1111-1111-1111-111111111111' AND r.code = 'hygienist'
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Dental Assistant: core permissions copied from nurse, plus dental permissions
INSERT INTO role_permissions (id, role_id, permission_id, created_at)
SELECT gen_random_uuid(), r.id, rp.permission_id, NOW()
FROM roles r
JOIN roles base ON base.tenant_id = r.tenant_id AND base.code = 'nurse'
JOIN role_permissions rp ON rp.role_id = base.id
JOIN permissions p ON p.id = rp.permission_id AND p.code NOT LIKE 'oncology.%'
WHERE r.tenant_id = '11111111-1111-1111-1111-111111111111' AND r.code = 'dental_assistant'
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO role_permissions (id, role_id, permission_id, created_at)
SELECT gen_random_uuid(), r.id, p.id, NOW()
FROM roles r JOIN permissions p ON p.code IN ('dental.alert.read', 'dental.board.read', 'dental.board.update', 'dental.catalog.read', 'dental.chart.read', 'dental.clinical.read', 'dental.consent.capture', 'dental.consent.read', 'dental.image.read', 'dental.image.write', 'dental.lab.read', 'dental.lab.write', 'dental.perio.read', 'dental.perio.write', 'dental.plan.read', 'dental.schedule.read')
WHERE r.tenant_id = '11111111-1111-1111-1111-111111111111' AND r.code = 'dental_assistant'
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Core permissions the dental write path needs. The plugin writes diagnoses and
-- procedure orders through core APIs with the caller's token, so the caller needs
-- the core permission too: hygienists record and complete procedures (nurse has
-- none of these), and "entered in error" on a dental diagnosis deletes the core
-- diagnosis (physician has no diagnosis.delete).
INSERT INTO role_permissions (id, role_id, permission_id, created_at)
SELECT gen_random_uuid(), r.id, p.id, NOW()
FROM roles r JOIN permissions p ON p.code IN ('diagnosis.read', 'diagnosis.create', 'diagnosis.update', 'diagnosis.delete',
  'clinical_order.read', 'clinical_order.create', 'clinical_order.update', 'clinical_order.cancel')
WHERE r.tenant_id = '11111111-1111-1111-1111-111111111111' AND r.code IN ('dentist', 'dental_specialist', 'hygienist')
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Dental consent capture creates a core patient consent (consent.create) and
-- revoking it revokes the core one (consent.update). Every role that has
-- dental.consent.capture gets both.
INSERT INTO role_permissions (id, role_id, permission_id, created_at)
SELECT gen_random_uuid(), r.id, p.id, NOW()
FROM roles r JOIN permissions p ON p.code IN ('consent.read', 'consent.create', 'consent.update')
WHERE r.tenant_id = '11111111-1111-1111-1111-111111111111' AND r.code IN ('dentist', 'dental_specialist', 'hygienist', 'dental_assistant')
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Dental Front Office: core permissions copied from receptionist, plus dental permissions
INSERT INTO role_permissions (id, role_id, permission_id, created_at)
SELECT gen_random_uuid(), r.id, rp.permission_id, NOW()
FROM roles r
JOIN roles base ON base.tenant_id = r.tenant_id AND base.code = 'receptionist'
JOIN role_permissions rp ON rp.role_id = base.id
JOIN permissions p ON p.id = rp.permission_id AND p.code NOT LIKE 'oncology.%'
WHERE r.tenant_id = '11111111-1111-1111-1111-111111111111' AND r.code = 'dental_front_office'
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO role_permissions (id, role_id, permission_id, created_at)
SELECT gen_random_uuid(), r.id, p.id, NOW()
FROM roles r JOIN permissions p ON p.code IN ('dental.alert.read', 'dental.billing.post', 'dental.billing.read', 'dental.board.read', 'dental.board.update', 'dental.catalog.read', 'dental.consent.read', 'dental.lab.read', 'dental.plan.present', 'dental.plan.read', 'dental.recall.manage', 'dental.reports.read', 'dental.schedule.book', 'dental.schedule.manage', 'dental.schedule.read', 'dental.schedule.write')
WHERE r.tenant_id = '11111111-1111-1111-1111-111111111111' AND r.code = 'dental_front_office'
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- Chair scheduling writes core appointments, resource blocks (emergency holds,
-- chair maintenance) and status changes with the caller's token. Dentists and
-- specialists (from physician) also need to reschedule and check in and to
-- remove a hold's block; the front office (from receptionist) creates,
-- approves and removes holds and maintenance blocks.
INSERT INTO role_permissions (id, role_id, permission_id, created_at)
SELECT gen_random_uuid(), r.id, p.id, NOW()
FROM roles r JOIN permissions p ON p.code IN ('appointment.reschedule', 'appointment.checkin', 'schedule.delete')
WHERE r.tenant_id = '11111111-1111-1111-1111-111111111111' AND r.code IN ('dentist', 'dental_specialist')
ON CONFLICT (role_id, permission_id) DO NOTHING;

INSERT INTO role_permissions (id, role_id, permission_id, created_at)
SELECT gen_random_uuid(), r.id, p.id, NOW()
FROM roles r JOIN permissions p ON p.code IN ('schedule.create', 'schedule.update', 'schedule.delete')
WHERE r.tenant_id = '11111111-1111-1111-1111-111111111111' AND r.code = 'dental_front_office'
ON CONFLICT (role_id, permission_id) DO NOTHING;
