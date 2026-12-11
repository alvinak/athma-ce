-- Dental procedure catalogue (plugin_dental.procedure_catalog) for the demo tenant.
-- Local D-xxxx codes. They are NOT CDT codes (CDT is licensed by the ADA); a
-- licensed site can fill external_code. billing_code matches the RCM billing
-- items seeded by 30-rcm-billing.sql. Prices are INR in minor units (paise).
-- Also: patient instruction sheets (en/ar/hi/ml), prescription templates,
-- demo lab vendors and the board settings of the four demo chairs.
-- Idempotent: existing rows are left as they are.

INSERT INTO plugin_dental.procedure_catalog
  (id, tenant_id, code, name, category, tooth_scope, requires_surfaces, resulting_condition, billing_code,
   list_price_minor, currency, prep_minutes, base_minutes, per_tooth_minutes, cleanup_minutes,
   consent_template_code, requires_lab, requires_lot_capture, active, created_at, updated_at)
SELECT gen_random_uuid(), '11111111-1111-1111-1111-111111111111'::uuid, v.code, v.name, v.category, v.scope, v.surfaces, v.result, v.code,
       v.price, 'INR', v.prep, v.base, v.per_tooth, v.cleanup, v.consent, v.lab, v.lot, true, NOW(), NOW()
FROM (VALUES
  ('D-0120', 'Periodic oral evaluation', 'diagnostic', 'mouth', false, NULL, 30000, 0, 15, 0, 5, NULL, false, false),
  ('D-0140', 'Limited oral evaluation, problem focused', 'diagnostic', 'mouth', false, NULL, 30000, 0, 15, 0, 5, NULL, false, false),
  ('D-0150', 'Comprehensive oral evaluation', 'diagnostic', 'mouth', false, NULL, 50000, 0, 30, 0, 5, NULL, false, false),
  ('D-0180', 'Comprehensive periodontal evaluation', 'diagnostic', 'mouth', false, NULL, 70000, 0, 40, 0, 5, NULL, false, false),
  ('D-0210', 'Intraoral radiographs, complete series', 'diagnostic', 'mouth', false, NULL, 150000, 0, 20, 0, 5, NULL, false, false),
  ('D-0220', 'Intraoral periapical radiograph, first film', 'diagnostic', 'tooth', false, NULL, 20000, 0, 5, 0, 0, NULL, false, false),
  ('D-0274', 'Bitewing radiographs, four films', 'diagnostic', 'mouth', false, NULL, 60000, 0, 10, 0, 0, NULL, false, false),
  ('D-0330', 'Panoramic radiograph', 'diagnostic', 'mouth', false, NULL, 80000, 0, 10, 0, 0, NULL, false, false),
  ('D-0367', 'Cone beam CT, both jaws', 'diagnostic', 'mouth', false, NULL, 450000, 0, 20, 0, 5, NULL, false, false),
  ('D-0470', 'Diagnostic casts', 'diagnostic', 'mouth', false, NULL, 100000, 0, 20, 0, 5, NULL, true, false),
  ('D-1110', 'Prophylaxis (scaling and polishing), adult', 'preventive', 'mouth', false, NULL, 120000, 5, 40, 0, 10, NULL, false, false),
  ('D-1120', 'Prophylaxis, child', 'preventive', 'mouth', false, NULL, 80000, 5, 30, 0, 10, NULL, false, false),
  ('D-1206', 'Topical fluoride varnish', 'preventive', 'mouth', false, NULL, 50000, 0, 10, 0, 5, NULL, false, false),
  ('D-1351', 'Pit and fissure sealant, per tooth', 'preventive', 'tooth', false, 'sealant', 60000, 0, 0, 10, 5, NULL, false, false),
  ('D-1510', 'Space maintainer, fixed, unilateral', 'preventive', 'quadrant', false, NULL, 350000, 5, 30, 0, 10, NULL, true, false),
  ('D-2140', 'Amalgam restoration, one surface', 'restorative', 'surface', true, 'restoration_amalgam', 100000, 5, 30, 0, 10, NULL, false, false),
  ('D-2150', 'Amalgam restoration, two surfaces', 'restorative', 'surface', true, 'restoration_amalgam', 140000, 5, 40, 0, 10, NULL, false, false),
  ('D-2330', 'Composite restoration, one surface, anterior', 'restorative', 'surface', true, 'restoration_composite', 150000, 5, 30, 0, 10, NULL, false, false),
  ('D-2331', 'Composite restoration, two surfaces, anterior', 'restorative', 'surface', true, 'restoration_composite', 200000, 5, 40, 0, 10, NULL, false, false),
  ('D-2391', 'Composite restoration, one surface, posterior', 'restorative', 'surface', true, 'restoration_composite', 180000, 5, 35, 0, 10, NULL, false, false),
  ('D-2392', 'Composite restoration, two surfaces, posterior', 'restorative', 'surface', true, 'restoration_composite', 240000, 5, 45, 0, 10, NULL, false, false),
  ('D-2393', 'Composite restoration, three surfaces, posterior', 'restorative', 'surface', true, 'restoration_composite', 300000, 5, 50, 0, 10, NULL, false, false),
  ('D-2510', 'Inlay, metallic, one surface', 'restorative', 'surface', true, 'inlay', 700000, 5, 45, 0, 10, 'DENTAL_CROWN_BRIDGE', true, false),
  ('D-2542', 'Onlay, metallic, two surfaces', 'restorative', 'surface', true, 'onlay', 900000, 5, 60, 0, 10, 'DENTAL_CROWN_BRIDGE', true, false),
  ('D-2740', 'Crown, porcelain/ceramic', 'restorative', 'tooth', false, 'crown', 1200000, 5, 60, 0, 10, 'DENTAL_CROWN_BRIDGE', true, false),
  ('D-2750', 'Crown, porcelain fused to metal', 'restorative', 'tooth', false, 'crown', 800000, 5, 60, 0, 10, 'DENTAL_CROWN_BRIDGE', true, false),
  ('D-2790', 'Crown, full cast metal', 'restorative', 'tooth', false, 'crown', 600000, 5, 60, 0, 10, 'DENTAL_CROWN_BRIDGE', true, false),
  ('D-2920', 'Re-cement crown', 'restorative', 'tooth', false, NULL, 80000, 5, 20, 0, 10, NULL, false, false),
  ('D-2950', 'Core build-up, including pins', 'restorative', 'tooth', false, 'post_core', 250000, 5, 30, 0, 10, NULL, false, false),
  ('D-2954', 'Prefabricated post and core', 'restorative', 'tooth', false, 'post_core', 300000, 5, 40, 0, 10, NULL, false, false),
  ('D-2962', 'Labial veneer, porcelain laminate', 'restorative', 'tooth', false, 'veneer', 1500000, 5, 60, 0, 10, 'DENTAL_CROWN_BRIDGE', true, false),
  ('D-3110', 'Pulp cap, direct', 'endodontic', 'tooth', false, NULL, 80000, 5, 20, 0, 10, NULL, false, false),
  ('D-3220', 'Therapeutic pulpotomy', 'endodontic', 'tooth', false, 'pulpotomy', 200000, 5, 40, 0, 10, 'DENTAL_ENDODONTIC', false, false),
  ('D-3310', 'Root canal treatment, anterior', 'endodontic', 'tooth', false, 'root_canal', 500000, 5, 60, 0, 10, 'DENTAL_ENDODONTIC', false, false),
  ('D-3320', 'Root canal treatment, premolar', 'endodontic', 'tooth', false, 'root_canal', 600000, 5, 75, 0, 10, 'DENTAL_ENDODONTIC', false, false),
  ('D-3330', 'Root canal treatment, molar', 'endodontic', 'tooth', false, 'root_canal', 800000, 5, 90, 0, 10, 'DENTAL_ENDODONTIC', false, false),
  ('D-3346', 'Root canal retreatment, anterior', 'endodontic', 'tooth', false, 'root_canal', 700000, 5, 75, 0, 10, 'DENTAL_ENDODONTIC', false, false),
  ('D-3348', 'Root canal retreatment, molar', 'endodontic', 'tooth', false, 'root_canal', 1100000, 5, 105, 0, 10, 'DENTAL_ENDODONTIC', false, false),
  ('D-3410', 'Apicoectomy, anterior', 'endodontic', 'tooth', false, NULL, 900000, 10, 60, 0, 15, 'DENTAL_ORAL_SURGERY', false, false),
  ('D-4341', 'Scaling and root planing, four or more teeth per quadrant', 'periodontic', 'quadrant', false, NULL, 250000, 5, 45, 0, 10, 'DENTAL_PERIO_SURGERY', false, false),
  ('D-4342', 'Scaling and root planing, one to three teeth per quadrant', 'periodontic', 'quadrant', false, NULL, 150000, 5, 30, 0, 10, 'DENTAL_PERIO_SURGERY', false, false),
  ('D-4355', 'Full mouth debridement', 'periodontic', 'mouth', false, NULL, 200000, 5, 45, 0, 10, NULL, false, false),
  ('D-4260', 'Osseous surgery, per quadrant', 'periodontic', 'quadrant', false, NULL, 1500000, 10, 90, 0, 15, 'DENTAL_PERIO_SURGERY', false, false),
  ('D-4910', 'Periodontal maintenance', 'periodontic', 'mouth', false, NULL, 150000, 5, 45, 0, 10, NULL, false, false),
  ('D-5110', 'Complete denture, maxillary', 'prosthodontic', 'arch', false, 'denture', 2000000, 5, 45, 0, 10, 'DENTAL_CROWN_BRIDGE', true, false),
  ('D-5120', 'Complete denture, mandibular', 'prosthodontic', 'arch', false, 'denture', 2000000, 5, 45, 0, 10, 'DENTAL_CROWN_BRIDGE', true, false),
  ('D-5213', 'Partial denture, maxillary, cast metal framework', 'prosthodontic', 'arch', false, 'denture', 1800000, 5, 45, 0, 10, 'DENTAL_CROWN_BRIDGE', true, false),
  ('D-6240', 'Bridge pontic, porcelain fused to metal', 'prosthodontic', 'tooth', false, 'bridge_pontic', 800000, 0, 0, 20, 0, 'DENTAL_CROWN_BRIDGE', true, false),
  ('D-6750', 'Bridge retainer crown, porcelain fused to metal', 'prosthodontic', 'tooth', false, 'bridge_abutment', 800000, 5, 20, 30, 10, 'DENTAL_CROWN_BRIDGE', true, false),
  ('D-6010', 'Endosteal implant placement', 'implant', 'tooth', false, 'implant', 3500000, 15, 90, 0, 20, 'DENTAL_IMPLANT', false, true),
  ('D-6057', 'Custom implant abutment', 'implant', 'tooth', false, NULL, 1000000, 5, 30, 0, 10, 'DENTAL_IMPLANT', true, true),
  ('D-6065', 'Implant-supported porcelain/ceramic crown', 'implant', 'tooth', false, 'implant_crown', 1800000, 5, 45, 0, 10, 'DENTAL_IMPLANT', true, false),
  ('D-7140', 'Extraction, erupted tooth', 'oral_surgery', 'tooth', false, 'extracted', 100000, 5, 30, 0, 10, 'DENTAL_EXTRACTION', false, false),
  ('D-7210', 'Surgical extraction, erupted tooth', 'oral_surgery', 'tooth', false, 'extracted', 300000, 10, 45, 0, 15, 'DENTAL_EXTRACTION', false, false),
  ('D-7240', 'Removal of impacted tooth, completely bony', 'oral_surgery', 'tooth', false, 'extracted', 600000, 10, 60, 0, 15, 'DENTAL_EXTRACTION', false, false),
  ('D-7953', 'Bone graft for ridge preservation', 'oral_surgery', 'tooth', false, NULL, 800000, 10, 30, 0, 15, 'DENTAL_ORAL_SURGERY', false, true),
  ('D-7510', 'Incision and drainage of abscess, intraoral', 'oral_surgery', 'tooth', false, NULL, 150000, 5, 30, 0, 10, 'DENTAL_ORAL_SURGERY', false, false),
  ('D-8080', 'Comprehensive orthodontic treatment, adolescent', 'orthodontic', 'mouth', false, NULL, 6000000, 5, 60, 0, 10, 'DENTAL_ORTHODONTIC', true, false),
  ('D-8670', 'Periodic orthodontic treatment visit', 'orthodontic', 'mouth', false, NULL, 150000, 5, 20, 0, 5, NULL, false, false),
  ('D-8680', 'Orthodontic retention, removal of appliances', 'orthodontic', 'mouth', false, NULL, 500000, 5, 45, 0, 10, NULL, true, false),
  ('D-9110', 'Palliative (emergency) treatment of dental pain', 'other', 'tooth', false, NULL, 80000, 5, 30, 0, 10, NULL, false, false),
  ('D-9230', 'Inhalation of nitrous oxide', 'other', 'mouth', false, NULL, 150000, 5, 5, 0, 5, NULL, false, false),
  ('D-9972', 'External bleaching, per arch', 'other', 'arch', false, NULL, 600000, 5, 60, 0, 10, NULL, false, false)
) AS v(code, name, category, scope, surfaces, result, price, prep, base, per_tooth, cleanup, consent, lab, lot)
ON CONFLICT (tenant_id, code) DO NOTHING;

-- Patient instruction sheets in English, Arabic, Hindi and Malayalam. Demo wording: have it
-- reviewed clinically and by native speakers before use.
INSERT INTO plugin_dental.instruction_templates (id, tenant_id, code, category, translations, active, created_at, updated_at)
SELECT gen_random_uuid(), '11111111-1111-1111-1111-111111111111'::uuid, v.code, v.category, v.translations::jsonb, true, NOW(), NOW()
FROM (VALUES
  ('POST_EXTRACTION', 'post_op', '{"en": {"title": "After a tooth extraction", "body": "Bite firmly on the gauze for 30–45 minutes.\nDo not rinse, spit or use a straw for 24 hours.\nDo not smoke or drink alcohol for at least 48 hours.\nEat soft, cool food and chew on the other side.\nFrom tomorrow, rinse gently with warm salt water after meals.\nSome swelling and oozing is normal. Call us if bleeding does not stop with pressure, or if pain or swelling gets worse after 3 days."}, "ar": {"title": "بعد خلع السن", "body": "اضغط بقوة على الشاش لمدة 30–45 دقيقة.\nلا تتمضمض ولا تبصق ولا تستخدم الشفاطة لمدة 24 ساعة.\nلا تدخن ولا تتناول الكحول لمدة 48 ساعة على الأقل.\nتناول طعامًا لينًا وباردًا وامضغ على الجانب الآخر.\nابتداءً من الغد، تمضمض بلطف بماء دافئ وملح بعد الوجبات.\nبعض التورم والنزف الخفيف أمر طبيعي. اتصل بنا إذا لم يتوقف النزيف بالضغط، أو إذا ازداد الألم أو التورم بعد 3 أيام."}, "hi": {"title": "दाँत निकलवाने के बाद", "body": "गॉज़ को 30–45 मिनट तक मज़बूती से दबाकर रखें।\n24 घंटे तक कुल्ला न करें, थूकें नहीं और स्ट्रॉ का उपयोग न करें।\nकम से कम 48 घंटे तक धूम्रपान या शराब का सेवन न करें।\nनरम और ठंडा भोजन लें और दूसरी तरफ़ से चबाएँ।\nकल से भोजन के बाद गुनगुने नमक वाले पानी से धीरे से कुल्ला करें।\nथोड़ी सूजन और हल्का रिसाव सामान्य है। यदि दबाने पर भी खून बंद न हो, या 3 दिन बाद दर्द या सूजन बढ़े, तो हमें फ़ोन करें।"}, "ml": {"title": "പല്ല് എടുത്തതിനു ശേഷം", "body": "ഗോസ് 30–45 മിനിറ്റ് നേരം ബലമായി കടിച്ചുപിടിക്കുക.\n24 മണിക്കൂർ വായ കഴുകുകയോ തുപ്പുകയോ സ്ട്രോ ഉപയോഗിക്കുകയോ ചെയ്യരുത്.\nകുറഞ്ഞത് 48 മണിക്കൂർ പുകവലിക്കുകയോ മദ്യപിക്കുകയോ ചെയ്യരുത്.\nമൃദുവായതും തണുത്തതുമായ ഭക്ഷണം കഴിക്കുക, മറുവശം കൊണ്ട് ചവയ്ക്കുക.\nനാളെ മുതൽ ഭക്ഷണശേഷം ചെറുചൂടുള്ള ഉപ്പുവെള്ളത്തിൽ പതുക്കെ വായ കഴുകുക.\nഅൽപം നീർക്കെട്ടും ചെറിയ രക്തസ്രാവവും സാധാരണമാണ്. അമർത്തിയിട്ടും രക്തസ്രാവം നിൽക്കുന്നില്ലെങ്കിലോ, 3 ദിവസത്തിനു ശേഷം വേദനയോ നീർക്കെട്ടോ കൂടുന്നുവെങ്കിലോ ഞങ്ങളെ വിളിക്കുക."}}'),
  ('POST_ROOT_CANAL', 'post_op', '{"en": {"title": "After root canal treatment", "body": "The tooth may be tender to bite on for a few days; this is normal.\nAvoid chewing hard food on this tooth until the final crown or filling is placed.\nIf a temporary filling comes out, or swelling appears, call us.\nTake pain relief as prescribed.\nKeep your next appointment: the treatment is not finished until the tooth is restored."}, "ar": {"title": "بعد علاج قناة الجذر", "body": "قد يكون السن مؤلمًا عند العض لبضعة أيام، وهذا أمر طبيعي.\nتجنب مضغ الطعام الصلب على هذا السن حتى يتم وضع التاج أو الحشوة النهائية.\nإذا سقطت الحشوة المؤقتة أو ظهر تورم، اتصل بنا.\nتناول مسكن الألم حسب الوصفة.\nاحرص على موعدك القادم: لا ينتهي العلاج حتى يتم ترميم السن."}, "hi": {"title": "रूट कैनाल उपचार के बाद", "body": "कुछ दिनों तक दाँत से काटने पर दर्द हो सकता है; यह सामान्य है।\nअंतिम क्राउन या फिलिंग लगने तक इस दाँत से कठोर भोजन न चबाएँ।\nयदि अस्थायी फिलिंग निकल जाए या सूजन आए, तो हमें फ़ोन करें।\nदर्द की दवा पर्चे के अनुसार लें।\nअगली अपॉइंटमेंट ज़रूर रखें: दाँत की मरम्मत होने तक उपचार पूरा नहीं होता।"}, "ml": {"title": "റൂട്ട് കനാൽ ചികിത്സയ്ക്കു ശേഷം", "body": "കുറച്ചു ദിവസം ഈ പല്ലുകൊണ്ട് കടിക്കുമ്പോൾ വേദന തോന്നാം; ഇത് സാധാരണമാണ്.\nഅന്തിമ ക്രൗൺ അല്ലെങ്കിൽ ഫില്ലിംഗ് വയ്ക്കുന്നതുവരെ ഈ പല്ലുകൊണ്ട് കട്ടിയുള്ള ഭക്ഷണം ചവയ്ക്കരുത്.\nതാൽക്കാലിക ഫില്ലിംഗ് ഇളകിപ്പോയാലോ നീർക്കെട്ട് വന്നാലോ ഞങ്ങളെ വിളിക്കുക.\nവേദനസംഹാരി നിർദ്ദേശിച്ചതുപോലെ കഴിക്കുക.\nഅടുത്ത അപ്പോയിന്റ്മെന്റ് മുടക്കരുത്: പല്ല് പുനഃസ്ഥാപിക്കുന്നതുവരെ ചികിത്സ പൂർത്തിയാകുന്നില്ല."}}'),
  ('POST_FILLING', 'post_op', '{"en": {"title": "After a filling", "body": "If you had a numbing injection, do not eat or have hot drinks until the numbness wears off, so you do not bite your lip or cheek.\nWhite (composite) fillings can be used straight away; avoid hard food on a new silver (amalgam) filling for 24 hours.\nSome sensitivity to cold for a few days is normal.\nIf the bite feels high after the numbness wears off, call us to adjust it."}, "ar": {"title": "بعد الحشوة", "body": "إذا أُعطيت حقنة تخدير، لا تأكل ولا تشرب المشروبات الساخنة حتى يزول التخدير، لتجنب عض الشفة أو الخد.\nيمكن استخدام الحشوات البيضاء فورًا؛ تجنب الطعام الصلب على حشوة الأملغم (الفضية) الجديدة لمدة 24 ساعة.\nبعض الحساسية للبرودة لبضعة أيام أمر طبيعي.\nإذا شعرت بأن العضة مرتفعة بعد زوال التخدير، اتصل بنا لتعديلها."}, "hi": {"title": "फिलिंग के बाद", "body": "यदि आपको सुन्न करने का इंजेक्शन दिया गया है, तो सुन्नपन ख़त्म होने तक कुछ न खाएँ और गर्म पेय न पिएँ, ताकि होंठ या गाल न कटे।\nसफ़ेद (कंपोज़िट) फिलिंग का उपयोग तुरंत किया जा सकता है; नई चाँदी (अमलगम) फिलिंग पर 24 घंटे तक कठोर भोजन न चबाएँ।\nकुछ दिनों तक ठंडे के प्रति संवेदनशीलता सामान्य है।\nसुन्नपन ख़त्म होने के बाद यदि दाँत ऊँचा लगे, तो ठीक कराने के लिए हमें फ़ोन करें।"}, "ml": {"title": "ഫില്ലിംഗിനു ശേഷം", "body": "മരവിപ്പിക്കാനുള്ള കുത്തിവയ്പ് എടുത്തിട്ടുണ്ടെങ്കിൽ, ചുണ്ടോ കവിളോ കടിക്കാതിരിക്കാൻ മരവിപ്പ് മാറുന്നതുവരെ ഭക്ഷണം കഴിക്കുകയോ ചൂടുള്ള പാനീയങ്ങൾ കുടിക്കുകയോ ചെയ്യരുത്.\nവെളുത്ത (കോമ്പോസിറ്റ്) ഫില്ലിംഗ് ഉടനെ ഉപയോഗിക്കാം; പുതിയ വെള്ളി (അമാൽഗം) ഫില്ലിംഗിൽ 24 മണിക്കൂർ കട്ടിയുള്ള ഭക്ഷണം ചവയ്ക്കരുത്.\nകുറച്ചു ദിവസം തണുപ്പിനോട് പുളിപ്പ് തോന്നുന്നത് സാധാരണമാണ്.\nമരവിപ്പ് മാറിയശേഷം കടി ഉയർന്നതായി തോന്നിയാൽ, ശരിയാക്കാൻ ഞങ്ങളെ വിളിക്കുക."}}'),
  ('POST_SCALING', 'hygiene', '{"en": {"title": "After scaling and gum treatment", "body": "Gums may bleed a little and teeth may feel sensitive for a few days.\nBrush twice a day with a soft brush and clean between your teeth once a day.\nUse the prescribed mouthwash as directed; it can stain teeth if used for many weeks.\nCome back for your review so we can check how your gums have healed."}, "ar": {"title": "بعد تنظيف الجير وعلاج اللثة", "body": "قد تنزف اللثة قليلاً وقد تشعر بحساسية في الأسنان لبضعة أيام.\nنظّف أسنانك بالفرشاة مرتين يوميًا بفرشاة ناعمة ونظّف بين الأسنان مرة يوميًا.\nاستخدم غسول الفم الموصوف حسب التعليمات؛ فقد يسبب تصبغ الأسنان إذا استُخدم لأسابيع عديدة.\nعد لموعد المراجعة لنتحقق من التئام اللثة."}, "hi": {"title": "स्केलिंग और मसूड़ों के उपचार के बाद", "body": "कुछ दिनों तक मसूड़ों से थोड़ा खून आ सकता है और दाँतों में संवेदनशीलता हो सकती है।\nदिन में दो बार मुलायम ब्रश से ब्रश करें और दिन में एक बार दाँतों के बीच सफ़ाई करें।\nबताए गए माउथवॉश का उपयोग निर्देश के अनुसार करें; कई हफ़्तों तक उपयोग करने पर इससे दाँतों पर दाग पड़ सकते हैं।\nमसूड़ों की स्थिति जाँचने के लिए दोबारा दिखाने आएँ।"}, "ml": {"title": "സ്കെയിലിംഗിനും മോണ ചികിത്സയ്ക്കും ശേഷം", "body": "കുറച്ചു ദിവസം മോണയിൽ നിന്ന് അൽപം രക്തം വരാനും പല്ലിന് പുളിപ്പ് തോന്നാനും സാധ്യതയുണ്ട്.\nദിവസം രണ്ടു തവണ മൃദുവായ ബ്രഷ് കൊണ്ട് പല്ല് തേക്കുക, ദിവസം ഒരിക്കൽ പല്ലുകൾക്കിടയിൽ വൃത്തിയാക്കുക.\nനിർദ്ദേശിച്ച മൗത്ത് വാഷ് നിർദ്ദേശപ്രകാരം ഉപയോഗിക്കുക; ആഴ്ചകളോളം ഉപയോഗിച്ചാൽ പല്ലിൽ കറ വരാം.\nമോണ ഉണങ്ങിയത് പരിശോധിക്കാൻ റിവ്യൂവിന് വരിക."}}'),
  ('ANTIBIOTIC_COURSE', 'medication', '{"en": {"title": "Taking your antibiotic", "body": "Take every dose at the times shown and finish the whole course, even if you feel better.\nIf you are taking metronidazole, do not drink alcohol during the course and for 48 hours after it.\nStop the medicine and get help at once if you get a rash, swelling of the face or lips, or difficulty breathing.\nAntibiotics can make the contraceptive pill work less well; ask us if this applies to you."}, "ar": {"title": "تناول المضاد الحيوي", "body": "تناول كل جرعة في مواعيدها وأكمل العلاج كاملاً حتى لو شعرت بتحسن.\nإذا كنت تتناول ميترونيدازول، لا تشرب الكحول أثناء العلاج ولمدة 48 ساعة بعده.\nأوقف الدواء واطلب المساعدة فورًا إذا ظهر طفح جلدي أو تورم في الوجه أو الشفتين أو صعوبة في التنفس.\nقد تقلل المضادات الحيوية من فعالية حبوب منع الحمل؛ اسألنا إذا كان هذا ينطبق عليك."}, "hi": {"title": "एंटीबायोटिक लेना", "body": "हर खुराक बताए गए समय पर लें और पूरा कोर्स ख़त्म करें, भले ही आप बेहतर महसूस करें।\nयदि आप मेट्रोनिडाज़ोल ले रहे हैं, तो कोर्स के दौरान और उसके 48 घंटे बाद तक शराब न पिएँ।\nयदि चकत्ते, चेहरे या होंठों पर सूजन, या साँस लेने में कठिनाई हो, तो दवा बंद करें और तुरंत सहायता लें।\nएंटीबायोटिक गर्भनिरोधक गोली का असर कम कर सकते हैं; यदि यह आप पर लागू होता है तो हमसे पूछें।"}, "ml": {"title": "ആന്റിബയോട്ടിക് കഴിക്കുമ്പോൾ", "body": "ഓരോ ഡോസും നിർദ്ദേശിച്ച സമയത്ത് കഴിക്കുക; ആശ്വാസം തോന്നിയാലും മുഴുവൻ കോഴ്സും പൂർത്തിയാക്കുക.\nമെട്രോണിഡസോൾ കഴിക്കുന്നുണ്ടെങ്കിൽ, കോഴ്സിനിടയിലും അതിനു ശേഷം 48 മണിക്കൂറും മദ്യം കഴിക്കരുത്.\nചൊറിച്ചിൽ, മുഖത്തോ ചുണ്ടിലോ നീര്, ശ്വാസതടസ്സം എന്നിവ ഉണ്ടായാൽ മരുന്ന് നിർത്തി ഉടൻ സഹായം തേടുക.\nആന്റിബയോട്ടിക്കുകൾ ഗർഭനിരോധന ഗുളികയുടെ ഫലം കുറയ്ക്കാം; ഇത് നിങ്ങൾക്ക് ബാധകമാണെങ്കിൽ ഞങ്ങളോട് ചോദിക്കുക."}}')
) AS v(code, category, translations)
ON CONFLICT (tenant_id, code) DO NOTHING;

-- Dental prescription templates. medicationCode is the medication_master local_code (MED-* are core
-- global medications, DENT-* are added by 11-core-clinical-master.sql).
INSERT INTO plugin_dental.rx_templates (id, tenant_id, code, name, indication, items, instruction_codes, active, created_at, updated_at)
SELECT gen_random_uuid(), '11111111-1111-1111-1111-111111111111'::uuid, v.code, v.name, v.indication, v.items::jsonb, v.instr, true, NOW(), NOW()
FROM (VALUES
  ('RX-POST-EXT', 'Post-extraction pain relief', 'Pain after an extraction or minor oral surgery', '[{"medicationCode": "MED-008", "drugName": "Ibuprofen 400 mg", "genericName": "Ibuprofen", "dosage": "400 mg", "route": "oral", "frequency": "Three times a day", "duration": "3 days", "quantity": "9 tablets", "instructions": "After food"}, {"medicationCode": "MED-009", "drugName": "Paracetamol 500 mg", "genericName": "Acetaminophen", "dosage": "1000 mg", "route": "oral", "frequency": "Every 6 hours if needed (max 4 doses a day)", "duration": "3 days", "quantity": "24 tablets"}, {"medicationCode": "DENT-002", "drugName": "Chlorhexidine 0.2% mouthwash", "genericName": "Chlorhexidine gluconate", "dosage": "10 ml", "route": "mouthwash", "frequency": "Twice a day", "duration": "7 days", "quantity": "1 bottle", "instructions": "Rinse for 1 minute and spit out; start the day after treatment"}]', ARRAY['POST_EXTRACTION']::text[]),
  ('RX-INFECTION', 'Dental infection: amoxicillin + metronidazole', 'Acute dental abscess with spreading infection or systemic signs', '[{"medicationCode": "MED-005", "drugName": "Amoxicillin 500 mg", "genericName": "Amoxicillin", "dosage": "500 mg", "route": "oral", "frequency": "Three times a day", "duration": "5 days", "quantity": "15 capsules"}, {"medicationCode": "DENT-001", "drugName": "Metronidazole 400 mg", "genericName": "Metronidazole", "dosage": "400 mg", "route": "oral", "frequency": "Three times a day", "duration": "5 days", "quantity": "15 tablets", "instructions": "No alcohol during the course and for 48 hours after"}, {"medicationCode": "MED-009", "drugName": "Paracetamol 500 mg", "genericName": "Acetaminophen", "dosage": "1000 mg", "route": "oral", "frequency": "Every 6 hours if needed (max 4 doses a day)", "duration": "3 days", "quantity": "24 tablets"}]', ARRAY['ANTIBIOTIC_COURSE']::text[]),
  ('RX-INFECTION-PA', 'Dental infection, penicillin allergy: clindamycin', 'Dental infection in a patient allergic to penicillin', '[{"medicationCode": "DENT-004", "drugName": "Clindamycin 300 mg", "genericName": "Clindamycin", "dosage": "300 mg", "route": "oral", "frequency": "Four times a day", "duration": "5 days", "quantity": "20 capsules", "instructions": "Stop and call us if you get severe diarrhoea"}, {"medicationCode": "MED-009", "drugName": "Paracetamol 500 mg", "genericName": "Acetaminophen", "dosage": "1000 mg", "route": "oral", "frequency": "Every 6 hours if needed (max 4 doses a day)", "duration": "3 days", "quantity": "24 tablets"}]', ARRAY['ANTIBIOTIC_COURSE']::text[]),
  ('RX-POST-RCT', 'After root canal treatment', 'Post-operative pain after endodontic treatment', '[{"medicationCode": "MED-008", "drugName": "Ibuprofen 400 mg", "genericName": "Ibuprofen", "dosage": "400 mg", "route": "oral", "frequency": "Three times a day", "duration": "3 days", "quantity": "9 tablets", "instructions": "After food"}]', ARRAY['POST_ROOT_CANAL']::text[]),
  ('RX-PERIO', 'Gum treatment mouthwash', 'After scaling and root planing', '[{"medicationCode": "DENT-002", "drugName": "Chlorhexidine 0.2% mouthwash", "genericName": "Chlorhexidine gluconate", "dosage": "10 ml", "route": "mouthwash", "frequency": "Twice a day", "duration": "14 days", "quantity": "2 bottles", "instructions": "Rinse for 1 minute and spit out; do not eat or drink for 30 minutes after"}]', ARRAY['POST_SCALING']::text[]),
  ('RX-ULCER', 'Mouth ulcer or sore spot relief', 'Traumatic ulcer, denture sore spot', '[{"medicationCode": "DENT-006", "drugName": "Benzocaine 20% oral gel", "genericName": "Benzocaine", "dosage": "Thin layer", "route": "topical", "frequency": "Up to 4 times a day", "duration": "5 days", "quantity": "1 tube", "instructions": "Apply to the sore spot only"}]', '{}'::text[])
) AS v(code, name, indication, items, instr)
ON CONFLICT (tenant_id, code) DO NOTHING;

-- Demo dental laboratories (fictional names and contacts).
INSERT INTO plugin_dental.lab_vendors (id, tenant_id, name, contact_name, phone, email, turnaround_days, active, created_at, updated_at)
SELECT gen_random_uuid(), '11111111-1111-1111-1111-111111111111'::uuid, v.name, v.contact, v.phone, v.email, v.days, true, NOW(), NOW()
FROM (VALUES
  ('Crown & Bridge Lab (demo)', 'Lab manager', '+91 484 000 0101', 'crowns@lab.example', 7),
  ('Ceramics Studio (demo)', 'Ceramist', '+91 484 000 0102', 'studio@ceramics.example', 10),
  ('Ortho Appliance Lab (demo)', 'Technician', '+91 484 000 0103', 'ortho@appliances.example', 14)
) AS v(name, contact, phone, email, days)
ON CONFLICT (tenant_id, name) DO NOTHING;

-- Board settings of the four demo dental chairs (spaces seeded by 00-foundation-chairs.sql,
-- same UUIDv5 ids). capabilities are free tags the booking screen shows.
WITH ns AS (SELECT '6ba7b811-9dad-11d1-80b4-00c04fd430c8'::uuid AS dns)
INSERT INTO plugin_dental.chair_configs (id, tenant_id, facility_id, space_id, name, code, color, sort_order, default_cleanup_minutes, capabilities, active, created_at, updated_at)
SELECT gen_random_uuid(), '11111111-1111-1111-1111-111111111111'::uuid, '087e0bd6-8d65-5133-94bd-7b4cd6ff3665'::uuid,
       uuid_generate_v5((SELECT dns FROM ns), v.k), v.name, v.code, v.color, v.ord, v.cleanup, v.caps, true, NOW(), NOW()
FROM (VALUES
  ('space:DENTAL:MAIN:01', 'Dental Chair 1', 'DC-01', 'sky', 1, NULL::int, ARRAY['general', 'endo']::text[]),
  ('space:DENTAL:MAIN:02', 'Dental Chair 2', 'DC-02', 'teal', 2, NULL::int, ARRAY['general', 'pedo']::text[]),
  ('space:DENTAL:MAIN:03', 'Dental Chair 3 (Surgery)', 'DC-03', 'violet', 3, 15, ARRAY['surgery', 'implant']::text[]),
  ('space:DENTAL:MAIN:04', 'Dental Chair 4 (Hygiene)', 'DC-04', 'emerald', 4, NULL::int, ARRAY['hygiene']::text[])
) AS v(k, name, code, color, ord, cleanup, caps)
ON CONFLICT (tenant_id, space_id) DO NOTHING;
