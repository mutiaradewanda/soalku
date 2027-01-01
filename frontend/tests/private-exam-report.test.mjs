import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../src/react/pages/PrivateExamPage.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/react/index.css', import.meta.url), 'utf8');

test('a loaded private exam report uses the current document print dialog, independent of popup permissions', () => {
  const printHandler = page.slice(page.indexOf('const printScores='), page.indexOf('const read = async'));
  assert.match(printHandler, /window\.print\(\)/);
  assert.doesNotMatch(printHandler, /window\.open\(/);
  assert.match(printHandler, /!current\(\)\|\|!scoreExam/);
  assert.match(page, /className="private-exam-print-report"/);
  assert.match(page, /document\.body\)/);
});

test('print-only report is hidden onscreen, hides the unrelated application UI, and repeats table headers for long reports', () => {
  assert.match(css, /\.private-exam-print-report\s*\{\s*display:\s*none/);
  assert.match(css, /@media print\s*\{[\s\S]*body:has\(> \.private-exam-print-report\) > :not\(\.private-exam-print-report\)\s*\{\s*display:\s*none\s*!important/);
  assert.match(css, /\.private-exam-print-report\s*\{\s*display:\s*block\s*!important/);
  assert.match(css, /\.private-exam-print-report thead\s*\{\s*display:\s*table-header-group/);
});
