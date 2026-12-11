-- Dental plugin: RCM billing items (zeal_rcm).
--
-- One INTERNAL billing item per billing code of the dental procedure catalogue
-- (seed/plugins/dental/10-catalog.sql; the catalogue's billing_code equals its
-- local D-code), plus D-LABFEE for dental laboratory fees. List prices are INR
-- and match the catalogue, so a charge priced from either agrees. The dental
-- plugin finds these items by code when it posts a charge.
--
-- Not here yet (M7): a dental fee schedule and demo charges/receipts. Without a
-- fee schedule, plan estimates and charges use the list price.
--
-- Idempotent: ON CONFLICT on (tenant_id, billing_code_type, billing_code)
-- refreshes the description, types and price.

BEGIN;

INSERT INTO billing_items
  (id, tenant_id, billing_code, billing_code_type, billing_description, item_type, charge_type, default_unit, list_price,
   is_active, created_at, updated_at)
SELECT gen_random_uuid(), '11111111-1111-1111-1111-111111111111'::uuid, v.code, 'INTERNAL', v.description, v.item_type,
       v.charge_type, 'each', v.price, true, NOW(), NOW()
FROM (VALUES
  ('D-0120', 'Dental: Periodic oral evaluation', 'consult', 'consultation', 300.00),
  ('D-0140', 'Dental: Limited oral evaluation, problem focused', 'consult', 'consultation', 300.00),
  ('D-0150', 'Dental: Comprehensive oral evaluation', 'consult', 'consultation', 500.00),
  ('D-0180', 'Dental: Comprehensive periodontal evaluation', 'consult', 'consultation', 700.00),
  ('D-0210', 'Dental: Intraoral radiographs, complete series', 'imaging', 'radiology', 1500.00),
  ('D-0220', 'Dental: Intraoral periapical radiograph, first film', 'imaging', 'radiology', 200.00),
  ('D-0274', 'Dental: Bitewing radiographs, four films', 'imaging', 'radiology', 600.00),
  ('D-0330', 'Dental: Panoramic radiograph', 'imaging', 'radiology', 800.00),
  ('D-0367', 'Dental: Cone beam CT, both jaws', 'imaging', 'radiology', 4500.00),
  ('D-0470', 'Dental: Diagnostic casts', 'procedure', 'procedure', 1000.00),
  ('D-1110', 'Dental: Prophylaxis (scaling and polishing), adult', 'procedure', 'procedure', 1200.00),
  ('D-1120', 'Dental: Prophylaxis, child', 'procedure', 'procedure', 800.00),
  ('D-1206', 'Dental: Topical fluoride varnish', 'procedure', 'procedure', 500.00),
  ('D-1351', 'Dental: Pit and fissure sealant, per tooth', 'procedure', 'procedure', 600.00),
  ('D-1510', 'Dental: Space maintainer, fixed, unilateral', 'procedure', 'procedure', 3500.00),
  ('D-2140', 'Dental: Amalgam restoration, one surface', 'procedure', 'procedure', 1000.00),
  ('D-2150', 'Dental: Amalgam restoration, two surfaces', 'procedure', 'procedure', 1400.00),
  ('D-2330', 'Dental: Composite restoration, one surface, anterior', 'procedure', 'procedure', 1500.00),
  ('D-2331', 'Dental: Composite restoration, two surfaces, anterior', 'procedure', 'procedure', 2000.00),
  ('D-2391', 'Dental: Composite restoration, one surface, posterior', 'procedure', 'procedure', 1800.00),
  ('D-2392', 'Dental: Composite restoration, two surfaces, posterior', 'procedure', 'procedure', 2400.00),
  ('D-2393', 'Dental: Composite restoration, three surfaces, posterior', 'procedure', 'procedure', 3000.00),
  ('D-2510', 'Dental: Inlay, metallic, one surface', 'procedure', 'procedure', 7000.00),
  ('D-2542', 'Dental: Onlay, metallic, two surfaces', 'procedure', 'procedure', 9000.00),
  ('D-2740', 'Dental: Crown, porcelain/ceramic', 'procedure', 'procedure', 12000.00),
  ('D-2750', 'Dental: Crown, porcelain fused to metal', 'procedure', 'procedure', 8000.00),
  ('D-2790', 'Dental: Crown, full cast metal', 'procedure', 'procedure', 6000.00),
  ('D-2920', 'Dental: Re-cement crown', 'procedure', 'procedure', 800.00),
  ('D-2950', 'Dental: Core build-up, including pins', 'procedure', 'procedure', 2500.00),
  ('D-2954', 'Dental: Prefabricated post and core', 'procedure', 'procedure', 3000.00),
  ('D-2962', 'Dental: Labial veneer, porcelain laminate', 'procedure', 'procedure', 15000.00),
  ('D-3110', 'Dental: Pulp cap, direct', 'procedure', 'procedure', 800.00),
  ('D-3220', 'Dental: Therapeutic pulpotomy', 'procedure', 'procedure', 2000.00),
  ('D-3310', 'Dental: Root canal treatment, anterior', 'procedure', 'procedure', 5000.00),
  ('D-3320', 'Dental: Root canal treatment, premolar', 'procedure', 'procedure', 6000.00),
  ('D-3330', 'Dental: Root canal treatment, molar', 'procedure', 'procedure', 8000.00),
  ('D-3346', 'Dental: Root canal retreatment, anterior', 'procedure', 'procedure', 7000.00),
  ('D-3348', 'Dental: Root canal retreatment, molar', 'procedure', 'procedure', 11000.00),
  ('D-3410', 'Dental: Apicoectomy, anterior', 'procedure', 'procedure', 9000.00),
  ('D-4260', 'Dental: Osseous surgery, per quadrant', 'procedure', 'procedure', 15000.00),
  ('D-4341', 'Dental: Scaling and root planing, four or more teeth per quadrant', 'procedure', 'procedure', 2500.00),
  ('D-4342', 'Dental: Scaling and root planing, one to three teeth per quadrant', 'procedure', 'procedure', 1500.00),
  ('D-4355', 'Dental: Full mouth debridement', 'procedure', 'procedure', 2000.00),
  ('D-4910', 'Dental: Periodontal maintenance', 'procedure', 'procedure', 1500.00),
  ('D-5110', 'Dental: Complete denture, maxillary', 'procedure', 'procedure', 20000.00),
  ('D-5120', 'Dental: Complete denture, mandibular', 'procedure', 'procedure', 20000.00),
  ('D-5213', 'Dental: Partial denture, maxillary, cast metal framework', 'procedure', 'procedure', 18000.00),
  ('D-6010', 'Dental: Endosteal implant placement', 'procedure', 'procedure', 35000.00),
  ('D-6057', 'Dental: Custom implant abutment', 'procedure', 'procedure', 10000.00),
  ('D-6065', 'Dental: Implant-supported porcelain/ceramic crown', 'procedure', 'procedure', 18000.00),
  ('D-6240', 'Dental: Bridge pontic, porcelain fused to metal', 'procedure', 'procedure', 8000.00),
  ('D-6750', 'Dental: Bridge retainer crown, porcelain fused to metal', 'procedure', 'procedure', 8000.00),
  ('D-7140', 'Dental: Extraction, erupted tooth', 'procedure', 'procedure', 1000.00),
  ('D-7210', 'Dental: Surgical extraction, erupted tooth', 'procedure', 'procedure', 3000.00),
  ('D-7240', 'Dental: Removal of impacted tooth, completely bony', 'procedure', 'procedure', 6000.00),
  ('D-7510', 'Dental: Incision and drainage of abscess, intraoral', 'procedure', 'procedure', 1500.00),
  ('D-7953', 'Dental: Bone graft for ridge preservation', 'procedure', 'procedure', 8000.00),
  ('D-8080', 'Dental: Comprehensive orthodontic treatment, adolescent', 'procedure', 'procedure', 60000.00),
  ('D-8670', 'Dental: Periodic orthodontic treatment visit', 'procedure', 'procedure', 1500.00),
  ('D-8680', 'Dental: Orthodontic retention, removal of appliances', 'procedure', 'procedure', 5000.00),
  ('D-9110', 'Dental: Palliative (emergency) treatment of dental pain', 'procedure', 'procedure', 800.00),
  ('D-9230', 'Dental: Inhalation of nitrous oxide', 'procedure', 'procedure', 1500.00),
  ('D-9972', 'Dental: External bleaching, per arch', 'procedure', 'procedure', 6000.00),
  ('D-LABFEE', 'Dental: laboratory fee (crown, bridge, denture work)', 'misc', 'procedure', NULL)
) AS v(code, description, item_type, charge_type, price)
ON CONFLICT (tenant_id, billing_code_type, billing_code) DO UPDATE
  SET billing_description = EXCLUDED.billing_description,
      item_type = EXCLUDED.item_type,
      charge_type = EXCLUDED.charge_type,
      list_price = EXCLUDED.list_price,
      is_active = true,
      updated_at = NOW();

COMMIT;
