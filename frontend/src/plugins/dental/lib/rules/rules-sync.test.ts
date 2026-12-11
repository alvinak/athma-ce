/**
 * The files in this folder are byte-for-byte copies of the dental plugin's
 * backend rules (plugins/dental/backend/src/rules), so the chart drawn here
 * folds and validates exactly as the API does. Edit the backend file and copy
 * it over; this test fails when the two drift.
 *
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';

const FILES = [
  'tooth-numbering.ts', 'dentition.ts', 'surfaces.ts', 'tooth-state.ts', 'perio.ts', 'catalog.ts', 'procedures.ts', 'diagnoses.ts', 'images.ts',
  'treatment-plan.ts', 'consent.ts', 'billing.ts', 'rx-safety.ts', 'lab.ts', 'scheduling.ts', 'recall.ts',
];
const backendDir = path.resolve(__dirname, '../../../../../../plugins/dental/backend/src/rules');

describe('dental rule copies', () => {
  it.each(FILES)('%s matches the backend rule file', (file) => {
    const backendPath = path.join(backendDir, file);
    if (!fs.existsSync(backendPath)) {
      // The plugin is not in this checkout (frontend built on its own); nothing to compare.
      return;
    }
    expect(fs.readFileSync(path.join(__dirname, file), 'utf8')).toBe(fs.readFileSync(backendPath, 'utf8'));
  });
});
