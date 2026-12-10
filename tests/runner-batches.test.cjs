const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { webcrypto } = require('node:crypto');
const { IDBFactory } = require('fake-indexeddb');

async function runJob({ config = {}, text = '罗格', count = 45, promptSize = () => 1 } = {}) {
  const requests = [];
  const context = vm.createContext({
    indexedDB: new IDBFactory(), URL, TextEncoder, TextDecoder, AbortController, AbortSignal,
    crypto: webcrypto, setInterval, clearInterval,
    document: { getElementById: () => ({}) },
    window: { addEventListener() {} },
    chrome: {
      runtime: { sendMessage: async () => ({}) },
      storage: { local: { get: async () => ({}) } },
      permissions: { contains: async () => true },
    },
    navigator: { locks: { request: async (name, options, callback) => {
      if (name === 'wnt-generation') return callback();
    } } },
    fetch: async (url, options) => {
      const body = JSON.parse(options.body);
      if (url.endsWith('/tokenize')) {
        return Response.json({ tokens: Array(promptSize(body.content)).fill(1) });
      }
      const texts = JSON.parse(body.messages[1].content);
      const shape = body.response_format.schema.properties.translations;
      assert.equal(shape.minItems, texts.length);
      assert.equal(shape.maxItems, texts.length);
      requests.push({ texts, system: body.messages[0].content });
      const content = JSON.stringify({
        translations: texts.map(() => 'Roger'),
        glossary_updates: [{ source: '罗格', translation: 'Roger' }],
      });
      const result = { choices: [{ delta: { content }, finish_reason: 'stop' }] };
      return new Response('data: ' + JSON.stringify(result) + '\n\ndata: [DONE]\n\n');
    },
  });
  for (const name of ['shared.js', 'modes.js', 'db.js', 'provider.js', 'runner.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', name), 'utf8'), context, { filename: name });
  }
  const { WNT, WNTDB } = context;
  const validated = WNT.validateConfig({ chunkChars: 3000, maxTokens: 4096, contextTokens: 16384, ...config });
  if (!Object.hasOwn(config, 'maxBatchUnits')) delete validated.maxBatchUnits;
  const job = {
    id: 'job', story: 'example.com/story', language: 'English', glossaryId: 'glossary',
    instruction: { mode: 'general' }, glossaryEditRevision: 0, status: 'queued',
    config: WNT.publicConfig(validated), results: Array(count).fill(null),
    units: Array.from({ length: count }, (_, paragraph) => ({
      paragraph,
      text: text + String(paragraph).padStart(2, '0'),
    })),
  };
  await WNTDB.put('glossaries', {
    id: 'glossary', terms: { 罗格: 'Rogue' }, pinned: ['罗格'], editRevision: 0, revision: 0,
  });
  await WNTDB.put('jobs', job);
  await vm.runInContext('run', context)(job);
  const saved = await WNTDB.get('jobs', 'job');
  assert.equal(saved.status, 'done', saved.error);
  return { requests, saved, glossary: await WNTDB.get('glossaries', 'glossary') };
}

test('existing jobs without a batch-unit setting still send at most 20 units', async () => {
  const result = await runJob();
  assert.deepEqual(result.requests.map(request => request.texts.length), [20, 20, 5]);
});

test('a saved 40-unit engine uses that limit and records established-term conflicts', async () => {
  const result = await runJob({ config: { maxBatchUnits: 40 } });
  assert.deepEqual(result.requests.map(request => request.texts.length), [40, 5]);
  assert.match(result.requests[0].system, /"罗格":"Rogue"/);
  assert.equal(result.glossary.terms.罗格, 'Rogue');
  assert.equal(result.glossary.candidates[0].alternative, 'Roger');
  assert.equal(result.saved.results[0], 'Roger');
});

test('source and context limits can still require smaller batches', async () => {
  const byCharacters = await runJob({ config: { maxBatchUnits: 40, chunkChars: 120 }, text: '罗格'.repeat(5), count: 21 });
  assert.deepEqual(byCharacters.requests.map(request => request.texts.length), [10, 10, 1]);
  const byContext = await runJob({
    config: { maxBatchUnits: 40 }, count: 41,
    promptSize: text => ((text.match(/罗格/g)?.length || 0) - 1) * 500,
  });
  assert.deepEqual(byContext.requests.map(request => request.texts.length), [23, 18]);
});
