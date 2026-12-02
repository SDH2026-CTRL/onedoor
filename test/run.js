/* Run with: node test/run.js   (no dependencies) */
var E = require('../engine.js'), fs = require('fs'), path = require('path'), assert = require('assert');
var root = path.join(__dirname, '..');
var country = JSON.parse(fs.readFileSync(path.join(root, 'countries/jamaica.json'), 'utf8'));
var en = JSON.parse(fs.readFileSync(path.join(root, 'i18n/en.json'), 'utf8'));
var t = function (k, v) { var s = en[k]; if (s == null) return k; return s.replace(/\{(\w+)\}/g, function (m, n) { return v && v[n] != null ? v[n] : m; }); };
var ids = function (ms) { return ms.map(function (m) { return m.p.id; }).join(','); };
var run = function (story) { var a = E.readStory(country, story); return { a: a, ms: E.matchProducts(country, a), gs: E.matchGrants(country, a) }; };
var n = 0, ok = function (name, fn) { fn(); n++; console.log('ok  ' + name); };

ok('baker finds M5 at her own bank', function () {
  var r = run(country.examples[0].story);
  assert.deepStrictEqual(r.a, { sector: 'food', disaster: 'yes', need: 'rebuild', region: 'St. Elizabeth', bank: 'jn', collateral: 'no', years: '5', sales: '10', amount: '8' });
  assert.strictEqual(ids(r.ms), 'm5,cef,orbit,agribiz,sme');
  assert.strictEqual(E.nextStep(country, r.a, r.ms, r.gs, t), 'Go to JN Bank and ask for the M5 Business Recovery Programme.');
  assert.strictEqual(r.ms[0].cost.monthly, 97000);
  assert.ok(r.gs.some(function (g) { return g.id === 'miic' && g.status === 'closed'; }));
});
ok('fisherman gets M5 and the fishers grant', function () {
  var r = run(country.examples[1].story);
  assert.strictEqual(r.a.sector, 'fish'); assert.strictEqual(ids(r.ms).split(',')[0], 'm5');
  assert.ok(r.gs.some(function (g) { return g.id === 'livelihoods'; }));
});
ok('furniture maker not hit by the hurricane gets ORBIT, no grants', function () {
  var r = run(country.examples[2].story);
  assert.strictEqual(r.a.disaster, 'no'); assert.strictEqual(ids(r.ms), 'orbit,sme'); assert.strictEqual(r.gs.length, 0);
  assert.strictEqual(E.nextStep(country, r.a, r.ms, r.gs, t), 'Go to NCB and ask for the ORBIT Loan.');
});
ok('clothing store and teacher', function () {
  assert.strictEqual(ids(run(country.examples[3].story).ms), 'm5,cef,sme');
  assert.strictEqual(ids(run(country.examples[4].story).ms), 'cef,sme');
});
ok('awkward stories', function () {
  assert.strictEqual(run('I have no roof since the hurricane. I need $2 million. Sales are $10 million a year. I am 45 years old.').a.disaster, 'yes');
  var s = run('I need $2 million. Sales are $10 million a year.').a; assert.strictEqual(s.amount, '3'); assert.strictEqual(s.sales, '10');
  assert.strictEqual(run('The hurricane did not touch us. I need 2 million dollars for a machine.').a.disaster, 'no');
  assert.strictEqual(run('Poultry farm in Clarendon, lost 400 birds in the hurricane, I owe NCB already and need a break on the loan').a.need, 'refinance');
  assert.strictEqual(run('Mi have a cook shop inna Hanover, storm mash up di roof, need bout $900,000').a.sector, 'food');
});
ok('lost papers and vouching reach the bank script', function () {
  var r = run(country.examples[0].story), x = { lost: ['trn', 'reg'], missing: ['trn', 'reg'], vouchers: ['Pastor Reid (Pastor or church leader)', 'Mr Brown (Justice of the Peace)'] };
  var s = E.bankScript(country, r.a, r.ms, x, t);
  assert.ok(/The storm took my TRN card, business registration\./.test(s)); assert.ok(/Pastor Reid .* and Mr Brown .* can vouch for me\./.test(s));
  assert.ok(E.documents(country, r.a, x).indexOf('TRN card') < 0);
});
ok('application file follows the open format', function () {
  var r = run(country.examples[0].story), f = E.exportApplication(country, 'en', country.examples[0].story, r.a, {}, [], r.ms, r.gs);
  assert.strictEqual(f.schema, 'onedoor.application/v1'); assert.strictEqual(f.matches[0].id, 'm5'); JSON.stringify(f);
});
ok('every language has every key and placeholder', function () {
  ['es', 'fr', 'ht'].forEach(function (l) {
    var d = JSON.parse(fs.readFileSync(path.join(root, 'i18n/' + l + '.json'), 'utf8'));
    Object.keys(en).forEach(function (k) {
      assert.ok(d[k] != null, l + ' missing ' + k);
      assert.deepStrictEqual((d[k].match(/\{\w+\}/g) || []).sort(), (en[k].match(/\{\w+\}/g) || []).sort(), l + ' placeholders ' + k);
    });
  });
});
ok('application PDF is a well-formed file', function () {
  var P = require('../pdf.js'), r = run(country.examples[0].story);
  var doc = E.applicationDocument(country, r.a, r.ms, r.gs, { lost: ['trn'], missing: ['trn'], vouchers: ['Pastor Reid'] }, t, { id: 'OD-TEST-0001', name: 'Marcia Brown', phone: '876-555-0100', story: country.examples[0].story });
  var pdf = Buffer.from(P.make(doc)), s = pdf.toString('latin1');
  assert.strictEqual(s.slice(0, 8), '%PDF-1.4'); assert.ok(/%%EOF\n$/.test(s));
  var xref = Number(s.match(/startxref\n(\d+)/)[1]); assert.strictEqual(s.slice(xref, xref + 4), 'xref');
  s.split('\n').filter(function (l) { return /^\d{10} 00000 n $/.test(l); }).forEach(function (l, i) { assert.ok(new RegExp('^' + (i + 1) + ' 0 obj').test(s.slice(Number(l.slice(0, 10)))), 'object ' + (i + 1) + ' offset'); });
  assert.ok(s.indexOf('OD-TEST-0001') > 0 && s.indexOf('Go to JN Bank') > 0);
});
console.log('\n' + n + ' tests passed');
