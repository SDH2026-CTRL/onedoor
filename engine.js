/* OneDoor engine: pure functions, no DOM. Runs in the browser and in Node (see test/run.js).
   Everything country-specific comes from a country file (countries/*.json); nothing here names a
   programme, a bank or a currency. `t(key, vars)` is the translation function supplied by the caller. */
(function (root) {
  'use strict';

  var SECTORS = ['farm', 'fish', 'food', 'manu', 'distribution', 'tourism', 'education', 'health', 'creative', 'transport', 'other'];
  var NEEDS = ['rebuild', 'equipment', 'working', 'refinance', 'expand', 'energy', 'other'];

  // ---- Rules -------------------------------------------------------------------------------
  // A rule value is: "x" (equals), ["x","y"] (one of), or an object with any of
  // in / notIn / not / max / min, plus unknownOk:true to pass when the person has not answered.
  function testOne(rule, val) {
    var unknown = val == null || val === '';
    if (typeof rule === 'string') return !unknown && val === rule;
    if (Array.isArray(rule)) return !unknown && rule.indexOf(val) >= 0;
    if (unknown) return !!rule.unknownOk;
    if (rule['in'] && rule['in'].indexOf(val) < 0) return false;
    if (rule.notIn && rule.notIn.indexOf(val) >= 0) return false;
    if (rule.not != null && val === rule.not) return false;
    if (rule.max != null && Number(val) > rule.max) return false;
    if (rule.min != null && Number(val) < rule.min) return false;
    return true;
  }
  function test(when, a) {
    if (!when) return true;
    return Object.keys(when).every(function (k) { return testOne(when[k], a[k]); });
  }
  function pick(list, a) {
    return (list || []).filter(function (x) { return test(x.when, a); }).map(function (x) { return x.text; });
  }

  function matchProducts(country, a) {
    var amt = a.amount ? Number(a.amount) : null, out = [];
    country.products.forEach(function (p) {
      if (!test(p.when, a)) return;
      var score = p.score || 50;
      (p.adjust || []).forEach(function (j) { if (test(j.when, a)) score += j.add; });
      var m = { p: p, why: pick(p.why, a), caution: pick(p.caution, a), overCap: false, cost: null };
      if (p.cap && amt && amt > p.cap) { m.overCap = true; score -= 15; }
      if (p.rate && p.years && amt) {
        var principal = Math.min(amt, p.cap || amt), r = p.rate / 100 / 12, n = p.years * 12;
        var monthly = principal * country.currency.unit * r / (1 - Math.pow(1 + r, -n));
        m.cost = { amount: principal, years: p.years, rate: p.rate, monthly: Math.round(monthly / 1000) * 1000 };
      }
      m.score = score; m.fit = score >= 70 ? 'strong' : 'possible';
      out.push(m);
    });
    out.sort(function (x, y) { return y.score - x.score; });
    return out;
  }
  function matchGrants(country, a) {
    return (country.grants || []).filter(function (g) { return test(g.when, a); });
  }

  // ---- Words -------------------------------------------------------------------------------
  function money(country, units) {
    var c = country.currency;
    return c.symbol + String(units) + ' ' + c.unitWord;
  }
  function wholeMoney(country, n) { return country.currency.symbol + Number(n).toLocaleString('en-US'); }
  function lenderName(country, key) { return country.lenders[key]; }
  function isNamedBank(country, key) { return !!key && (country.genericLenders || []).indexOf(key) < 0 && !!country.lenders[key]; }

  function lenderAdvice(country, m, a, t) {
    var p = m.p, mine = isNamedBank(country, a.bank) ? lenderName(country, a.bank) : null;
    if (p.type === 'guarantee') return t('where.guarantee');
    var names = (p.lenders || []).map(function (k) { return lenderName(country, k); });
    if (names.length && p.lenders.indexOf(a.bank) >= 0) return t('where.ownBank', { bank: mine });
    if (names.length) {
      var s = t('where.named', { lenders: names.join(', ') });
      if (mine) s += ' ' + t('where.notNamed', { bank: mine });
      else if (a.bank === 'none') s += ' ' + t('where.noBank');
      else if (a.bank) s += ' ' + t('where.askOwn');
      return s;
    }
    return t('where.unnamed') + ' ' + (mine ? t('where.askBanker', { bank: mine }) : t('where.askAny'));
  }

  // The single sentence the whole product exists to produce: "the moment she finds the door".
  function nextStep(country, a, ms, gs, t) {
    var loan = ms.filter(function (m) { return m.p.type !== 'guarantee'; })[0];
    if (loan) {
      var p = loan.p, names = (p.lenders || []).map(function (k) { return lenderName(country, k); });
      if (names.length && p.lenders.indexOf(a.bank) >= 0) return t('next.ownBank', { bank: lenderName(country, a.bank), product: p.name });
      if (names.length) return t('next.lenders', { product: p.name, lenders: names.join(', ') });
      return t('next.any', { product: p.name });
    }
    var open = gs.filter(function (g) { return g.status === 'check'; })[0] || gs[0];
    if (open) return t('next.grantOnly', { grant: open.name });
    if (ms.length) return t('next.any', { product: ms[0].p.name });
    return t('next.none');
  }

  // x = { lost: [paper ids lost], missing: [paper ids lost or never had], vouchers: ["Name (role)"] }
  function bankScript(country, a, ms, x, t) {
    var loans = ms.filter(function (m) { return m.p.type !== 'guarantee'; });
    var g = ms.filter(function (m) { return m.p.type === 'guarantee'; })[0];
    if (!loans.length && !g) return t('next.none');
    var sector = t('sectorWord.' + (a.sector || 'other'));
    var s = a.region ? t('script.open', { sector: sector, region: a.region }) : t('script.openNoRegion', { sector: sector });
    if (a.disaster === 'yes') s += ' ' + t('script.disaster', { event: country.event });
    s += ' ' + (loans.length ? t('script.apply', { product: loans[0].p.name }) : t('script.loan'));
    if (g) s += ' ' + t('script.guarantee', { product: g.p.name });
    if (x && x.lost && x.lost.length) {
      var words = x.lost.map(function (id) { var p = paper(country, id); return p ? (p.spoken || p.label) : id; });
      s += ' ' + t('script.lost', { papers: words.join(', ') });
      s += ' ' + (x.vouchers && x.vouchers.length ? t('script.vouch', { people: x.vouchers.join(' ' + t('and') + ' ') }) : t('script.vouchAny'));
      s += ' ' + t('script.goAhead');
    }
    return s + ' ' + t('script.close');
  }
  function paper(country, id) { return (country.papers || []).filter(function (p) { return p.id === id; })[0]; }

  function documents(country, a, x) {
    var missing = (x && x.missing) || [];
    return (country.documents || []).filter(function (d) {
      if (d.unlessMissing && missing.indexOf(d.unlessMissing) >= 0) return false;
      if (d.ifAnyMissing && !missing.length) return false;
      return test(d.when, a);
    }).map(function (d) { return d.text; });
  }
  function replaceTips(country, papers) {
    return (country.papers || []).filter(function (p) { return papers[p.id] === 'lost' || papers[p.id] === 'never'; })
      .map(function (p) { return papers[p.id] === 'never' && p.never ? p.never : p.replace; });
  }

  function grantStatus(g, t) { return g.status === 'closed' ? t('grant.closed', { date: g.closed }) : t('grant.' + g.status); }

  function planText(country, a, ms, gs, x, t) {
    var L = [t('plan.title'), '', t('plan.next'), nextStep(country, a, ms, gs, t), ''];
    if (gs.length) { L.push(t('plan.grants')); gs.forEach(function (g) { L.push('- ' + g.name + ', ' + g.from + ' (' + grantStatus(g, t) + '). ' + g.how); }); L.push(''); }
    if (ms.length) L.push(t('plan.loans'));
    ms.forEach(function (m, i) {
      L.push((i + 1) + '. ' + m.p.name + ' (' + m.p.terms.map(function (y) { return y[0] + ' ' + y[1]; }).join(', ') + ')');
      L.push('   ' + t('plan.where') + ': ' + lenderAdvice(country, m, a, t));
    });
    if (x && x.lost && x.lost.length) {
      L.push('', t('plan.lost') + ': ' + x.lost.map(function (id) { var p = paper(country, id); return p ? p.label : id; }).join(', '));
      if (x.vouchers && x.vouchers.length) L.push(t('plan.vouch') + ': ' + x.vouchers.join('; '));
    }
    L.push('', t('plan.say'), bankScript(country, a, ms, x, t), '', t('plan.bring'));
    documents(country, a, x).forEach(function (d) { L.push('- ' + d); });
    L.push('', t('foot.fee'));
    return L.join('\n');
  }
  function spokenPlan(country, a, ms, gs, x, t) {
    if (!ms.length && !gs.length) return t('spoken.none');
    var s = nextStep(country, a, ms, gs, t) + ' ';
    var og = gs.filter(function (g) { return g.status === 'check'; })[0];
    if (og) s += t('spoken.grant', { grant: og.name, from: og.from }) + ' ';
    if (ms.length) s += t('spoken.best', { product: ms[0].p.name }) + ' ' + ms[0].p.what + ' ';
    if (ms.length > 1) s += t('spoken.also', { list: ms.slice(1, 4).map(function (m) { return m.p.name; }).join(', ') }) + ' ';
    s += t('spoken.say') + ' ' + bankScript(country, a, ms, x, t);
    return s.slice(0, 1900);
  }

  // meta = { id, name, phone, story, date }
  function applicationDocument(country, a, ms, gs, x, t, meta) {
    meta = meta || {};
    var F = fields(country, t), D = [];
    var add = function (style, text) { D.push({ style: style, text: text }); };
    D.push({ style: 'logo', text: t('appName'), sub: t('themeLine') }); add('rule'); add('h2', t('pdf.title'));
    add('b', t('pdf.id') + ': ' + (meta.id || t('pdf.notSaved')));
    add('p', t('pdf.date') + ': ' + (meta.date || new Date().toISOString().slice(0, 10)));
    add('h2', t('pdf.applicant'));
    add('p', t('pdf.name') + ': ' + (meta.name || t('pdf.notGiven')));
    add('p', t('pdf.phone') + ': ' + (meta.phone || t('pdf.notGiven')));
    add('h2', t('pdf.business'));
    F.forEach(function (f) {
      var o = f.options.filter(function (q) { return q[0] === a[f.key]; })[0];
      add('p', f.label.replace(/\?$/, '') + ': ' + (o ? o[1] : t('pdf.notGiven')) + (meta.other && meta.other[f.key] ? ' - ' + String(meta.other[f.key]).slice(0, 200) : ''));
    });
    if (meta.story) { add('h2', t('pdf.story')); add('p', meta.story); }
    if (x && x.missing && x.missing.length) {
      add('h2', t('plan.lost'));
      add('p', x.missing.map(function (id) { var p = paper(country, id); return p ? p.label : id; }).join(', '));
      if (x.vouchers && x.vouchers.length) add('p', t('plan.vouch') + ': ' + x.vouchers.join('; '));
    }
    add('h2', t('s3.nextStep')); add('b', nextStep(country, a, ms, gs, t));
    if (ms.length) {
      add('h2', t('s3.loans'));
      ms.forEach(function (m, i) {
        add('b', (i + 1) + '. ' + m.p.name + ' (' + t('fit.' + m.fit) + ')');
        add('p', m.p.terms.map(function (y) { return y[0] + ': ' + y[1]; }).join('   |   '));
        add('p', t('card.where') + ': ' + lenderAdvice(country, m, a, t));
      });
    }
    if (gs.length) {
      add('h2', t('s3.grants'));
      gs.forEach(function (g) { add('p', '\u2022 ' + g.name + ', ' + g.from + ' (' + grantStatus(g, t) + '). ' + g.how); });
    }
    add('h2', t('take.say')); add('p', bankScript(country, a, ms, x, t));
    add('h2', t('take.bring')); documents(country, a, x).forEach(function (d) { add('p', '\u2022 ' + d); });
    add('gap'); add('small', t('foot.pilot', { bank: country.developmentBank, date: country.checked }));
    add('small', t('foot.fee'));
    return D;
  }

  // ---- Open data: one application file any partner bank can receive ----------------------------
  function exportApplication(country, lang, story, a, papers, vouchers, ms, gs) {
    return {
      schema: 'onedoor.application/v1',
      createdAt: new Date().toISOString(),
      country: country.id,
      language: lang,
      story: story || '',
      answers: {
        sector: a.sector || null, disaster: a.disaster || null, need: a.need || null,
        amountBand: a.amount || null, salesBand: a.sales || null, yearsBand: a.years || null,
        collateral: a.collateral || null, bank: a.bank || null, region: a.region || null
      },
      papers: papers || {},
      vouchers: vouchers || [],
      matches: ms.map(function (m) { return { id: m.p.id, name: m.p.name, type: m.p.type, fit: m.fit, score: m.score }; }),
      grants: gs.map(function (g) { return { id: g.id, name: g.name, status: g.status }; })
    };
  }

  // ---- Fields --------------------------------------------------------------------------------
  function fields(country, t) {
    var opt = function (prefix, ids) { return ids.map(function (id) { return [id, t(prefix + '.' + id)]; }); };
    return [
      { key: 'sector', label: t('field.sector'), options: opt('sector', SECTORS) },
      { key: 'disaster', label: t('field.disaster', { event: country.event }), options: [['yes', t('yes')], ['no', t('no')]] },
      { key: 'need', label: t('field.need'), options: opt('need', NEEDS) },
      { key: 'amount', label: t('field.amount'), options: country.amountBands.map(function (b) { return [b.value, b.label]; }) },
      { key: 'sales', label: t('field.sales'), options: country.salesBands.map(function (b) { return [b.value, b.label]; }) },
      { key: 'years', label: t('field.years'), options: opt('years', ['0', '2', '5']) },
      { key: 'collateral', label: t('field.collateral'), options: opt('collateral', ['no', 'some', 'yes']) },
      { key: 'bank', label: t('field.bank'), options: Object.keys(country.lenders).map(function (k) { return [k, country.lenders[k]]; }) },
      { key: 'region', label: country.regionLabel, options: country.regions.map(function (r) { return [r, r]; }) }
    ];
  }
  function validAnswers(fieldList, obj) {
    var a = {};
    if (!obj || typeof obj !== 'object') return a;
    fieldList.forEach(function (f) {
      var v = obj[f.key] == null ? null : String(obj[f.key]);
      if (v !== null && f.options.some(function (o) { return o[0] === v; })) a[f.key] = v;
    });
    return a;
  }
  function band(bands, v) {
    // bands are ordered; a band's value is a representative figure, so pick by upper edges between them.
    for (var i = 0; i < bands.length - 1; i++) if (v < (Number(bands[i].value) + Number(bands[i + 1].value)) / 2) return bands[i].value;
    return bands[bands.length - 1].value;
  }

  // ---- Reading a story without AI: keyword patterns from the country file ---------------------------
  function readStory(country, text) {
    var s = String(text || '').toLowerCase(), R = country.reader, a = {};
    var first = function (list, extra) { for (var i = 0; i < list.length; i++) { if (extra && !extra(list[i])) continue; if (new RegExp(list[i][1]).test(s)) return list[i][0]; } return null; };
    var sec = first(R.sector); if (sec) a.sector = sec;
    if (new RegExp(R.disasterNo).test(s)) a.disaster = 'no'; else if (new RegExp(R.disasterYes).test(s)) a.disaster = 'yes';
    var need = first(R.need, function (row) { return row[2] !== 'disaster' || a.disaster === 'yes'; }); if (need) a.need = need;
    country.regions.forEach(function (r) { var l = r.toLowerCase(); if (s.indexOf(l) >= 0 || s.indexOf(l.replace('st. ', 'st ')) >= 0) a.region = r; });
    var bank = first(R.bank); if (bank) a.bank = bank;
    if (new RegExp(R.collateralNo).test(s)) a.collateral = 'no';
    var y = s.match(/(\d+)\s*years?(?! old)/); if (y) a.years = Number(y[1]) < 1 ? '0' : Number(y[1]) <= 3 ? '2' : '5';
    var re = new RegExp(country.currency.regex + '\\s*([\\d,.]*\\d)\\s*(million|mil\\b|m\\b|k\\b|thousand)?|\\b([\\d,.]*\\d)\\s*(million|mil\\b|thousand)\\b', 'g'), mm;
    var unitSize = country.currency.unit, salesCtx = new RegExp(R.salesContext);
    while ((mm = re.exec(s))) {
      var v = parseFloat((mm[1] || mm[3]).replace(/,/g, '')), unit = mm[2] || mm[4] || ''; if (isNaN(v)) continue;
      var raw = /^(million|mil|m)$/.test(unit) ? v * 1e6 : /^(k|thousand)$/.test(unit) ? v * 1e3 : v;
      var units = raw / unitSize;
      var before = s.slice(Math.max(0, mm.index - 30), mm.index); before = before.slice(before.lastIndexOf('. ') + 1);
      var after = s.slice(mm.index + mm[0].length, mm.index + mm[0].length + 12).split('. ')[0];
      if (salesCtx.test(before + ' ' + after)) { if (!a.sales) a.sales = salesBand(country, units); }
      else if (!a.amount) a.amount = amountBand(country, units);
    }
    return a;
  }
  // Band edges come from the labels' meaning, so a country file may give explicit "upTo" edges; otherwise midpoints.
  function amountBand(country, units) { return byEdges(country.amountBands, units); }
  function salesBand(country, units) { return byEdges(country.salesBands, units); }
  function byEdges(bands, v) {
    for (var i = 0; i < bands.length; i++) if (bands[i].upTo != null && v < bands[i].upTo) return bands[i].value;
    if (bands.some(function (b) { return b.upTo != null; })) return bands[bands.length - 1].value;
    return band(bands, v);
  }

  function claudePrompt(country, fieldList, story) {
    var spec = fieldList.map(function (f) { return '"' + f.key + '": one of ' + f.options.map(function (o) { return '"' + o[0] + '" (' + o[1] + ')'; }).join(', '); }).join('\n');
    return 'You read a small-business owner\'s story from ' + country.country + ' and fill in a form. The story may be in a local language or dialect, or come from speech-to-text. ' +
      'Reply with only one JSON object with exactly these keys. Use the code in quotes, or null when the story does not say. Do not guess. ' +
      '"disaster" means: was the business hit by ' + country.event + '. Money is in the local currency (' + country.currency.symbol + '); "amount" and "sales" are bands.\n\n' + spec +
      '\n\nStory:\n' + String(story).slice(0, 4000);
  }

  // The chat helper: answers come from the country file's FAQ, so every country writes its own.
  function answerQuestion(country, q) {
    var s = String(q || '').toLowerCase(), list = country.faq || [];
    for (var i = 0; i < list.length; i++) if (new RegExp(list[i].match).test(s)) return list[i].a;
    return country.faqFallback || '';
  }

  var api = {
    SECTORS: SECTORS, NEEDS: NEEDS, test: test, matchProducts: matchProducts, matchGrants: matchGrants, lenderAdvice: lenderAdvice,
    nextStep: nextStep, bankScript: bankScript, documents: documents, replaceTips: replaceTips, grantStatus: grantStatus,
    answerQuestion: answerQuestion, planText: planText, spokenPlan: spokenPlan, applicationDocument: applicationDocument, exportApplication: exportApplication, fields: fields, validAnswers: validAnswers,
    readStory: readStory, claudePrompt: claudePrompt, money: money, wholeMoney: wholeMoney
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.OneDoor = api;
})(typeof self !== 'undefined' ? self : this);
