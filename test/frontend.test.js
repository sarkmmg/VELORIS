'use strict';
// ფრონტენდის სტრუქტურის შემოწმება (ბრაუზერის გარეშე): ფაილები, სკრიპტების რიგი, inline handler-ები, SW სია.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const PUB = path.join(__dirname, '..', 'public');
const read = (p) => fs.readFileSync(path.join(PUB, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(PUB, p));
const index = read('index.html');

const localRefs = (html, attr) => [...html.matchAll(new RegExp(`${attr}="([^"#?]+)"`, 'g'))]
  .map((m) => m[1]).filter((u) => !/^(https?:|data:|\/\/)/.test(u));

const jsFiles = fs.readdirSync(path.join(PUB, 'js')).filter((f) => f.endsWith('.js') && f !== 'admin.js');
const viewFiles = fs.readdirSync(path.join(PUB, 'views')).filter((f) => f.endsWith('.html'));

test('index.html: ყველა ლოკალური script/link/include ფაილი არსებობს', () => {
  for (const u of [...localRefs(index, 'src'), ...localRefs(index, 'href'), ...localRefs(index, 'data-include')]) {
    assert.ok(exists(u), `ვერ მოიძებნა: ${u}`);
  }
});

test('ყველა views/*.html ჩართულია index.html-ში და ყველა JS ჩატვირთულია', () => {
  for (const v of viewFiles) assert.ok(index.includes(`data-include="views/${v}"`), `views/${v} არ არის ჩართული`);
  for (const j of jsFiles) assert.ok(index.includes(`src="js/${j}"`), `js/${j} არ არის ჩატვირთული`);
});

test('სკრიპტების რიგი: core → state → ... → app (ბოლოს)', () => {
  const order = [...index.matchAll(/src="js\/([\w-]+)\.js"/g)].map((m) => m[1]);
  assert.equal(order[0], 'core');
  assert.equal(order[1], 'state');
  assert.equal(order[order.length - 1], 'app');
});

test('ყველა JS ფაილი სინტაქსურად სწორია', () => {
  for (const j of jsFiles) assert.doesNotThrow(() => new vm.Script(read(`js/${j}`), { filename: j }), j);
});

function topLevelFunctions(code) {
  return [...code.matchAll(/^(?:async )?function (\w+)/gm)].map((m) => m[1]);
}

test('არცერთი ფუნქცია არ განსაზღვრულა ორ ფაილში (მეორე ჩუმად გადაფარავდა პირველს)', () => {
  const seen = new Map();
  for (const j of jsFiles) {
    for (const fn of topLevelFunctions(read(`js/${j}`))) {
      assert.ok(!seen.has(fn), `${fn}: ${seen.get(fn)} და ${j}`);
      seen.set(fn, j);
    }
  }
});

test('inline onclick/oninput/... handler-ები მხოლოდ არსებულ ფუნქციებს იძახებს', () => {
  const defined = new Set(jsFiles.flatMap((j) => topLevelFunctions(read(`js/${j}`))));
  const allowed = new Set(['if', 'event', 'this', 'Number', 'parseInt', 'String', 'Math', 'document', 'window', 'stopPropagation', 'preventDefault']);
  const sources = [index, ...viewFiles.map((v) => read(`views/${v}`)), ...jsFiles.map((j) => read(`js/${j}`))];
  const bad = [];
  for (const src of sources) {
    for (const m of src.matchAll(/\bon(?:click|input|change|keydown|keyup|submit)="([^"]+)"/g)) {
      for (const call of m[1].matchAll(/(?<![.\w$])([A-Za-z_]\w*)\s*\(/g)) {
        if (!defined.has(call[1]) && !allowed.has(call[1])) bad.push(`${call[1]} ← ${m[0].slice(0, 70)}`);
      }
    }
  }
  assert.deepEqual([...new Set(bad)], []);
});

test('manifest.json: აიკონები არსებობს; sw.js-ის SHELL სია მხოლოდ არსებულ ფაილებს შეიცავს', () => {
  const manifest = JSON.parse(read('manifest.json'));
  for (const icon of manifest.icons) assert.ok(exists(icon.src), icon.src);
  const sw = read('sw.js');
  const shell = JSON.parse(sw.match(/const SHELL = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"'));
  for (const f of shell) if (f !== './') assert.ok(exists(f), `sw.js: ${f}`);
  // ყველა js/views ფაილი ქეშის სიაშია (ოფლაინ რეჟიმისთვის)
  for (const j of jsFiles) assert.ok(shell.includes(`js/${j}`), `sw.js-ში არ არის js/${j}`);
  for (const v of viewFiles) assert.ok(shell.includes(`views/${v}`), `sw.js-ში არ არის views/${v}`);
});
