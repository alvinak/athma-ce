/**
 * Dental diagnoses: a short reference list of WHO ICD-10 codes used in
 * dentistry (K00-K14 plus tooth fracture and dental examination), and the
 * rules for recording one against teeth. Pure, no I/O.
 */
import { assertFdi } from './tooth-numbering';

export class DiagnosisRuleError extends Error {}

export interface DentalDiagnosisCode {
  code: string;
  label: string;
  group: 'caries' | 'hard_tissue' | 'pulp_periapical' | 'periodontal' | 'eruption' | 'occlusion' | 'oral_surgery' | 'mucosa' | 'other';
}

export const ICD_VERSION = 'ICD-10';

export const DENTAL_DIAGNOSES: readonly DentalDiagnosisCode[] = [
  { code: 'K02.0', label: 'Caries limited to enamel', group: 'caries' },
  { code: 'K02.1', label: 'Caries of dentine', group: 'caries' },
  { code: 'K02.2', label: 'Caries of cementum', group: 'caries' },
  { code: 'K02.3', label: 'Arrested dental caries', group: 'caries' },
  { code: 'K02.5', label: 'Caries with pulp exposure', group: 'caries' },
  { code: 'K02.9', label: 'Dental caries, unspecified', group: 'caries' },
  { code: 'K03.0', label: 'Excessive attrition of teeth', group: 'hard_tissue' },
  { code: 'K03.1', label: 'Abrasion of teeth', group: 'hard_tissue' },
  { code: 'K03.2', label: 'Erosion of teeth', group: 'hard_tissue' },
  { code: 'K03.6', label: 'Deposits (accretions) on teeth', group: 'hard_tissue' },
  { code: 'S02.5', label: 'Fracture of tooth', group: 'hard_tissue' },
  { code: 'K04.0', label: 'Pulpitis', group: 'pulp_periapical' },
  { code: 'K04.1', label: 'Necrosis of pulp', group: 'pulp_periapical' },
  { code: 'K04.4', label: 'Acute apical periodontitis of pulpal origin', group: 'pulp_periapical' },
  { code: 'K04.5', label: 'Chronic apical periodontitis', group: 'pulp_periapical' },
  { code: 'K04.6', label: 'Periapical abscess with sinus', group: 'pulp_periapical' },
  { code: 'K04.7', label: 'Periapical abscess without sinus', group: 'pulp_periapical' },
  { code: 'K04.8', label: 'Radicular cyst', group: 'pulp_periapical' },
  { code: 'K05.0', label: 'Acute gingivitis', group: 'periodontal' },
  { code: 'K05.1', label: 'Chronic gingivitis', group: 'periodontal' },
  { code: 'K05.2', label: 'Acute periodontitis', group: 'periodontal' },
  { code: 'K05.3', label: 'Chronic periodontitis', group: 'periodontal' },
  { code: 'K06.0', label: 'Gingival recession', group: 'periodontal' },
  { code: 'K06.1', label: 'Gingival enlargement', group: 'periodontal' },
  { code: 'K00.0', label: 'Anodontia', group: 'eruption' },
  { code: 'K00.6', label: 'Disturbances in tooth eruption', group: 'eruption' },
  { code: 'K01.1', label: 'Impacted teeth', group: 'eruption' },
  { code: 'K07.2', label: 'Anomalies of dental arch relationship', group: 'occlusion' },
  { code: 'K07.3', label: 'Anomalies of tooth position', group: 'occlusion' },
  { code: 'K07.6', label: 'Temporomandibular joint disorders', group: 'occlusion' },
  { code: 'K08.1', label: 'Loss of teeth due to accident, extraction or local periodontal disease', group: 'oral_surgery' },
  { code: 'K08.3', label: 'Retained dental root', group: 'oral_surgery' },
  { code: 'K09.0', label: 'Developmental odontogenic cysts', group: 'oral_surgery' },
  { code: 'K10.3', label: 'Alveolitis of jaws (dry socket)', group: 'oral_surgery' },
  { code: 'K12.0', label: 'Recurrent oral aphthae', group: 'mucosa' },
  { code: 'K12.2', label: 'Cellulitis and abscess of mouth', group: 'mucosa' },
  { code: 'K13.2', label: 'Leukoplakia and other disturbances of oral epithelium', group: 'mucosa' },
  { code: 'K08.8', label: 'Other specified disorders of teeth and supporting structures (toothache)', group: 'other' },
  { code: 'Z01.2', label: 'Dental examination', group: 'other' },
];

const BY_CODE = new Map(DENTAL_DIAGNOSES.map((d) => [d.code, d]));
const ICD_PATTERN = /^[A-Z]\d{2}(\.\d{1,4})?$/;

export const DIAGNOSIS_TYPES = ['primary', 'secondary', 'rule_out', 'differential'] as const;
export type DiagnosisType = (typeof DIAGNOSIS_TYPES)[number];

export interface DiagnosisInput {
  icdCode: string;
  label: string;
  diagnosisType: DiagnosisType;
  teeth: number[];
  notes: string | null;
}

/**
 * A diagnosis to record. The code is a listed dental code, or any
 * ICD-10-shaped code with a label (for conditions outside the short list).
 * Teeth are optional: a mouth-level diagnosis such as chronic periodontitis
 * has none.
 */
export function validateDiagnosis(input: Record<string, unknown>): DiagnosisInput {
  const icdCode = String(input.icdCode ?? '').trim().toUpperCase();
  if (!ICD_PATTERN.test(icdCode)) throw new DiagnosisRuleError('icdCode must be an ICD-10 code such as K02.1');
  const listed = BY_CODE.get(icdCode);
  const label = String(input.label ?? '').trim() || listed?.label || '';
  if (!label) throw new DiagnosisRuleError(`${icdCode} is not in the dental list; give a label`);
  if (label.length > 255) throw new DiagnosisRuleError('label must be at most 255 characters');
  const diagnosisType = String(input.diagnosisType ?? 'primary') as DiagnosisType;
  if (!DIAGNOSIS_TYPES.includes(diagnosisType)) throw new DiagnosisRuleError(`diagnosisType must be one of ${DIAGNOSIS_TYPES.join(', ')}`);
  const raw = input.teeth === undefined || input.teeth === null ? [] : input.teeth;
  if (!Array.isArray(raw)) throw new DiagnosisRuleError('teeth must be an array of FDI tooth numbers');
  let teeth: number[];
  try {
    teeth = raw.map((t) => assertFdi(t));
  } catch (e) {
    throw new DiagnosisRuleError((e as Error).message);
  }
  if (new Set(teeth).size !== teeth.length) throw new DiagnosisRuleError('A tooth is listed twice');
  const notes = input.notes === undefined || input.notes === null ? null : String(input.notes).trim().slice(0, 2000) || null;
  return { icdCode, label, diagnosisType, teeth, notes };
}
