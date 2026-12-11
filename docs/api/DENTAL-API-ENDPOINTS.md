# Dental Plugin — API Endpoints

**Base path:** `/api/v1/plugins/dental`
**Service:** Clinical (default port 3011)
**Auth:** Bearer JWT on every endpoint; the listed permission is required.
**Headers:** `x-tenant-id` (and `x-facility-id` where the caller has one).
**Plugin guard:** the plugin must be activated for the tenant (`PUT /api/v1/plugins/dental/activate`
on Foundation); otherwise every endpoint returns 403.

Feature behaviour: [DENTAL-PLUGIN.md](../features/dental/DENTAL-PLUGIN.md).

## Conventions

- Responses are `{ "success": true, "data": ... }`. Lists add
  `"pagination": { "page", "limit", "total" }`.
- `page` (default 1) and `limit` (default 50, max 500) must be whole numbers, otherwise 400.
- `search` is a case-insensitive substring match; `%`, `_` and `\` match literally.
- Ids in the path must be UUID-shaped, otherwise 400. Records of another tenant return 404.
- Rule violations (bad tooth number, bad surface, unknown alert or chart code, out-of-range
  perio value, bad catalogue entry, procedure site, material, canal or image metadata)
  return 400 with a message that says what is wrong.
- Money is in minor units (integer); teeth are FDI numbers.

---

## Catalogue

### `GET /catalog/reference` — `dental.catalog.read`

Fixed lists the UI needs.

```json
{ "categories": ["diagnostic", "preventive", "..."],
  "alerts": [{ "code": "anticoagulant", "label": "Anticoagulant / antiplatelet therapy",
               "category": "medication", "defaultSeverity": "critical" }] }
```

### `GET /catalog/procedures` — `dental.catalog.read`

Query: `category`, `search` (code, name, external code), `includeInactive=true`, `page`, `limit`.
Sorted by code. Inactive entries are hidden unless `includeInactive=true`.

### `GET /catalog/procedures/:id` — `dental.catalog.read`

### `POST /catalog/procedures` — `dental.catalog.write`

```json
{ "code": "D-2391", "name": "Composite restoration, one surface, posterior",
  "category": "restorative", "toothScope": "surface",
  "resultingCondition": "restoration_composite", "billingCode": "D-2391",
  "listPriceMinor": 180000, "currency": "INR",
  "prepMinutes": 5, "baseMinutes": 35, "perToothMinutes": 0, "cleanupMinutes": 10,
  "consentTemplateCode": null, "requiresLab": false, "requiresLotCapture": false, "active": true }
```

- `code` must match `D-` plus 4 digits (lower case is upper-cased). Duplicate code → 409.
- `toothScope`: `tooth`, `surface`, `quadrant`, `arch`, `mouth`, `multi_tooth`. `surface` sets
  `requiresSurfaces` to true; `requiresSurfaces` is refused on other scopes except `tooth`.
- Minutes are whole numbers (prep, per-tooth and cleanup up to 120, base up to 480);
  `baseMinutes` or `perToothMinutes` must be more than 0.
- `currency` is a 3-letter code; `listPriceMinor` a whole number, 0 or more.

### `PUT /catalog/procedures/:id` — `dental.catalog.write`

Same body; fields left out keep their current value. `code` cannot change. Use
`"active": false` to retire an entry.

---

## Medical alerts

### `GET /patients/:patientId/alerts` — `dental.alert.read`

```json
{ "alerts": [{ "id": "…", "patientId": "…", "code": "anticoagulant",
               "label": "Anticoagulant / antiplatelet therapy", "category": "medication",
               "severity": "critical", "note": "Warfarin 5 mg", "active": true,
               "updatedAt": "…", "updatedBy": "…" }],
  "lastReview": { "id": "…", "snapshot": [{ "code": "anticoagulant", "severity": "critical", "note": "Warfarin 5 mg" }],
                  "notes": null, "reviewedBy": "…", "reviewedAt": "…", "encounterId": null } }
```

Active alerts come first (critical, then caution, then info), then resolved ones. Unknown
patient → 404.

### `POST /patients/:patientId/alerts` — `dental.alert.write`

`{ "code": "anticoagulant", "severity": "critical", "note": "Warfarin 5 mg", "active": true }`

Creates the alert, or updates it if the patient already has this code. `severity` defaults to
the code's default (`info`, `caution`, `critical`). `other` requires `note`. Notes are trimmed and
cut at 1000 characters.

### `PATCH /alerts/:id` — `dental.alert.write`

`{ "severity": "caution", "note": "Apixaban", "active": false }` — any subset. `active: false`
resolves the alert.

### `POST /patients/:patientId/alerts/review` — `dental.alert.write`

`{ "notes": "Reviewed with patient", "encounterId": "optional" }`. Stores a snapshot of the
active alerts with the reviewer and time; returns the review.

### `GET /patients/:patientId/alerts/reviews` — `dental.alert.read`

The latest 50 reviews, newest first.

---

## Chart

Teeth are FDI numbers. Surfaces follow the rules in
[DENTAL-PLUGIN.md](../features/dental/DENTAL-PLUGIN.md#tooth-numbering-and-surfaces).
Unknown patient → 404. An `encounterId` must belong to the patient, otherwise 400.

### `GET /chart/codes` — `dental.chart.read`

The 25 chart codes: `{ code, label, kind, surfaces, root? }`, where `kind` is `condition`,
`restoration`, `absence` or `replacement`, and `surfaces` is `required`, `optional` or `none`.

### `GET /patients/:patientId/chart` — `dental.chart.read`

Query: `asOf` (ISO date-time, optional) shows the chart as it was then.

```json
{ "patient": { "id": "…", "mrn": "MRN-2025-001", "displayName": "…", "ageYears": 41 },
  "asOf": "2026-12-11T04:18:00.000Z",
  "dentition": { "kind": "permanent", "eruptedPermanent": [] },
  "toothStatuses": [{ "tooth": 75, "status": "erupted" }],
  "teeth": [{ "tooth": 36, "presence": "present", "codes": [], "surfaces": { "M": ["caries"], "O": ["caries"] }, "entryIds": ["…"] }],
  "entries": [{ "id": "…", "tooth": 36, "code": "caries", "surfaces": "MO", "bridgeGroupId": null,
                "status": "present", "notes": null, "recordedAt": "…", "recordedBy": "…",
                "encounterId": null, "procedureId": null, "resolvedAt": null, "resolvedBy": null,
                "resolutionReason": null }],
  "settings": { "defaultNumbering": "FDI" } }
```

`teeth` lists only teeth with findings: `codes` are whole-tooth findings (crown, root canal,
missing …) and `surfaces` maps each surface to its findings. `presence` is `present`, `missing`,
`implant` or `pontic`. `entries` are the findings active at `asOf`.
`dentition.kind` is `permanent`, `mixed` or `primary`, from the patient's age and tooth statuses.

### `GET /patients/:patientId/chart/history` — `dental.chart.read`

Query: `tooth` (optional). Every finding, including resolved and entered-in-error ones, newest first.

### `POST /patients/:patientId/chart/entries` — `dental.chart.write`

```json
{ "encounterId": "optional",
  "entries": [{ "tooth": 36, "code": "caries", "surfaces": "mo", "notes": "optional", "recordedAt": "optional ISO" }] }
```

- 1–64 entries, saved together or not at all. Returns the created entries.
- Surfaces are normalised (`mo` → `MO`, `F` → `B`, `L` → `P` on upper teeth). A code with
  `surfaces: required` needs at least one; `none` refuses any.
- `recordedAt` defaults to now, may be in the past, and may not be more than 5 minutes in the future.
- `bridge_abutment` and `bridge_pontic` entries in one request form one bridge: at least one of
  each, all in the same arch, no tooth twice.

### `POST /chart/entries/:id/resolve` — `dental.chart.write`

`{ "reason": "optional" }`. Closes the finding from now on. Already closed → 400.

### `POST /chart/entries/:id/entered-in-error` — `dental.chart.write`

`{ "reason": "required" }`. Removes the finding from every point in time. For a bridge member
both endpoints close the whole bridge group.

### `PUT /patients/:patientId/chart/teeth/:tooth/status` — `dental.chart.write`

`{ "status": "erupted" | "unerupted" | "exfoliated" | "congenitally_missing" | null }`.
`null` clears the status.

### `GET /patients/:patientId/chart/snapshots` — `dental.chart.read`

Snapshots, newest first: `{ id, patientId, encounterId, label, takenAt, takenBy }`.

### `POST /patients/:patientId/chart/snapshots` — `dental.chart.write`

`{ "label": "optional, up to 200 characters", "encounterId": "optional" }`. Stores the current
computed chart. The label defaults to `Chart <date>`.

### `GET /patients/:patientId/chart/compare` — `dental.chart.read`

Query: `from` (required) and `to` (optional, default now). Each is a snapshot id or an ISO
date-time.

```json
{ "from": { "label": "Before treatment", "at": "…" }, "to": { "label": "2026-12-11", "at": "…" },
  "changes": [{ "tooth": 36, "added": ["restoration_composite"], "removed": ["caries"] }] }
```

---

## Perio

Sites are `DB`, `B`, `MB`, `DL`, `L`, `ML` on permanent teeth only. A final exam cannot be
changed: every write to it returns 400.

### `GET /patients/:patientId/perio-exams` — `dental.perio.read`

Exams, newest first: `{ id, patientId, encounterId, examDate, status, examinerId, notes, summary, finalizedAt, finalizedBy }`.
`status` is `draft` or `final`.

### `POST /patients/:patientId/perio-exams` — `dental.perio.write`

`{ "encounterId": "optional", "examDate": "optional ISO", "notes": "optional" }`. Creates a
draft and marks teeth missing that the chart shows as missing, extracted or pontic. Returns the
exam with `sites` and `teeth`.

### `GET /perio-exams/:id` — `dental.perio.read`

The exam with `sites` (`{ tooth, site, probingDepth, gingivalMargin, cal, bleeding, suppuration, plaque }`)
and `teeth` (`{ tooth, missing, mobility, furcation: { "B": 2 } }`).

### `PATCH /perio-exams/:id` — `dental.perio.write`

`{ "examDate": "ISO", "notes": "…" }`, either or both.

### `PUT /perio-exams/:id/sites` — `dental.perio.write`

`{ "sites": [{ "tooth": 16, "site": "MB", "probingDepth": 5, "gingivalMargin": -1, "bleeding": true }] }`

- 1–192 sites; each one sent replaces that site. Sites not sent are unchanged.
- `probingDepth` 0–15 and `gingivalMargin` −10 to 15, whole numbers or `null`. `cal` is
  calculated (PD + GM) and ignored if sent.
- Returns `{ "saved": 1, "summary": { … } }`.

### `PUT /perio-exams/:id/teeth` — `dental.perio.write`

`{ "teeth": [{ "tooth": 16, "missing": false, "mobility": 1, "furcation": { "B": 2 } }] }`

1–32 teeth. `mobility` 0–3 or `null`; furcation grades 1–3, only on entrances the tooth has.
Returns `{ saved, summary }`.

### `POST /perio-exams/:id/finalize` — `dental.perio.write`

Locks the exam. Needs at least one probing depth, otherwise 400.

### `DELETE /perio-exams/:id` — `dental.perio.write`

Deletes a draft with its sites and teeth. A final exam → 400.

### `GET /patients/:patientId/perio-exams/compare` — `dental.perio.read`

Query: `from` and `to` (exam ids of this patient). Sites whose CAL (or PD when CAL is missing)
changed by 2 mm or more:

```json
{ "from": { "id": "…", "examDate": "…", "status": "final", "summary": { … } },
  "to":   { "id": "…", "examDate": "…", "status": "draft", "summary": { … } },
  "worse":  [{ "tooth": 16, "site": "B", "probingDepth": [3, 6], "cal": [3, 6], "delta": 3 }],
  "better": [] }
```

`summary` fields: `teeth`, `sitesRecorded`, `meanProbingDepth`, `meanCal`, `maxProbingDepth`,
`bleedingPercent`, `plaquePercent`, `sites4mmPlus`, `sitesAtOrAboveAlert`, `mobileTeeth`,
`furcationTeeth`, and `pocketAlertMm` (the threshold used).

---

## Clinical: diagnoses and procedures

These endpoints write core records with the caller's token: the caller also needs the core
permissions (`diagnosis.*`, `clinical_order.*`). A core 4xx is returned as is; core unreachable
or 5xx → 502. The encounter must belong to the patient and not be `cancelled` or
`entered-in-error`.

### `GET /clinical/reference` — `dental.clinical.read`

`{ diagnoses: [{ code, label, group }], materialKinds, canals, obturationMethods }`.

### `GET /patients/:patientId/diagnoses` — `dental.clinical.read`

Query: `encounterId`, `tooth` (FDI), `status` (`active`, `resolved`, `entered_in_error`; by
default entered-in-error rows are hidden). Rows: `id`, `patientId`, `encounterId`,
`encounterDiagnosisId` (core), `icdCode`, `label`, `diagnosisType`, `teeth`, `status`, `notes`,
`statusReason`, audit fields.

### `POST /patients/:patientId/diagnoses` — `dental.clinical.write`

```json
{ "encounterId": "…", "icdCode": "K02.1", "teeth": [36], "diagnosisType": "primary",
  "notes": "…", "label": "only for codes outside the reference list", "staffId": "optional" }
```

`diagnosisType`: `primary`, `secondary`, `rule_out`, `differential`. `staffId` defaults to the
encounter's clinician. Creates the core diagnosis, then the dental row → 201.

### `PATCH /diagnoses/:id` — `dental.clinical.write`

Any of `teeth`, `notes`, `status` (`active` | `resolved`). Plugin only.

### `POST /diagnoses/:id/entered-in-error` — `dental.clinical.write`

`{ "reason": "…" }` (required). Deletes the core diagnosis (already gone is fine). 400 while a
procedure that is not cancelled links to it.

### `GET /patients/:patientId/procedures` — `dental.clinical.read`

Query: `encounterId`, `tooth`, `status` (`ordered`, `completed`, `cancelled`). Rows: `id`,
`encounterId`, `clinicalOrderId`, `catalogId`, `diagnosisId`, `code`, `name`, `teeth`,
`surfaces`, `quadrant`, `arch`, `status`, `notes`, `performedBy`, `completedAt`, `completedBy`,
`completionNotes`, `chartEntryIds`, `orderSynced`, `chargeId`, `chargeStatus`
(`not_posted`, `posting`, `posted`, `failed`), `chargeError`, `chargeAmountMinor`,
`chargeCurrency`, `chargedAt`, plus the catalogue's `category`, `requiresLotCapture`,
`requiresLab` and `resultingCondition`.

### `GET /procedures/:id` — `dental.clinical.read`

One procedure with `materials` (`kind`, `manufacturer`, `product`, `lotNumber`, `serialNumber`,
`expiryDate` `YYYY-MM-DD`, `tooth`, `notes`) and `canals` (`tooth`, `canal`,
`workingLengthMm`, `referencePoint`, `masterApicalFile`, `taper`, `obturation`, `notes`).

### `POST /patients/:patientId/procedures` — `dental.clinical.write`

```json
{ "encounterId": "…", "code": "D-2392", "teeth": [36], "surfaces": "MO",
  "quadrant": null, "arch": null, "diagnosisId": "optional", "priority": "routine",
  "notes": "…", "staffId": "optional" }
```

`catalogId` may be given instead of `code`. The site must fit the entry's tooth scope (see
DENTAL-PLUGIN.md). Creates the core clinical order (`procedure`, `LOCAL` code), then the
dental row → 201. If the dental insert fails the core order is cancelled.

### `POST /patients/:patientId/procedures/complete` — `dental.procedure.complete`

```json
{ "performedBy": "optional staff id",
  "items": [{
    "procedureId": "…", "notes": "…",
    "materials": [{ "kind": "implant", "manufacturer": "…", "product": "…",
                    "lotNumber": "L123", "expiryDate": "2028-01-31", "tooth": 26 }],
    "canals": [{ "tooth": 46, "canal": "MB", "workingLengthMm": 21.5, "referencePoint": "MB cusp",
                 "masterApicalFile": 25, "taper": ".06", "obturation": "warm_vertical" }]
  }] }
```

All items are validated first (status `ordered`, lot capture, materials on the procedure's teeth,
canals, chart result, bridge completeness across items). Core orders are then marked completed,
and one transaction adds chart entries, resolves treated findings, stores materials and canals and
completes the procedures. Then, when `dental.billing.auto_post_on_complete` is on and the
caller has `dental.billing.post`, each procedure's RCM charge is posted; a billing failure does
not fail the call and is returned in that procedure's `chargeStatus: failed` and `chargeError`.
Hygiene, perio maintenance, exam and ortho review codes also set the patient's next recall
(see Recalls); a recall failure is logged and does not fail the call.
Returns the completed procedures. 400 on any rule failure or a cancelled/missing core order;
409 if another request completed one first.

### `POST /procedures/:id/cancel` — `dental.clinical.write`

`{ "reason": "…" }` (required). Only `ordered` procedures; cancels the core order unless it is
already cancelled. A completed core order → 400.

---

## Images

### `GET /images/reference` — `dental.image.read`

`{ modalities, extensions, maxBytes }`.

### `GET /patients/:patientId/images` — `dental.image.read`

Query: `tooth`, `modality`, `encounterId`, `includeErrors=true`. Rows: `id`, `patientId`,
`encounterId`, `modality`, `teeth`, `takenAt`, `fileName`, `mimeType`, `sizeBytes`,
`doseValue`, `doseUnit`, `notes`, `status`, `statusReason`, `uploadedBy`, audit fields, `url`
(core `/api/v1/files/plugin-dental/<tenant>/<patient>/<file>`, fetch it with the auth headers)
and `previewable` (JPEG, PNG, WebP).

### `GET /images/:id` — `dental.image.read`

### `POST /patients/:patientId/images` — `dental.image.write`

`multipart/form-data`: `file` (one file, ≤ 200 MB; jpg, jpeg, png, webp, tif, tiff, dcm, stl,
ply, zip, pdf), `modality`, `takenAt` (ISO, not in the future), `teeth` (`"36 37"` or array),
`encounterId`, `doseValue` and `doseUnit` (`uSv`, `mGy`, `mGy·cm²`; radiographs only), `notes`
→ 201. Needs `STORAGE_PROVIDER=local` (otherwise 500).

### `PATCH /images/:id` — `dental.image.write`

Any of `modality`, `teeth`, `takenAt`, `doseValue`, `doseUnit`, `notes`.

### `POST /images/:id/entered-in-error` — `dental.image.write`

`{ "reason": "…" }` (required). Hides the image from lists; the file is kept.

## Treatment plans

Status flow and estimate rules: see DENTAL-PLUGIN.md, "Treatment plans". Every plan response
(`GET`, edits and actions) is the full plan: plan fields (`id`, `patientId`, `planGroupId`,
`version`, `supersedesId`, `title`, `notes`, `status`, `phases` [{`phase`, `name`}],
`currency`, `estimateStale`, `totalMinMinor`, `totalMaxMinor`, `acceptedMinor`,
`estimatedAt`, `approvalRequired`, `submittedAt`, `approvedAt`, `approvedBy`, `presentedAt`,
`decidedAt`, `statusReason`) plus `items` (with `quantity`, `grossMinor`, `netMinor`,
`unitPriceMinor`, `priceSource` `fee_schedule|list_price|manual|none`), `totals`
(`totalMinMinor`, `totalMaxMinor`, `acceptedMinor`, `completedMinor`, `unpricedItems`, per-phase
`phases`), `events` and `versions`. Amounts are integer minor units. A status that does not
allow the action returns 400.

### `GET /plans/reference` — `dental.plan.read`

`urgencies` (`urgent`, `soon`, `routine`, `elective`) and `decisions` (`accepted`, `declined`, `deferred`).

### `GET /plans/pending-approval` — `dental.plan.approve`

Plans in `pending_approval`, oldest first, with `patientName` and `mrn`.

### `GET /patients/:patientId/plans` — `dental.plan.read`

Query: `status`, `includeSuperseded=true`. Plan fields plus `itemCount`; superseded versions are
left out unless asked for.

### `POST /patients/:patientId/plans` — `dental.plan.write`

```json
{ "title": "Full mouth rehabilitation", "notes": "optional", "encounterId": "optional",
  "phases": [{ "name": "Urgent care" }, { "name": "Restorative" }] }
```

→ 201, a `draft`. Phases default to one phase "Treatment"; at most 10.

### `GET /plans/:id` — `dental.plan.read` · `PATCH /plans/:id` — `dental.plan.write`

PATCH takes `title`, `notes`, `phases` (draft only; a phase that still has items cannot be removed).

### `POST /plans/:id/items` — `dental.plan.write`

```json
{ "catalogId": "…", "teeth": [46], "surfaces": "", "quadrant": null, "arch": null,
  "diagnosisId": "optional", "phase": 1, "urgency": "routine", "alternativeGroup": "A",
  "discountMinor": 0, "unitPriceMinor": null, "notes": "optional" }
```

Draft only. The site is checked as for procedures. `unitPriceMinor` set by hand makes
`priceSource: manual`. Any item change marks the estimate stale.

### `PATCH /plan-items/:id` · `DELETE /plan-items/:id` — `dental.plan.write`

Same fields as above (draft only).

### `POST /plans/:id/estimate` — `dental.plan.write`

Prices the items (RCM fee schedule → list price → none) and stores the totals. The response
adds `warnings` (unpriced items, RCM unavailable). Refused when the items' prices are in more
than one currency.

### `POST /plans/:id/submit` — `dental.plan.write`

Needs a fresh estimate and no unpriced items. → `pending_approval` when the maximum is over
`dental.plan.require_specialist_approval_over`, else `approved`.

### `POST /plans/:id/approve` · `POST /plans/:id/reject` — `dental.plan.approve`

Reject needs `{ "reason": "…" }` and returns the plan to `draft`.

### `POST /plans/:id/present` — `dental.plan.present`

`approved` → `presented`.

### `POST /plans/:id/decisions` — `dental.plan.present`

```json
{ "decisions": [{ "itemId": "…", "decision": "accepted" }, { "itemId": "…", "decision": "declined" }] }
```

Every open item needs a decision; at most one item per alternative group can be accepted.
Allowed while the plan is `presented`, `accepted`, `partially_accepted` or `declined` and
nothing has been ordered.

### `POST /plan-items/:id/order` — `dental.clinical.write`

`{ "encounterId": "…", "notes": "optional" }`. The item must be `accepted`. Creates the
procedure (and its core clinical order) linked to the item → `{ plan, procedure }`; the item
becomes `ordered` and the plan `in_progress`. Completing the procedure completes the item;
cancelling it returns the item to `accepted`.

### `POST /plans/:id/revise` — `dental.plan.write`

`{ "reason": "optional" }`. Refused while an item is ordered. Returns the new `draft` version;
the old one becomes `superseded`.

### `POST /plans/:id/cancel` — `dental.plan.write`

`{ "reason": "…" }` (required).

## Consent

### `GET /consent/reference` — `dental.consent.read`

`languages` (`en`, `ar`, `hi`, `ml`), `guardianRelations`, `maxSignatureBytes` (524288) and
`minorAgeYears` (config `dental.consent.minor_age_years` for the caller's facility).

### `GET /consent/templates` — `dental.consent.read`

Query: `language`, `planId`. Core consent templates whose code is used by a catalogue entry,
rendered in the language (English when missing): `templateCode`, `consentType`, `version`,
`requiresWitness`, `language`, `languages`, `title`, `description`, `content`, `legalText`,
`catalogCodes`. With `planId` only the templates the plan's open items need, with
`planProcedureCodes` and `capturedForPlan`, plus `missingTemplates` (codes named in the
catalogue without a template).

### `GET /patients/:patientId/consents` — `dental.consent.read`

Query: `planId`. Newest first. Fields: `id`, `patientConsentId` (core), `planId`,
`encounterId`, `templateCode`, `templateVersion`, `consentType`, `language`, `title`,
`procedureCodes`, `contentHash`, `photoUseConsent`, `signer` (`patient`, `guardian`),
`guardianName`, `guardianRelation`, `guardianIdNumber`, `witnessStaffId`, `status`
(`granted`, `revoked`), `revokedAt`, `revokeReason`, `capturedBy`, `capturedAt`,
`signatureUrl`, `witnessSignatureUrl`.

### `GET /consents/:id` — `dental.consent.read`

One consent plus `template` (the wording as rendered for its language).

### `POST /patients/:patientId/consents` — `dental.consent.capture`

`multipart/form-data` (signatures do not fit the 100 KB JSON limit):

| Field | |
|---|---|
| `templateCode`, `language` | required |
| `planId`, `encounterId` | optional; must belong to the patient |
| `procedureCodes` | comma-separated; must be covered by the template (default: the plan's codes) |
| `photoUseConsent` | `true` / `false` |
| `signer` | `patient` or `guardian`; below the minor age only `guardian` |
| `guardianName`, `guardianRelation`, `guardianIdNumber` | name and relation required for a guardian |
| `signature` | PNG file, ≤ 512 KB, required |
| `witnessStaffId`, `witnessSignature` | required when the template `requiresWitness` |

→ 201. Stores the PNGs under `plugin-dental/<tenantId>/<patientId>/consents/`, creates the
core patient consent (`POST /patients/:id/consents`, `captureMethod: digital_signature`,
`linkedEntityType: procedure`, `linkedEntityId` = this record's id) with the caller's token —
so the caller also needs core `consent.create` — then the dental record. Invalid input → 400.

### `POST /consents/:id/revoke` — `dental.consent.capture`

`{ "reason": "…" }` (required). Revokes the core consent, then the dental record.

## Billing

Charges are written to RCM (`/api/v1/charges`) with the caller's headers. Amounts here are
minor units; RCM stores major units.

### `POST /procedures/:id/post-charge` — `dental.billing.post`

Posts (or retries) the RCM charge of a completed procedure. Price: accepted plan item (net of
discount) → RCM fee schedule (`INTERNAL`) → catalogue list price. If RCM already has a live
charge with this procedure's `sourceId` (the clinical order id) it is adopted instead of
creating another. Returns the procedure. 400 when the procedure is not completed, is already
charged, has no price, or RCM has no active billing item for its code (the error is also stored
as `chargeError`); 409 while another request is posting it.

### `GET /patients/:patientId/financial-summary` — `dental.billing.read`

```json
{ "currency": "INR", "rcmError": null,
  "ledger": { "balanceMinor": 0, "currency": "INR", "totalDebitsMinor": 0, "totalCreditsMinor": 0 },
  "charges": { "unbilledMinor": 0, "invoicedMinor": 0, "dentalUnbilledMinor": 0, "dentalInvoicedMinor": 0,
               "recent": [{ "id": "…", "date": "2026-12-11", "description": "…", "amountMinor": 240000,
                            "status": "unbilled", "dental": true, "notes": "Dental: …" }] },
  "plans": [{ "planId": "…", "title": "…", "version": 1, "status": "accepted", "currency": "INR",
              "remainingMinor": 0, "completedMinor": 0 }],
  "plannedRemainingMinor": 0,
  "notCharged": { "procedures": [ … ], "labCases": [ … ] },
  "procedures": [ … ] }
```

`ledger` is `null` until RCM has ledger entries for the patient; a negative balance is a
credit. `dental` marks charges whose `sourceId` is one of the patient's dental procedures or
lab cases. `plans` covers accepted, partly accepted and in-progress plans. `notCharged` lists
completed procedures and received lab cases with a fee that are not `posted`. If RCM cannot be
reached, `rcmError` says why and the RCM parts are empty.

## Prescriptions

### `GET /rx/reference` — `dental.clinical.read`

`languages` (`en`, `ar`, `hi`, `ml`), `routes`, `templates` (`code`, `name`, `indication`,
`items` with `medicationCode` and the resolved `medicationId`, `instructionCodes`) and
`instructions` (`code`, `category`, English `title`, `languages` it is written in).

### `GET /rx/medications?search=` — `dental.clinical.read`

Core medication master rows (global and the tenant's) matching name, generic, brand or code;
at least 2 characters, at most 20 rows. Fields include `code`, `strength`, `route`,
`defaultFrequency`, `defaultDuration`, `interactions`, `contraindications`.

### `POST /patients/:patientId/rx/check` — `dental.clinical.read`

`{ "items": [{ "medicationId": "optional", "drugName": "…", "genericName": "optional" }] }` →
`{ "warnings": [{ "key", "severity": "high" | "moderate", "drug", "message" }],
"context": { "alerts", "allergies", "currentMedications" } }`. Warning keys are stable, so the
same warning keeps its key between checks.

### `POST /encounters/:encounterId/rx` — `dental.rx.write`

```json
{ "items": [{ "medicationId": "optional", "drugName": "Amoxicillin 500 mg", "genericName": "Amoxicillin",
              "dosage": "500 mg", "route": "oral", "frequency": "Three times a day",
              "duration": "5 days", "quantity": "15 capsules", "instructions": "After food" }],
  "templateCode": "RX-INFECTION", "instructionCodes": ["ANTIBIOTIC_COURSE"], "language": "ml",
  "prescriberStaffId": "optional (default: the encounter's primary clinician)", "prescriberName": "optional",
  "notes": "optional", "acknowledgedWarnings": ["allergy:penicillin:amoxicillin"] }
```

1–10 items; `route` is one of the reference routes. The server recomputes the warnings; any
key not in `acknowledgedWarnings` → 400 `{ "message", "warnings": [ … ] }`. Then it creates the
core prescription (`POST /api/v1/prescription-headers` with the caller's token, so core
`prescription.create` is needed; `drugCode` = the medication's code, or `DENTAL-<NAME>` with
code system `local`; Arabic directions go in `instructionsAr`) and the dental record → 201 with
the record as `GET /rx/:id` returns it. If the dental insert fails the core prescription is
cancelled. 400 for a closed encounter, unknown language or instruction code.

### `GET /patients/:patientId/rx?encounterId=` — `dental.clinical.read`

The patient's dental prescriptions, newest first: `prescriptionId`, `prescriptionNumber`,
`prescriptionStatus` (from core), `templateCode`, `items`, `warnings`, `acknowledgedWarnings`,
`instructionCodes`, `language`, `prescriberStaffId`, `notes`, `issuedBy`, `issuedAt`.

### `GET /rx/:id` — `dental.clinical.read`

One prescription plus `patient` (`mrn`, `displayName`, `ageYears`) and `instructions`
rendered in its language (`code`, `category`, `language` actually used, `title`, `body`).

## Lab cases

### `GET /lab/reference` — `dental.lab.read`

`workTypes`, `materials`, `shades`, `statuses`.

### `GET /lab/vendors?includeInactive=true` — `dental.lab.read`

Labs with `turnaroundDays`, `active` and `openCases` (cases at the lab now).

### `POST /lab/vendors` · `PATCH /lab/vendors/:id` — `dental.lab.write`

`{ "name", "contactName", "phone", "email", "address", "turnaroundDays": 1–90 }`; PATCH also
takes `active`. A duplicate name → 409.

### `GET /lab-cases` — `dental.lab.read`

Tenant worklist. Query: `status` (`open` = not fitted, remade or cancelled — the default;
`all`; or one status), `vendorId`, `overdue=true`, `search` (patient name, MRN or case number),
`page`, `limit` (default 25). Returns `{ "items", "total", "page", "limit" }` inside `data`.

### `GET /patients/:patientId/lab-cases` — `dental.lab.read`

The patient's cases. Each case: `id`, `caseNumber`, `patientId`, `encounterId`, `procedureId`,
`vendorId`, `remakeOfId`, `workType`, `teeth`, `shade`, `material`, `instructions`, `dueDate`
(`YYYY-MM-DD`), `status`, `statusReason`, `sentAt`, `receivedAt`, `triedInAt`, `fittedAt`,
`labFeeMinor`, `currency`, `chargeId`, `chargeStatus`, `chargeError`, `vendorName`,
`patientName`, `mrn`, `procedureCode`, `procedureName`, `overdue`, `actions` (what the status
allows: `edit`, `send`, `receive`, `try_in`, `fit`, `remake`, `cancel`).

### `POST /patients/:patientId/lab-cases` — `dental.lab.write`

```json
{ "vendorId": "…", "procedureId": "optional", "encounterId": "optional", "workType": "crown",
  "teeth": [26], "shade": "A2", "material": "zirconia", "instructions": "…",
  "dueDate": "2026-12-20", "labFeeMinor": 300000 }
```

With `procedureId`, teeth and encounter default to the procedure's. Tooth-borne work needs
teeth. → 201 as a `draft`.

### `GET /lab-cases/:id` — `dental.lab.read`

One case plus `events` (`event`, `fromStatus`, `toStatus`, `reason`, `actorId`, `createdAt`) and
`remakes` (`id`, `caseNumber`, `status`).

### `PATCH /lab-cases/:id` — `dental.lab.write`

Any create field except `procedureId`; drafts only (otherwise 400).

### `POST /lab-cases/:id/{send|receive|try-in|fit|cancel}` — `dental.lab.write`

Moves the case on. `send` takes optional `dueDate` (default: today + the lab's turnaround when
the case has none). `cancel` needs `{ "reason" }`. `receive` also posts the lab fee
(`D-LABFEE`, `sourceType: manual`, `sourceId` = case id) when the fee is above 0 and the caller
has `dental.billing.post`; a billing failure is stored on the case (`chargeStatus: failed`,
`chargeError`) and the receipt stands. A step the status does not allow → 400.

### `POST /lab-cases/:id/remake` — `dental.lab.write`

`{ "reason": "…", "vendorId", "shade", "material", "instructions", "labFeeMinor" }` (only
`reason` required). The case becomes `remade` and a new draft is returned, linked by
`remakeOfId`, with the same work, `labFeeMinor` 0 unless given, and the reason in its
instructions.

### `POST /lab-cases/:id/post-charge` — `dental.billing.post`

Posts (or retries) the lab fee of a received, tried-in or fitted case. 400 when the
case has no fee, is not received yet or is already charged.

---

## Chairs and scheduling

The facility is the body's or query's `facilityId`, else the `x-facility-id` header (400 when
neither is given). Times are ISO instants; `date` is a facility-local `YYYY-MM-DD`. Core
scheduling calls are made with the caller's token, so core permissions apply too (see
DENTAL-PLUGIN.md, Permissions and roles); core 4xx answers are passed on.

### `GET /scheduling/reference` — `dental.schedule.read`

`timezone` (facility, from `locale.timezone`), `visitTypes`, chair `capabilities`,
`waitlistStatuses`, `dayParts`, recall `kinds`, `statuses` and `triggers`.

### `GET /chairs?facilityId&includeInactive=true` — `dental.schedule.read`

Chairs ordered by `sortOrder`, name: `chairId` (the Foundation space id, used everywhere else),
`configId`, `facilityId`, `name`, `code`, `color`, `sortOrder`, `defaultCleanupMinutes` (null =
config default), `capabilities`, `active`, `hours` (`[{ dayOfWeek 0=Sun…6, startTime, endTime }]`
in force today). Without a facility, all chairs of the tenant.

### `POST /chairs` — `dental.schedule.manage`

`{ "name", "code", "color", "sortOrder", "defaultCleanupMinutes", "capabilities": [], "hours": [], "spaceId", "facilityId" }`
(`name` required; `color` a colour name or `#RRGGBB`; capabilities from `general, hygiene,
surgery, endo, ortho, pedo, imaging, implant`; cleanup 0–120). Without `spaceId` a Foundation
space (`spaceType: dental_chair`, capacity 1) is created (needs `space.manage`); with it, the
space must be in the facility. `hours` are written as core space schedules. 409 when the space
is already a chair.

### `GET /chairs/:chairId` — `dental.schedule.read` · `PATCH /chairs/:chairId` — `dental.schedule.manage`

PATCH takes any create field plus `active`; a new name, code or active flag is copied to the
Foundation space.

### `PUT /chairs/:chairId/hours` — `dental.schedule.manage`

`{ "hours": [{ "dayOfWeek": 1, "startTime": "08:30", "endTime": "18:00" }] }`. Replaces the
chair's core space schedules (old rows deleted, new ones effective from today). Periods on one
day must not overlap; at most 21.

### `POST /chairs/:chairId/blocks` — `dental.schedule.manage`

`{ "startTime", "endTime", "reason", "blockType": "maintenance" | "special_event" }` (at most 31
days). Creates and approves a core resource block on the chair. Returns the block.

### `DELETE /chairs/:chairId/blocks/:blockId` — `dental.schedule.manage`

Deletes a core block on this chair (404 for another chair's). The block of a live emergency
hold → 400 (release the hold).

### `POST /scheduling/quote` — `dental.schedule.read`

`{ "procedures": [{ "code": "D-2392", "teeth": [36] }] | "procedureCodes": ["D-1110"], "planItemIds": [], "patientId", "chairId", "durationMinutes" }`
→ `prepMinutes`, `procedureMinutes`, `cleanupMinutes`, `totalMinutes`, `lines`,
`procedureCodes`, `planItemIds`. Unknown or inactive codes → 400. Plan items must belong to the
patient and be `proposed`, `accepted`, `deferred` or `ordered`. At most 20 procedures.

### `POST /scheduling/slots` — `dental.schedule.read`

Quote fields plus `{ "date", "dentistId", "chairId" }` → `date`, `timezone`, `quote`,
`procedureCodes`, `planItemIds` and `chairs: [{ chairId, name, code, color, quote, starts: [iso…] }]`
(start times on a 5-minute grid, not in the past). Also releases expired emergency holds.

### `POST /appointments` — `dental.schedule.book`

```json
{ "patientId": "…", "chairId": "…", "dentistId": "…", "assistantId": "…", "assistantName": "…",
  "startTime": "2026-12-12T09:00:00Z", "procedureCodes": ["D-2392"], "planItemIds": [],
  "durationMinutes": 45, "visitType": "dental_visit", "notes": "…",
  "holdId": "…", "waitlistEntryId": "…", "recallId": "…" }
```

Books the visit (see DENTAL-PLUGIN.md, Chair scheduling). → 201 with the visit (below). The
chair busy for set-up, visit or cleanup → 409; core refusing the chair allocation → 409 and the
core appointment is cancelled again; the dentist or assistant unavailable → core's 400.
`startTime` more than 15 minutes in the past → 400. `holdId` must be a held hold on the chair
overlapping the visit; `waitlistEntryId` an open entry and `recallId` a due recall of the
patient.

### `GET /appointments/:appointmentId` — `dental.schedule.read`

The visit: the meta row (`appointmentId`, `patientId`, `facilityId`, `chairSpaceId`,
`dentistStaffId`, `dentistName`, `assistantStaffId`, `assistantName`, `visitType`,
`procedureCodes`, `planItemIds`, `prepMinutes`, `procedureMinutes`, `cleanupMinutes`,
`startTime`, `endTime`, `emergency`, `holdId`, `waitlistEntryId`, `recallId`, `encounterId`,
`notes`) plus core `status`, `linkedEncounterId`, `chairName`, `preparationStart`, `cleanupEnd`
and `actions` (what the board offers). 404 for an appointment booked outside the plugin.

### `POST /appointments/:appointmentId/reschedule` — `dental.schedule.book`

`{ "startTime", "reason" }`. Same length; core moves every resource, buffers included, and
checks conflicts (a conflict → 409).

### `POST /appointments/:appointmentId/cancel` — `dental.schedule.book`

`{ "reason" }`. Cancels in core; a booked recall goes back to `due` and a booked waitlist entry
back to `waiting`.

### `POST /appointments/:appointmentId/status` — `dental.board.update`

`{ "action": "confirm" | "check_in" | "start" | "complete" | "no_show", "reason" }`. Maps to
core statuses `confirmed`, `checked_in`, `in_progress`, `completed`, `no_show`; an action the
current status does not allow → 400. `start` creates the encounter (`encounterType` = visit
type, `appointmentId` set) when the visit has none, stores it on the meta row before the status
call, and links it. `no_show` reopens the recall or waitlist entry; `complete` closes a booked
recall (`Visit completed`).

### `GET /board?date&facilityId` — `dental.board.read`

`date`, `timezone`, `day` (`start`, `end`), `chairs` (as `GET /chairs` plus `open`: that day's
opening periods as instants), `appointments` (core bookings on the chairs that day except
cancelled: patient, `mrn`, `ageYears`, staff, `status`, times, `preparationStart`, `cleanupEnd`,
`chairId`, `linkedEncounterId`, `meta` or null, `actions`), `blocks` (core blocks not rejected,
without hold blocks) and `holds` (held). Releases expired holds first.

### `GET /holds?facilityId&from&to` — `dental.schedule.read`

Holds of the facility overlapping the window (default: yesterday to two weeks ahead).

### `POST /holds` — `dental.schedule.manage`

`{ "chairId", "dentistId", "startTime", "endTime", "notes" }` (at most 8 hours, not over).
Creates an approved core `emergency` block and the hold (`status: held`, `releaseAt` = start −
`dental.scheduling.emergency_hold_release_minutes`).

### `POST /holds/:id/release` — `dental.schedule.manage`

Deletes the core block; the hold becomes `released`. A hold that is not `held` → 400.

### `GET /patients/:patientId/visits` — `dental.schedule.read`

`visits` (up to 200, newest first, with core `status` and `actions`), `recalls` and `waitlist`.

---

## Waitlist

### `GET /waitlist?status&priority&dentistId&fitsMinutes&search&facilityId&page&limit` — `dental.schedule.read`

`status`: `open` (default: waiting and offered), `all`, or one status. `dentistId` also matches
entries with no dentist; `fitsMinutes` keeps entries of that length or less (or no length).
Urgent first, then soon, routine; oldest first. → `{ items, total, page, limit }`.

### `POST /waitlist` — `dental.schedule.book`

`{ "patientId", "facilityId", "dentistId", "procedureCodes": [], "durationMinutes", "earliestDate", "latestDate", "dayParts": ["morning"], "priority": "routine" | "soon" | "urgent", "notes" }`.
Without `durationMinutes`, the procedures' time with the patient. Day parts: morning (before
12:00), afternoon (12:00–17:00), evening.

### `GET /waitlist/:id` — `dental.schedule.read` · `PATCH /waitlist/:id` — `dental.schedule.book`

PATCH takes any create field except `patientId`; waiting or offered entries only.

### `POST /waitlist/:id/offer` · `POST /waitlist/:id/remove` — `dental.schedule.book`

`offer` takes `{ "note" }` and sets `offered`; `remove` needs `{ "reason" }` and sets
`removed`. Booked or removed entries → 400.

---

## Recalls

A recall: `id`, `patientId`, `patientName`, `mrn`, `patientPhone`, `kind`, `dueDate`, `status`
(`due`, `booked`, `completed`, `cancelled`), `urgency` (`overdue`, `due_soon` within 30 days,
`later`, or `closed`), `intervalMonths`, `sourceProcedureId`, `appointmentId`, `closedReason`,
`notes`, `lastContactAt`, `contactCount`.

### `GET /recalls?status&kind&urgency&dueFrom&dueTo&search&page&limit` — `dental.schedule.read`

`status` defaults to `due` (`all` for every status). Ordered by due date. → `{ items, total, page, limit, today }`.

### `GET /recalls/:id` — `dental.schedule.read`

The recall plus `contacts` (`method`, `outcome`, `note`, `actorId`, `createdAt`), newest first.

### `GET /patients/:patientId/recalls` — `dental.schedule.read`

### `POST /patients/:patientId/recalls` — `dental.recall.manage`

`{ "kind": "hygiene" | "perio_maintenance" | "exam" | "ortho_review" | "implant_review" | "other", "dueDate", "notes" }`.
An open recall of the same kind → 409.

### `PATCH /recalls/:id` — `dental.recall.manage`

`{ "dueDate", "notes" }`; due or booked recalls only.

### `POST /recalls/:id/cancel` — `dental.recall.manage`

`{ "reason" }` (required). Due recalls only; a booked one → 400 (cancel the visit first).

### `POST /recalls/:id/contacts` — `dental.recall.manage`

`{ "method": "phone" | "sms" | "email" | "whatsapp" | "in_person" | "letter", "outcome": "booked" | "will_call_back" | "declined" | "no_answer" | "left_message" | "wrong_number", "note" }`.
Logs the attempt and returns the recall with its contacts. The plugin sends nothing itself.
