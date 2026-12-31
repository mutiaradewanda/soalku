import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('isolated demo dataset loads nine checked questions for SD, SMP and SMA', async () => {
  const json = JSON.parse(await readFile(new URL('../public/demo-questions.json', import.meta.url), 'utf8'));
  const { loadRemoteDatasetQuestions } = await import('../src/react/services/referenceQuestionBank.ts?demo-fixture');
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json(json);
    const rows = await loadRemoteDatasetQuestions();
    assert.equal(rows.length, 9);
    assert.deepEqual([...new Set(rows.map(row => row.jenjang))].sort(), ['SD', 'SMA', 'SMP']);
    assert.equal(new Set(rows.map(row => row.id)).size, rows.length);
    for (const row of rows) {
      assert.match(row.id, /^DEMO-/);
      assert.equal(row.opsi.filter(option => option.isBenar).length, 1);
      assert.ok(row.pembahasan);
    }
    assert.deepEqual(rows.map(row => row.opsi.find(option => option.isBenar).teks),
      ['4', '7', '20', '60 cm²', '8', '42', '9', '19', '2 dan 3']);
  } finally {
    globalThis.fetch = original;
  }
});
