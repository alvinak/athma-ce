# Dental Plugin

Dental specialty module for athma-ce. It reuses core patients, encounters, scheduling,
RCM billing, login and roles, and keeps only dental-specific data in its own
`plugin_dental` schema. Built on the plugin architecture in
[ADR-0014](../../ADR/ADR-0014-specialty-plugin-architecture.md); see
[PLUGIN-DEVELOPMENT.md](../../development/PLUGIN-DEVELOPMENT.md) for the plugin mechanics.

- Plugin source: `plugins/dental/` (backend module, Prisma schema, manifest)
- Frontend: `frontend/src/plugins/dental/` and `frontend/src/app/[locale]/(dashboard)/dental/`
- API reference: [DENTAL-API-ENDPOINTS.md](../../api/DENTAL-API-ENDPOINTS.md)

## Status

The plugin is being built in stages. **Available now:** plugin skeleton, procedure catalogue,
medical alerts, the patient-page Dental tab, tooth-numbering rules, the four dental encounter
types, the dental chart (odontogram, history, snapshots, compare, print), the perio chart,
dental diagnoses and procedures with completion (materials, implant lots, root canal
measurements), images, the five dental exam forms, "Start dental visit", the encounter panel,
treatment plans with estimates, specialist approval and patient decisions, signed consent,
billing (RCM charges for completed procedures and lab fees, financial summary), prescriptions
with safety warnings and translated patient instructions, lab cases, chair scheduling with
the chair board and emergency holds, the waitlist and recalls.
**Not built yet:** reports. This document is updated as each stage lands.

Out of scope for this plugin: patient portal, appointment reminders, sign/lock/amend,
sterilisation tracking, DICOM/PACS and sensor integration, FHIR/ABDM, inventory, revenue
sharing and tooth-level insurance claims.

## Design rules

- **Core reads by SQL, core writes by HTTP.** The plugin reads core tables (for example
  `public.patients`) with raw SQL, all in `backend/src/common/core-queries.ts`, and each of those
  queries is dry-run at start-up so a core schema change is logged at boot. Writes to core records
  go through core HTTP APIs with the caller's `Authorization`, `x-tenant-id` and `x-facility-id`
  headers, so core validation, permissions and conflict checks still apply.
- **No cross-schema foreign keys.** References to core records are plain UUID columns.
- **Teeth are stored as FDI** two-digit numbers (11–48 permanent, 51–85 primary). Universal and
  Palmer are display formats only. Surfaces are stored as a normalised string over
  `M O I D B L P` (see below).
- **Money is stored in minor units** (paise for INR) as integers.
- **Codes are local.** Catalogue codes are `D-` plus four digits. They are not CDT codes, which
  are licensed by the ADA; a licensed site can fill `externalCode`.

## Tooth numbering and surfaces

`plugins/dental/backend/src/rules/` holds pure functions with `node:test` tests:

| File | What it does |
|---|---|
| `tooth-numbering.ts` | FDI ↔ Universal (1–32, A–T) ↔ Palmer (`UR6`, `LLE`) for all 52 teeth; tooth kind, arch, quadrant |
| `dentition.ts` | Primary → permanent succession (51 → 11); permanent, primary and mixed chart layouts; default dentition by age (under 6 primary, 6–12 mixed), adjusted by recorded tooth statuses |
| `surfaces.ts` | Valid surfaces per tooth and normalisation |
| `medical-alerts.ts` | The fixed alert code list, default severities, sort order |
| `catalog.ts` | Catalogue entry validation |
| `tooth-state.ts` | Chart codes, entry and bridge validation, folding entries into per-tooth state at a point in time, chart diff |
| `perio.ts` | Perio sites, value ranges, CAL, furcation entrances, probing sequence, exam summary and comparison |

The frontend uses byte-identical copies in `frontend/src/plugins/dental/lib/rules/`; a jest test
(`rules-sync.test.ts`) fails if a copy drifts from the plugin source.

Surface rules: `O` (occlusal) exists only on premolars and molars, `I` (incisal) only on
incisors and canines, `P` (palatal) only on upper teeth and `L` (lingual) only on lower teeth.
Input is upper-cased, de-duplicated and sorted into `M O I D B L P` order. `F` (facial) is read
as `B`, and `L` on an upper tooth is read as `P`. Anything else that does not exist on the tooth
is rejected with 400.

## Procedure catalogue

One row per procedure per tenant (`plugin_dental.procedure_catalog`). Each row carries:

- category (diagnostic, preventive, restorative, endodontic, periodontic, prosthodontic,
  oral surgery, orthodontic, implant, pediatric, other);
- what it is charted against (`tooth`, `surface`, `quadrant`, `arch`, `mouth`, `multi_tooth`);
- the chart state it leaves behind when completed (for example `crown`, `root_canal`, `extracted`);
- the RCM billing code and a fallback list price;
- chair times: prep, base, per extra tooth and cleanup minutes (used later for booking);
- flags: needs a lab case, needs implant/material lot capture, and a consent template code.

The page **Dental → Procedure Catalogue** (`/dental/catalog`) lists and searches the catalogue.
Users with `dental.catalog.write` can add and edit entries. The code cannot change after creation;
deactivate an entry instead of deleting it.

## Medical alerts

Dentally relevant conditions, medications and allergies per patient
(`plugin_dental.medical_alerts`), for example anticoagulants, bisphosphonates, endocarditis risk,
bleeding disorders, pregnancy, head and neck radiotherapy, and penicillin, NSAID, local
anaesthetic and latex allergies. The code list is fixed (`GET .../catalog/reference` returns it)
so that later prescription warnings can rely on it. `other` needs a note.

- Each patient has at most one alert per code; adding the same code again updates it.
- Alerts are resolved (made inactive), never deleted.
- **Reviewed with patient** records a review with a snapshot of the active alerts
  (`plugin_dental.medical_alert_reviews`), so the record shows what was confirmed and when.
- The Dental tab shows a banner of active critical and caution alerts above everything else.

Core has no patient-level allergy list, so these alerts are the dental source of truth. They do
not change core triage allergies.

## Dental chart

The chart is an append-only list of findings (`plugin_dental.chart_entries`): one row per
finding on one tooth, with its code, surfaces, note, the time it was found (`recordedAt`) and a
status. The state of each tooth is computed from the findings, never stored as the source of
truth.

- **Codes.** 25 fixed codes in four kinds: conditions (caries, fracture, wear, watch,
  periapical lesion, root remnant, impacted, unerupted), restorations (amalgam, composite,
  inlay, onlay, sealant, veneer, crown, bridge abutment, implant crown, root canal, post and
  core, pulpotomy), absences (missing, extracted) and replacements (implant, bridge pontic,
  denture tooth). Each code says whether surfaces are required, optional or not allowed.
- **Presence.** A tooth is `present`, `missing`, `implant` or `pontic`. A later absence or
  replacement wins over earlier findings on the same tooth.
- **Bridges.** Abutments and pontics added in one request share a bridge group. A bridge needs
  at least one abutment and one pontic in the same arch. Resolving or erroring one member
  closes the whole group.
- **Back-dating.** `recordedAt` can be in the past (for example a crown done elsewhere years ago)
  but not in the future.
- **Corrections.** A finding is never edited or deleted. **Resolve** closes it from now on (the
  caries was treated); **Entered in error** removes it from every point in time and needs a
  reason.
- **Tooth status.** Eruption status per tooth (`erupted`, `unerupted`, `exfoliated`,
  `congenitally_missing`, `plugin_dental.tooth_statuses`) adjusts the layout: a retained
  primary tooth stays on the chart in place of its successor, and an erupted permanent tooth in
  a young child shows a mixed dentition.
- **Point in time, snapshots and compare.** The chart can be shown as of any date. A snapshot
  stores the computed state with a label (`plugin_dental.chart_snapshots`). Compare lists the
  teeth whose findings changed between two snapshots or dates (or now) and rings them on the
  odontogram.

**Odontogram.** An SVG drawing with the upper arch on top and the lower arch below, as the
dentist faces the patient. Each tooth has five surface areas; mesial always faces the midline
and buccal faces outwards, so the areas flip by quadrant. Root findings (root canal, post,
implant, periapical lesion) are drawn on the root. The drawing stays left-to-right in Arabic.
Arrow keys move between teeth and Enter selects one. The numbering toggle (FDI, Universal,
Palmer; default from `dental.chart.default_numbering`) only changes labels: data is always FDI.

Selecting a tooth opens a panel with its eruption status, current findings (with **Resolve**
and **Error**), a form to add a finding (surfaces can be picked on buttons or by clicking the
tooth) and the tooth's full history. **Print** opens
`/dental/patients/:patientId/print?numbering=&asOf=`, a page with the chart, legend and
findings list that prints on A4 landscape without the app's navigation.

## Perio chart

A perio exam (`plugin_dental.perio_exams`) records six sites per permanent tooth (`DB`, `B`,
`MB`, `DL`, `L`, `ML`; `perio_sites`) and per-tooth mobility and furcation (`perio_teeth`).

- **Values.** Probing depth (PD) 0–15 mm; gingival margin (GM) −10 to 15 mm, negative for
  enlargement above the cementoenamel junction; clinical attachment level CAL = PD + GM,
  always calculated, never entered. Bleeding, suppuration and plaque per site. Mobility 0–3.
  Furcation grade 1–3 per entrance, only where the tooth has one (upper molars B, MP, DP;
  lower molars B, L; upper first premolars MP, DP). Primary teeth are refused.
- **Missing teeth.** A new exam marks teeth missing when the chart shows them missing,
  extracted or replaced by a pontic. Missing teeth are skipped in entry and in the summary.
- **Draft and final.** An exam starts as a draft and saves as you type. **Finalise** needs at
  least one probing depth and locks the exam. A draft can be deleted; a final exam cannot.
  Only one draft is offered at a time in the UI.
- **Summary.** Sites recorded, mean PD, mean CAL, maximum PD, bleeding % and plaque % (of sites
  with a PD), sites with PD ≥ 4 mm, sites at or above `dental.perio.pocket_alert_mm` (default
  5), mobile teeth and teeth with furcation. The server stores it with the exam.
- **Compare.** Two exams of the same patient: sites whose CAL changed by 2 mm or more (PD when
  CAL is missing) are listed as worse or better and ringed red or green on the grid.

**Fast entry.** Click a cell (or **Start at 18 buccal**) and type. Each digit fills the site
and moves along the usual probing path: upper buccal 18→28, upper palatal 28→18, lower lingual
38→48, lower buccal 48→38, skipping missing teeth. Depths of 10–15 are two keystrokes: after a
`1` the grid waits for 0–5; any other key keeps 1 and goes to the next site. In **Margins** mode
`-` starts a negative value (down to −10). `B`, `S` and `P` toggle bleeding, suppuration and
plaque on the current site; Backspace clears it; Tab and Shift+Tab move without changing.
Depths at 4 mm and at the alert threshold are shaded. Values outside the ranges are refused
before they are saved. Clicking a tooth number opens its missing, mobility and furcation
controls.

## Diagnoses

A dental diagnosis is recorded in an encounter against zero or more teeth (none = whole mouth).
The plugin first creates the core encounter diagnosis (`POST /api/v1/diagnoses`, ICD-10, with
"Teeth (FDI): …" in its notes, so core views and coding see it), then stores the tooth link in
`plugin_dental.diagnoses`. The picker offers 39 WHO ICD-10 dental codes (K00–K13, S02.5,
Z01.2, K08.8), grouped; another ICD-shaped code is accepted with a label. Encounters that are
`cancelled` or `entered-in-error` are refused.

A diagnosis can be resolved and reactivated (plugin only). **Entered in error** needs a reason,
deletes the core diagnosis and hides the dental row; it is refused while a procedure that is not
cancelled is linked to the diagnosis.

## Procedures and completion

A procedure is ordered from the catalogue in an encounter. The site is checked against the
catalogue entry's tooth scope:

| Scope | Site |
|---|---|
| `tooth` / `surface` | exactly one tooth; surfaces required for `surface` scope or `requiresSurfaces`, refused when the charted result has no surfaces |
| `multi_tooth` | one or more teeth, no surfaces |
| `quadrant` | quadrant 1–4 (taken from the teeth when not given); teeth must be in it |
| `arch` | `upper` or `lower`; teeth required when the procedure charts a result |
| `mouth` | no teeth |

Ordering creates a core clinical order (`orderType: procedure`, `codeSystem: LOCAL`, the D-code,
the linked diagnosis as indication) and then the dental row. If the dental insert fails the core
order is cancelled.

**Completion** takes one or more ordered procedures of the patient together, so bridge
abutments and pontics are completed as one bridge. For each it records:

- **Materials**: kind, manufacturer, product, lot, serial, expiry, tooth. A lot or serial is
  required for implants, abutments, bone grafts and membranes, and for every procedure whose
  catalogue entry has `requiresLotCapture`. Expired lots are refused.
- **Canals** (endodontic procedures): canal name (MB, MB2, DB, P, D, M, ML, DL, B, L, MD,
  single), working length 5–40 mm in 0.5 mm steps, reference point, master apical file 6–140,
  taper, obturation method. One row per tooth and canal.

Everything is validated first. Then the core orders are marked completed, and in one database
transaction the plugin adds the catalogue's resulting condition to the chart (one entry per tooth,
shared bridge group), resolves the findings the procedure treats, stores materials and canals and
marks the procedure completed:

| Result | Findings resolved on the tooth |
|---|---|
| extraction | everything present |
| crown, implant crown, bridge abutment | caries, fracture, surface restorations and older full coverage |
| amalgam, composite, inlay, onlay, sealant | caries and restorations whose surfaces are all covered by the new one |

Completing a procedure that is not `ordered` returns 400; a concurrent completion returns 409.
**Cancel** needs a reason, cancels the core order and is refused once the procedure is completed.

## Treatment plans

A plan belongs to a patient and holds items (catalogue procedure, site, phase, urgency, notes,
price, discount). The site rules are the same as for procedures. Phases are named by the user
(1–10, default "Urgent care / Restorative / Maintenance"). Items in the same **alternative
group** (A, B, …) are options for each other: only one of them is done.

**Status flow**

```
draft ──submit──▶ pending_approval ──approve──▶ approved ──present──▶ presented ──decide──▶ accepted
  ▲                   │ reject (reason)            ▲  (submit goes straight      │               partially_accepted
  └───────────────────┘                            │   to approved when no       │               declined
                                                   │   approval is needed)       ▼
                       accepted / partially_accepted ──order item──▶ in_progress ──all done──▶ completed
Any open plan: revise (new version, old one superseded) or cancel (reason).
```

- **Estimate** prices every item: the RCM fee schedule (`POST /fee-schedules/lookup-price`,
  code type `INTERNAL`, the catalogue `billingCode`), else the catalogue list price, else no
  price (a warning). A price typed by hand (`priceSource: manual`) is kept. Plans in more than
  one currency are refused. Totals are a range: for each alternative group the cheapest and the
  dearest option, plus everything else. Quantity is the number of teeth for multi-tooth items,
  otherwise 1. Any item change marks the estimate stale.
- **Submit** needs a fresh estimate and no unpriced items. Plans whose maximum is over
  `dental.plan.require_specialist_approval_over` (minor units; 0 = never) wait for a user with
  `dental.plan.approve`; the rest are approved at once. Only drafts can be edited.
- **Decide** (`dental.plan.present`) records accepted, declined or deferred for every item; at
  most one option per alternative group can be accepted. The plan becomes accepted (all
  accepted), declined (none) or partially accepted.
- **Order** (`dental.clinical.write`, from the encounter panel) creates the procedure in an
  encounter, linked to the item. Completing that procedure completes the item; cancelling it
  puts the item back to accepted. When no accepted or ordered items remain the plan is
  completed.
- **Revise** is refused while an item is ordered. The new version copies completed items as
  completed and the rest as proposed. Superseded versions stay readable.

Every change is written to `treatment_plan_events` (who, when, from/to status, reason), so
declined and deferred items stay in the history. The **Plans** sub-tab lists the patient's plans
(superseded versions on request) next to the selected plan; **Print** opens a patient-facing
estimate (chart with the planned teeth ringed, items by phase, totals, signature lines) at
`/dental/patients/:patientId/plans/:planId/print`. **Dental → Plan Approvals**
(`/dental/plan-approvals`, `dental.plan.approve`) lists plans waiting for approval.

## Consent

Consent wording lives in core consent templates. The seed adds seven (`DENTAL_EXTRACTION`,
`DENTAL_ORAL_SURGERY`, `DENTAL_IMPLANT`, `DENTAL_PERIO_SURGERY` as `surgical_procedure` with a
witness; `DENTAL_ENDODONTIC`, `DENTAL_CROWN_BRIDGE`, `DENTAL_ORTHODONTIC` as
`medical_treatment`) in English and Arabic; the wording is demo text that needs clinical and
legal review before real use. A catalogue entry names its template in `consentTemplateCode`.

For a plan, the **Consents needed** list shows each template its items need, the procedure
codes it covers and whether it has been signed for this plan. **Capture** (`dental.consent.capture`)
opens a dialog with the wording in the chosen language (en, ar, hi, ml; English when the template
has no translation), the procedures covered, photo-use consent, who signs, a signature pad and,
when the template needs one, a staff witness who also signs.

- Patients under `dental.consent.minor_age_years` (default 18) must be signed for by a parent or
  guardian (name and relation required, ID number optional).
- Signatures are PNG files (checked by content, at most 512 KB each), stored under
  `plugin-dental/<tenantId>/<patientId>/consents/` and served by core `/api/v1/files`.
- The plugin creates a core patient consent (`captureMethod: digital_signature`,
  `linkedEntityType: procedure`, `linkedEntityId` = the dental consent id) and stores the dental
  record with a SHA-256 of the exact wording, procedure codes and signer shown. If the dental
  insert fails, the core consent is revoked and the files deleted.
- **Revoke** needs a reason and revokes the core consent too.

The **Consents** sub-tab lists every dental consent with its status; **View** shows the wording,
details, content hash and both signatures.

## Images

Radiographs, photos and scans are uploaded per patient (optionally per encounter) with a type
(periapical, bitewing, OPG, cephalometric, CBCT, intraoral/extraoral photo, 3D scan, other),
teeth, date taken, radiation dose (radiographs only; µSv, mGy or mGy·cm²) and notes. Accepted
files: JPEG, PNG, WebP (previewed), TIFF, DICOM, STL, PLY, ZIP and PDF (download only), up to
200 MB. Files are stored under `plugin-dental/<tenantId>/<patientId>/` in core local storage
(`STORAGE_PROVIDER=local` is required) and served by core `GET /api/v1/files/...`, which checks
the tenant segment. Entered in error hides the image and keeps the file. There is no DICOM or
CBCT viewer.

## Exam forms

`seed/plugins/dental/11-core-clinical-master.sql` adds five Form Master bundles, shown in the
encounter Forms drawer only for the dental encounter types listed in their `applicability`:

| Form | Encounter types |
|---|---|
| `dental-general-exam` | all four dental types |
| `dental-ortho-assessment` | `dental_visit` |
| `dental-endo-assessment` | `dental_visit`, `dental_emergency`, `dental_procedure` |
| `dental-pedo-assessment` | `dental_visit`, `dental_recall` |
| `dental-oral-surgery-note` | `dental_procedure`, `dental_emergency`, `dental_visit` |

The same file adds the 39 dental ICD-10 codes to the core diagnosis master.

## Billing

Completed procedures and received lab work become RCM charges. The plugin posts them over HTTP
(`POST /api/v1/charges` on RCM) with the caller's headers; RCM keeps invoices, receipts and
the ledger.

**When.** Completing procedures posts their charges straight after completion when
`dental.billing.auto_post_on_complete` is on (default) and the caller has `dental.billing.post`.
Billing never undoes a completion: a failure is stored on the procedure as
`chargeStatus: failed` with `chargeError`, and **Post** / **Retry**
(`POST /procedures/:id/post-charge`) tries again. With auto-post off, or for a user without
`dental.billing.post`, completed procedures stay `not_posted` until someone with the
permission posts them.

**Price**, first match wins:

1. the accepted treatment-plan item the procedure was ordered from (its unit price, less its
   discount);
2. the RCM fee schedule (`POST /fee-schedules/lookup-price`, code type `INTERNAL`);
3. the catalogue list price.

Quantity follows the tooth scope (one per tooth for `multi_tooth`, otherwise 1). RCM has no
discount field on a charge, so a discounted line is sent as quantity 1 at the net amount; the
note keeps the breakdown. With no price at all the charge fails with a message.

**The charge**: billing item = the catalogue `billingCode` as an `INTERNAL` RCM billing item
(created by `seed/plugins/dental/30-rcm-billing.sql`), `sourceType: order`,
`sourceId` = the core clinical order id, and a note such as
`Dental: D-2392 Composite restoration … · tooth 36 MO · list price`. The procedure stores the
charge id, amount, currency and time.

**No duplicates.** RCM has no idempotency key, so the plugin claims the row first
(`chargeStatus: posting`; a second request gets 409, a claim older than 60 seconds can be taken
over) and, before creating a charge, adopts a live RCM charge that already has the same
`sourceId`. A charge that reached RCM before a crash is therefore picked up by the retry
instead of being raised twice.

**Lab fees.** Receiving a lab case with a fee posts it as billing item `D-LABFEE`
(`sourceType: manual`, `sourceId` = the case id) when the user has `dental.billing.post`.
A failure is stored on the case and does not undo the receipt; **Post** on the Finance tab or
`POST /lab-cases/:id/post-charge` retries. Remakes start with fee 0.

**Currency.** RCM charges have no currency field; RCM bills in the tenant's billing currency.
The plugin sends catalogue amounts as they are, so the catalogue currency must match it (INR
for the demo tenant).

**Finance sub-tab** (`dental.billing.read`): balance from the RCM ledger (shown once RCM has
invoices or receipts for the patient), dental and total charges not yet invoiced and invoiced,
what is left to do on accepted plans, completed work not charged with **Post** / **Retry**, and
the latest 50 charges with dental ones marked. If RCM cannot be reached the tab shows the
plugin's part and says so. Procedure rows on the Treatment tab and in the encounter panel show
the charge state too.

## Prescriptions

Dental prescriptions are core prescriptions: the plugin writes them with
`POST /api/v1/prescription-headers` using the caller's token, so the pharmacy queue picks them
up and core `prescription.create` applies (dentists and dental specialists have it from
physician; hygienists and assistants do not). The plugin keeps a record of the template used,
the safety warnings shown and acknowledged, the patient instructions and their language.

**Writing one** (encounter panel, **New prescription**, `dental.rx.write`): start from a
template (six seeded: post-extraction pain, infection, infection with penicillin allergy, after
root canal, gum treatment mouthwash, mouth ulcer) or search the core medication master (global
rows plus the tenant's; `11-core-clinical-master.sql` adds six dental medicines,
`DENT-001`…`DENT-006`). A drug not in the master can be typed in; it is sent with a local
`DENTAL-<NAME>` code. Up to 10 drugs; each needs dose, route and frequency.

**Safety check.** As drugs are added the sheet checks them against:

- the patient's dental medical alerts (penicillin allergy, NSAID allergy, local anaesthetic
  allergy, anticoagulant therapy, pregnancy, …);
- allergies recorded on the patient's encounters and triage;
- current medications on encounters and active core prescriptions;
- the medication master's interaction and contraindication lists;
- duplicates within the prescription.

Warnings are high or moderate. Each must be ticked as considered before issuing. The server
runs the same check again and refuses with 400 and the outstanding warnings if any were not
acknowledged. Core keeps allergies as free text, not a coded list, so the check is advisory and
the sheet says so.

**Instructions.** Five patient instruction templates (after extraction, root canal, filling,
scaling, antibiotic course) in English, Arabic, Hindi and Malayalam. Any can be added; the
printed sheet uses the chosen language and falls back to English for text not translated. The
seeded wording is demo text for clinical review before real use.

**Printing.** `/dental/patients/:patientId/rx/:rxId/print` shows the patient, the drug table
(in English for the pharmacist), the prescriber's signature line and the instructions. Arabic is
set right to left; Malayalam and Devanagari use font stacks that carry those scripts. A
prescription cancelled in core prints as cancelled.

## Lab cases

Work sent to a dental laboratory: crowns, bridges, veneers, inlays and onlays, implant crowns and
abutments, posts and cores, dentures, night guards, orthodontic appliances, retainers and study
models. Each case has a lab, work type, teeth (required for tooth-borne work), material, shade
(VITA classical A1–D4 and bleach BL1–BL4), instructions, due date and lab fee. It can be made
for one of the patient's procedures, and then takes that procedure's teeth and encounter.
Cases are numbered `LC-<year>-00001` per tenant.

| Status | Next |
|---|---|
| `draft` | edit, send, cancel |
| `sent` | receive, cancel |
| `received` | try in, fit, remake |
| `tried_in` | fit, remake |
| `fitted`, `remade`, `cancelled` | — |

Sending sets the due date from the lab's turnaround when none was given. A sent case whose due
date has passed is overdue. Cancel and remake need a reason. A remake closes the case as
`remade` and opens a new draft linked to it with the same work, the reason in its instructions
and no fee. Every step is kept in the case history.

The patient's **Lab** sub-tab (`dental.lab.read`) lists their cases with the next steps and a
printable lab slip (`/dental/lab-cases/:caseId/slip`: teeth in FDI and Universal, material,
shade, instructions, no prices). **Dental → Lab Cases** (`/dental/lab-cases`) is the tenant
worklist, filtered by status (open by default), lab, overdue and patient or case number. Its
**Labs** tab manages the labs (name, contact, turnaround 1–90 days, active).

## Chair scheduling

Core scheduling owns the appointment, its resources, conflict checks and status. The plugin
adds dental chairs, the visit length, the chair's set-up and cleanup windows, emergency holds,
the chair board, the waitlist and recalls. Times are stored as instants; the screens show them
in the facility timezone (config `locale.timezone`, UTC when unset or invalid).

**Chairs.** A chair is a Foundation space of type `dental_chair` plus a row in
`plugin_dental.chair_configs` (colour, board order, cleanup minutes, capabilities such as
surgery or hygiene). Its opening hours are core space schedules, which core availability and
booking check. **Dental → Dental Chairs** (`/dental/chairs`, `dental.schedule.manage` to
change) adds a chair (a new space, or an existing one by `spaceId`), edits it (a new name or
code is copied to the space) and replaces its weekly hours: the old schedule rows are deleted
and the new ones start today. A chair without hours cannot be booked. The seed adds four chairs
in MAIN-HOSP open Mon–Sat 08:30–18:00.

**Visit length.** Procedures in one sitting add their base and per-tooth minutes (a per-tooth
procedure counts at least one tooth); set-up is the longest set-up, cleanup the longest
procedure cleanup, else the chair's cleanup, else `dental.scheduling.default_cleanup_minutes`.
Everything is rounded up to 5 minutes; with no procedures the visit is 30 minutes, and a
`durationMinutes` given at booking replaces the time with the patient.

**Finding a time.** Free start times on a 5-minute grid where the dentist is free for the visit
(core `find-slots` for the staff member) and the chair is free from set-up start to cleanup end
(its opening hours minus live bookings with their buffers and approved blocks). Times already
past are left out. Without a chair, every active chair of the facility is tried.

**Booking** takes the patient, chair, dentist, optional assistant, start time, procedures
(catalogue codes and/or plan items of the patient's plans that are still open) and visit type
(`dental_visit`, `dental_emergency`, `dental_recall`, `dental_procedure`). It:

1. checks the chair is free for set-up, visit and cleanup (409 otherwise);
2. creates the core appointment (`appointmentType` `dental`) with the dentist as staff and the
   assistant as a preferred resource;
3. allocates the chair with `preparationStart` and `cleanupEnd`, so core keeps the buffers;
4. saves `plugin_dental.appointment_meta` (chair, dentist, assistant, procedures, minutes).

Core booking is not transactional; when step 3 or 4 fails the plugin cancels the core
appointment again. A visit booked from a recall or a waitlist entry marks it booked; cancelling
or a no-show opens it again.

**Chair board** (**Dental → Chair Board**, `/dental/chair-board`, `dental.board.read`): one
facility day, one column per chair on a 5-minute grid, with closed hours shaded, set-up and
cleanup hatched, blocks and emergency holds, and a red line for now. It refreshes every 30
seconds. Each visit shows its next step (`dental.board.update`): Confirm, Check in, Seat in
chair, Complete, plus No-show; Move and Cancel need `dental.schedule.book`. Seating the patient
opens a dental encounter of the visit type (core `POST /encounters`, linked to the appointment)
when the visit has none, and the card then links to its charting page. Completing a visit
booked from a recall closes that recall. Bookings made in core without dental details show as
"Core booking" without actions.

**Emergency holds** keep chair time free: an approved core resource block of type `emergency`.
Booking with the hold's id lifts the block and books into it; it is restored if booking fails.
An unused hold is released `dental.scheduling.emergency_hold_release_minutes` before it starts,
when the board, free times or holds are next read by someone with core `schedule.delete`.
**Maintenance** blocks (core `maintenance` blocks, approved at once) take a chair out of booking
and can be removed from the board.

**Waitlist** (**Dental → Waitlist**, `/dental/waitlist`): patients waiting for a slot, with
procedures, length (from the procedures unless given), date window, times of day and priority.
Urgent entries come first. Entries can be booked, marked as offered, or removed with a reason;
the "fits in" filter shows entries no longer than a free gap.

**Recalls** (**Dental → Recalls**, `/dental/recalls`): when a patient is due back. Completing a
procedure sets the next recall (the first match wins):

| Codes | Recall | Interval |
|---|---|---|
| D-4910, D-4341, D-4342, D-4355, D-4260 | perio maintenance | 3 months |
| D-1110, D-1120 | hygiene | `dental.recall.default_interval_months` |
| D-0120, D-0150, D-0180 | exam | `dental.recall.default_interval_months` |
| D-8670 | ortho review | 1 month |

A new recall closes the patient's open recalls it replaces (perio maintenance replaces hygiene
and exam; hygiene replaces exam). Staff can add a recall by hand (one open recall per kind), log
contact attempts (phone, SMS, email, WhatsApp, in person, letter, with the outcome), book it or
cancel it with a reason. The list shows overdue, due within 30 days, or later.

## Patient page

The plugin adds a **Dental** tab to the patient page (`/patients/:id?tab=dental`) through the
`patientExtensions.tabs` slot. The tab needs `dental.alert.read`. The medical alert banner is
pinned on top, followed by sub-tabs **Chart** (`dental.chart.read`), **Perio**
(`dental.perio.read`), **Treatment** (all diagnoses, procedures with their charge state, and
prescriptions; `dental.clinical.read`), **Plans** (`dental.plan.read`), **Images**
(`dental.image.read`), **Consents** (`dental.consent.read`), **Lab** (`dental.lab.read`),
**Finance** (`dental.billing.read`), **Visits** (dental visits with their next step, waitlist
entries and recalls, with **Book visit**, **Add to waitlist** and **Add recall**;
`dental.schedule.read`) and **Medical alerts**. `?dentalTab=<key>` (for example `plans`) opens a
sub-tab directly. Write actions are hidden without the
matching permission, and the API enforces it either way.

**Start dental visit** (shown with `encounter.create` and `dental.clinical.write`) asks for the
visit type and the clinician, creates an ambulatory encounter in progress from now, and opens
its charting page.

## Encounter panel

On the charting page of an encounter whose type starts with `dental_`, the plugin's charting
panel (`encounterExtensions.chartingPanels`, needs `dental.clinical.read`) shows the alert
banner, a compact odontogram where teeth are picked by clicking, **Add diagnosis** and **Add
procedure** for the picked teeth, the encounter's diagnoses and procedures (complete several at
once, cancel, resolve, entered in error), **From treatment plan** (accepted items of the
patient's active plans, each with **Order**), its prescriptions (**New prescription** with
`dental.rx.write`, each with **Print**) and its images (uploads default to the picked teeth).
Other encounter types do not show the panel.

## Encounter types

The plugin registers `dental_visit`, `dental_emergency`, `dental_recall` and
`dental_procedure`. `POST /api/v1/encounters` accepts these as `encounterType` while the plugin
is loaded.

## Permissions and roles

The manifest declares 36 `dental.*` permissions: `read`/`write` for chart, perio, alert,
clinical, plan, consent, image, lab, billing, schedule, board, reports and catalog, plus
`dental.procedure.complete`, `dental.plan.approve`, `dental.plan.present`,
`dental.consent.capture`, `dental.rx.write`, `dental.billing.post`, `dental.schedule.book`,
`dental.schedule.manage`, `dental.board.update` and `dental.recall.manage`.

`seed/plugins/dental/01-foundation-rbac.sql` creates five roles for the demo tenant. Each copies
the core permissions of a base role, then adds dental ones:

| Role | Core permissions from | Dental permissions |
|---|---|---|
| `dentist` | physician | all except `plan.approve` and `catalog.write` |
| `dental_specialist` | physician | all except `catalog.write` (approves treatment plans) |
| `hygienist` | nurse | chart, perio, alerts, clinical, procedure completion, images, consent capture, board, recalls; plan read only |
| `dental_assistant` | nurse | perio entry, images, consent capture, lab cases, board; others read only |
| `dental_front_office` | receptionist | scheduling, board, recalls, billing post, plan presentation, reports |

`super_admin` and `tenant_admin` get every dental permission.

Diagnoses and procedures are written to core with the caller's token, so the caller also needs
the core permissions. The seed grants `diagnosis.read/create/update/delete` and
`clinical_order.read/create/update/cancel` to `dentist`, `dental_specialist` and `hygienist`
(nurse has none of these, and physician lacks `diagnosis.delete`). Consent capture writes a core
patient consent, so the seed also grants `consent.read/create/update` to `dentist`,
`dental_specialist`, `hygienist` and `dental_assistant`. Prescriptions are core prescriptions,
so issuing one also needs core `prescription.create`, which `dentist` and `dental_specialist`
have from physician. Billing calls RCM, whose endpoints do not check permissions; the plugin
requires `dental.billing.post` itself before posting. Hygienists have no
`encounter.create`, so they record work in encounters a dentist or the front desk started.

Scheduling also goes through core with the caller's token: booking needs `appointment.create`
and `appointment.update` (chair allocation), Move `appointment.reschedule`, Cancel
`appointment.cancel`, board steps `appointment.checkin` or `appointment.update`, seating
`encounter.create`, chair hours `schedule.create`/`schedule.delete` and Foundation
`space.manage`, holds and blocks `schedule.create`, `schedule.update` and `schedule.delete`.
The seed grants `appointment.reschedule`, `appointment.checkin` and `schedule.delete` to
`dentist` and `dental_specialist`, and `schedule.create/update/delete` to
`dental_front_office`.

## Configuration keys

Declared in the manifest and created in `instance_configs` on install:

| Key | Default | Use |
|---|---|---|
| `feature.nav.dental` | `false` | Set by plugin activation; shows the Dental navigation |
| `dental.chart.default_numbering` | `FDI` | Numbering shown by default (`FDI`, `UNIVERSAL`, `PALMER`) |
| `dental.plan.require_specialist_approval_over` | `0` | Plans above this estimate (minor units) need specialist approval; 0 = off |
| `dental.scheduling.default_cleanup_minutes` | `10` | Chair cleanup when a procedure has none |
| `dental.scheduling.emergency_hold_release_minutes` | `60` | Release unused emergency holds this long before start |
| `dental.recall.default_interval_months` | `6` | Default recall interval |
| `dental.billing.auto_post_on_complete` | `true` | Post the RCM charge when a procedure is completed |
| `dental.consent.minor_age_years` | `18` | Below this age a guardian signs consent |
| `dental.perio.pocket_alert_mm` | `5` | Highlight probing depths at or above this |

`feature.nav.dental`, `dental.chart.default_numbering`, `dental.perio.pocket_alert_mm`,
`dental.plan.require_specialist_approval_over`, `dental.consent.minor_age_years` and
`dental.billing.auto_post_on_complete` and the scheduling and recall keys are all used. The
scheduling screens also read `locale.timezone`. The plugin resolves them through Foundation
`/api/v1/configs/resolve` and caches each value for 60 seconds.

## Setup (local)

```bash
# 1. Plugin schema and tables (zeal_clinical)
docker exec zeal-postgres psql -U zeal_user -d zeal_clinical -c "CREATE SCHEMA IF NOT EXISTS plugin_dental"
cd plugins/dental && npm install && CLINICAL_DATABASE_URL=<clinical url> npm run db:push

# 2. Restart clinical; the log should show "Loaded plugin 'dental' v0.1.0"

# 3. Install and activate (super admin token)
curl -X POST http://localhost:3010/api/v1/plugins/install -H "Authorization: Bearer <token>" \
  -H "x-tenant-id: <tenant>" -H "Content-Type: application/json" -d '{"packagePath":"./plugins/dental"}'
curl -X PUT http://localhost:3010/api/v1/plugins/dental/activate -H "Authorization: Bearer <token>" \
  -H "x-tenant-id: <tenant>" -H "Content-Type: application/json" -d '{"tenantId":"<tenant>"}'

# 4. Seeds: four chairs, roles and grants, six demo dental staff (foundation); chair settings,
#    chair and staff working hours (Mon–Sat), the catalogue, Rx and instruction templates, lab vendors,
#    dental ICD-10 codes, exam forms, consent templates and dental medicines (clinical);
#    RCM billing items for the D-codes and the lab fee (rcm)
cd seed && ./run-seeds.sh foundation && ./run-seeds.sh clinical && ./run-seeds.sh rcm
```

`run-seeds.sh` skips `plugins/dental/10-catalog.sql` and `11-core-clinical-master.sql` with a
message when the `plugin_dental` schema does not exist yet. All dental seeds are idempotent;
`30-rcm-billing.sql` updates billing items that already exist. Foundation caches each user's permissions for about 5 minutes, so new
grants reach tokens after that.

Tests: `cd plugins/dental && npm test` (rules and helpers, `node:test`) and
`cd frontend && npx jest src/plugins/dental` (rule-copy sync, perio grid layout and keyboard entry).

The clinical service loads the plugin backend once at startup: restart it after changing
`plugins/dental/backend`.
