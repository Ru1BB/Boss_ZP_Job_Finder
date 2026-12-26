const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const { resolveObjectURL } = require('node:buffer');
const { zipSync, strToU8 } = require('fflate');
const { DOMParser } = require('@xmldom/xmldom');
// Exercise the lazy, minified reader that is installed in Tampermonkey, without starting the app.
const script = fs.readFileSync(require.resolve('../dist/boss-ai.user.js'), 'utf8');
const bundle = script.slice(0, script.indexOf('/* Shared pure logic')) + '\n})();';
function browserContext() {
  return { console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout, TextDecoder, TextEncoder,
    structuredClone, URL, Blob, DOMException, Response, DOMParser, ReadableStream, TransformStream, AbortController, AbortSignal,
    DOMMatrix: class {}, navigator: { userAgent: 'Chrome test', platform: 'Windows' } };
}
function reader(setup = '', overrides = {}) {
  const context = { ...browserContext(), ...overrides };
  vm.runInNewContext(setup, context);
  vm.runInNewContext(bundle, context);
  return context.BossResumeReader;
}
function file(name, data) {
  const bytes = typeof data === 'string' ? strToU8(data) : data;
  return { name, size: bytes.length, arrayBuffer: async () => bytes.slice().buffer };
}
function pdfFixture() {
  const text = 'BT /F1 12 Tf 50 750 Td (Resume Python development project testing experience) Tj ET';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${text.length} >>\nstream\n${text}\nendstream`];
  let result = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((obj, i) => { offsets.push(result.length); result += `${i + 1} 0 obj\n${obj}\nendobj\n`; });
  const xref = result.length;
  result += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + offsets.slice(1).map(x => `${String(x).padStart(10, '0')} 00000 n \n`).join('');
  return result + `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
}
test('text resumes are extracted locally with file and length limits', async () => {
  const r = reader(); const text = '本科在读，熟悉Python，开发过数据分析与软件测试项目。';
  assert.equal(await r.extract(file('resume.txt', text)), text);
  await assert.rejects(r.extract(file('resume.doc', text)), /DOCX/);
  await assert.rejects(r.extract(file('resume.txt', '太短')), /足够/);
  await assert.rejects(r.extract({ name: 'resume.pdf', size: 11 * 1024 * 1024 }), /10MB/);
});
test('DOCX extracts only document paragraphs without rendering markup', async () => {
  const xml = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>教育背景：本科在读，熟悉Python程序开发。</w:t></w:r></w:p><w:p><w:r><w:t>项目经历：独立完成数据分析与测试。</w:t></w:r></w:p></w:body></w:document>';
  const result = await reader().extract(file('resume.docx', zipSync({ 'word/document.xml': strToU8(xml), 'word/irrelevant.bin': new Uint8Array(10) })));
  assert.ok(result.includes('本科在读')); assert.ok(result.includes('\n项目经历'));
  await assert.rejects(reader().extract(file('bad.docx', zipSync({ 'x': strToU8('bad') }))), /正文/);
});
test('bundled PDF parser extracts text with no network, worker URL or eval', async () => {
  const r = reader(); const result = await r.extract(file('resume.pdf', pdfFixture()));
  assert.ok(result.includes('Python development project'));
});
test('PDF import works without newer built-ins when the page blocks workers', async () => {
  const r = reader(`
    delete Uint8Array.prototype.toHex;
    delete Map.prototype.getOrInsertComputed;
    delete Math.sumPrecise;
    delete Promise.try;
    delete Promise.withResolvers;
  `, {
    Worker: class { constructor() { throw new DOMException('Blocked', 'SecurityError'); } }
  });
  assert.match(await r.extract(file('resume.pdf', pdfFixture())), /Python development project/);
});
test('PDF import runs the bundled parser outside modified page prototypes', async () => {
  // Run the actual blob in a second realm with no network access.
  class LocalWorker {
    constructor(url) { this.source = resolveObjectURL(url).text(); }
    async postMessage(data) {
      const scope = browserContext();
      scope.self = scope;
      // Messages received in the page also inherit the page's Object.prototype.
      const page = vm.createContext({});
      vm.runInContext('Object.prototype.error = "unrelated";', page);
      scope.postMessage = message => {
        page.json = JSON.stringify(message);
        this.onmessage({ data: vm.runInContext('JSON.parse(json)', page) });
      };
      try {
        vm.runInNewContext(await this.source, scope);
        await scope.onmessage({ data });
      } catch (error) { this.onerror({ error }); }
    }
    terminate() {}
  }
  const r = reader('Array.prototype.extra = true;', { Worker: LocalWorker });
  const updates = [];
  assert.match(await r.extract(file('resume.pdf', pdfFixture()), m => updates.push(m)), /Python development project/);
  assert.ok(updates.some(m => m.includes('1/1')));
});
test('PDF errors distinguish an invalid file and an incompatible page without leaking details', async () => {
  const r = reader();
  await assert.rejects(r.extract(file('bad.pdf', 'not a pdf')), /损坏|无效/);
  const modified = reader('Array.prototype.privateData = true;');
  await assert.rejects(modified.extract(file('resume.pdf', pdfFixture())), error =>
    /浏览器|页面/.test(error.message) && !error.message.includes('privateData'));
});
