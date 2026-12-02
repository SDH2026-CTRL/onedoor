/* OneDoor app: the phone interface. All matching lives in engine.js; all country rules in countries/*.json;
   all interface words in i18n/*.json. This file only wires the three screens together. */
(function () {
  'use strict';
  var E = window.OneDoor, CFG = window.ONEDOOR_CONFIG || {};
  var $ = function (id) { return document.getElementById(id); };
  var LANGS = { en: 'English', es: 'Español', fr: 'Français', ht: 'Kreyòl' };
  var SPEECH = { en: null, es: 'es', fr: 'fr-FR', ht: 'ht' };
  var KEY = 'onedoor-profile', LANGKEY = 'onedoor-lang';
  var inClaude = !!(window.claude && window.claude.use);

  var en = {}, strings = {}, country = null, lang = 'en', FIELDS = [];
  var notes = {};   // what the person wrote when they chose "Something else"
  var answers = {}, papers = {}, isExample = true, helper = false, helped = 0, step = 0, lastRead = null;
  var appId = null, API = CFG.apiBase || '';
  var sample = null, tts = null, dict = null, dl = null, listening = false, speaking = false, rec = null;
  var story;

  function t(k, v) {
    var s = strings[k] != null ? strings[k] : en[k];
    if (s == null) return k;
    return s.replace(/\{(\w+)\}/g, function (m, n) { return v && v[n] != null ? v[n] : m; });
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function getJSON(url) { return fetch(url).then(function (r) { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); }); }
  function store(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }
  function read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }

  // ---- Words on the page ------------------------------------------------------------------------
  function applyStrings() {
    document.documentElement.lang = lang;
    Array.prototype.forEach.call(document.querySelectorAll('[data-t]'), function (n) { n.textContent = t(n.getAttribute('data-t')); });
    $('appName').textContent = t('appName');
    $('story').placeholder = t('s1.placeholder');
    $('lede').textContent = t('lede', { event: country.event });
    $('grantsNote').textContent = t('s3.grantsNote', { date: country.checked });
    $('reliefText').textContent = country.relief;
    $('vouchNote').textContent = country.vouchNote;
    $('docsNote').textContent = country.documentsNote;
    $('pilot').textContent = t('foot.pilot', { bank: country.developmentBank, date: country.checked });
    $('lang').setAttribute('aria-label', t('lang'));
    var src = $('sources'); src.textContent = t('foot.sources') + ': ';
    country.sources.forEach(function (s, i) { var a = el('a', null, s[0]); a.href = s[1]; a.target = '_blank'; a.rel = 'noopener'; if (i) src.append(' · '); src.append(a); });
    setSpeakLabel(); setListenLabel(); setSendLabel(); setSongLabel();
  }

  function buildFields() {
    FIELDS = E.fields(country, t);
    $('fieldsA').textContent = ''; $('fieldsB').textContent = '';
    FIELDS.forEach(function (f) {
      var lab = el('label'); lab.htmlFor = 'f-' + f.key; lab.id = 'l-' + f.key; lab.append(el('span', null, f.label));
      var sel = el('select'); sel.id = 'f-' + f.key;
      var blank = el('option', null, t('notSure')); blank.value = ''; sel.append(blank);
      f.options.forEach(function (o) { var op = el('option', null, o[1]); op.value = o[0]; sel.append(op); });
      sel.addEventListener('change', function () { if (sel.value) answers[f.key] = sel.value; else delete answers[f.key]; isExample = false; render(); });
      lab.append(sel, el('small', 'need', t('s2.need')));
      if (['sector', 'need', 'bank'].indexOf(f.key) >= 0) {
        var ot = el('input'); ot.type = 'text'; ot.id = 'o-' + f.key; ot.placeholder = t('other.placeholder'); ot.setAttribute('aria-label', f.label + ': ' + t('other.placeholder')); ot.maxLength = 200; ot.hidden = true;
        ot.addEventListener('input', function () { notes[f.key] = ot.value; saveProfile(); });
        lab.append(ot);
      } $(['sector', 'disaster', 'need', 'region'].indexOf(f.key) >= 0 ? 'fieldsA' : 'fieldsB').append(lab);
    });
  }
  function buildPapers() {
    var box = $('papers'); box.textContent = '';
    country.papers.forEach(function (p) {
      var row = el('div', 'paper'), lab = el('label', null, p.label); lab.htmlFor = 'p-' + p.id;
      var sel = el('select'); sel.id = 'p-' + p.id;
      [['', t('choose')], ['have', t('papers.have')], ['lost', t('papers.lost')], ['never', t('papers.never')]].forEach(function (o) { var op = el('option', null, o[1]); op.value = o[0]; sel.append(op); });
      sel.addEventListener('change', function () { if (sel.value) papers[p.id] = sel.value; else delete papers[p.id]; render(); });
      row.append(lab, sel); box.append(row);
    });
    ['v1role', 'v2role'].forEach(function (id) {
      var keep = $(id).value; $(id).textContent = '';
      var blank = el('option', null, t('choose')); blank.value = ''; $(id).append(blank);
      ['jp', 'pastor', 'principal', 'police', 'customer', 'leader'].forEach(function (r) { var op = el('option', null, t('role.' + r)); op.value = r; $(id).append(op); });
      $(id).value = keep;
    });
  }
  function buildExamples() {
    var box = $('examples'); box.textContent = '';
    country.examples.forEach(function (ex) {
      var b = el('button', 'chip', ex.label); b.type = 'button';
      b.addEventListener('click', function () { story.value = ex.story; answers = E.readStory(country, ex.story); lastRead = ex.story; isExample = true; render(); });
      box.append(b);
    });
  }

  // ---- State ------------------------------------------------------------------------------------
  function extra() {
    var lost = [], missing = [];
    country.papers.forEach(function (p) { if (papers[p.id] === 'lost') { lost.push(p.id); missing.push(p.id); } else if (papers[p.id] === 'never') missing.push(p.id); });
    var v = [['v1name', 'v1role'], ['v2name', 'v2role']].map(function (ids) { var n = $(ids[0]).value.trim(), r = $(ids[1]).value; return n ? n + (r ? ' (' + t('role.' + r) + ')' : '') : ''; }).filter(Boolean);
    return { lost: lost, missing: missing, vouchers: v };
  }
  function current() { return { ms: E.matchProducts(country, answers), gs: E.matchGrants(country, answers) }; }
  function saveProfile() {
    if (helper) return;
    if (isExample) store(KEY, null); else store(KEY, JSON.stringify({ story: story.value, answers: answers, papers: papers, appId: appId, notes: notes }));
  }
  function loadProfile() {
    try {
      var p = JSON.parse(read(KEY) || 'null');
      if (!p || typeof p.story !== 'string') return null;
      var pp = {}; country.papers.forEach(function (x) { var v = p.papers && p.papers[x.id]; if (v === 'have' || v === 'lost' || v === 'never') pp[x.id] = v; });
      return { story: p.story, answers: E.validAnswers(FIELDS, p.answers), papers: pp, appId: typeof p.appId === 'string' ? p.appId : null, notes: cleanNotes(p.notes) };
    } catch (e) { return null; }
  }
  function cleanNotes(n) { var o = {}; ['sector', 'need', 'bank'].forEach(function (k) { if (n && typeof n[k] === 'string' && n[k].trim()) o[k] = n[k].slice(0, 200); }); return o; }
  function resetPerson(keepSaved) {
    notes = {};
    story.value = ''; answers = {}; papers = {}; isExample = false; lastRead = null; appId = null;
    if (helper) { skipJoin = false; ['jName', 'jPhone', 'jFamily'].forEach(function (id) { $(id).value = ''; }); $('jConsent').checked = false; $('joinStatus').textContent = ''; }
    $('consent').checked = false; $('saveStatus').textContent = '';
    ['cName', 'cPhone', 'v1name', 'v1role', 'v2name', 'v2role'].forEach(function (id) { $(id).value = ''; });
    if (!keepSaved) store(KEY, null);
  }
  function useExample() { var ex = country.examples[0]; story.value = ex.story; answers = E.readStory(country, ex.story); lastRead = ex.story; papers = {}; isExample = true; }
  function restoreOwn() {
    var s = loadProfile();
    if (s && s.story.trim()) { story.value = s.story; answers = s.answers; papers = s.papers; appId = s.appId; notes = s.notes || {}; lastRead = s.story; isExample = false; }
    else { story.value = ''; answers = {}; papers = {}; lastRead = null; isExample = false; }   // a new visitor starts with an empty form
  }

  // ---- Screens ----------------------------------------------------------------------------------
  // One thing per screen. Screens with nothing to show are skipped.
  var ALL = ['st0', 'st1', 'st2', 'st2b', 'st3', 'st4', 'st5', 'st6', 'st7', 'st8'], tab = 'home';
  var JOINKEY = 'onedoor-joined', joined = false, skipJoin = false;
  function steps() {
    var c = current(), S = (helper ? !skipJoin : (!joined && !skipJoin)) ? ['st0'] : [];
    S.push('st1', 'st2', 'st2b', 'st3');
    if (c.gs.length || E.test(country.reliefWhen, answers) || answers.need === 'refinance') S.push('st4');
    if (c.ms.length > 1) S.push('st5');
    S.push('st6', 'st7'); if (API) S.push('st8');
    return S;
  }
  function go(n, quiet) {
    var S = steps();
    step = Math.max(0, Math.min(S.length - 1, n));
    ALL.forEach(function (id) { $(id).hidden = id !== S[step]; });
    $('progText').textContent = t('step', { n: step + 1, total: S.length });
    var dots = $('dots'); dots.textContent = '';
    S.forEach(function (x, i) { var d = el('i', i < step ? 'done' : i === step ? 'now' : ''); dots.append(d); });
    $('backBtn').hidden = false; $('backBtn').textContent = step === 0 ? t('tab.home') : t('nav.back');
    var f = $('fwdBtn'), last = step === S.length - 1;
    f.hidden = last && !helper;
    f.textContent = last ? t('nav.nextPerson') : S[step] === 'st1' ? t('nav.next1') : S[step + 1] === 'st3' ? t('nav.next2') : t('nav.next');
    $('nav').hidden = tab !== 'find' || S[step] === 'st0';
    if (!quiet) { window.scrollTo(0, 0); var h = $(S[step]).querySelector('h2'); if (h) { h.setAttribute('tabindex', '-1'); try { h.focus({ preventScroll: true }); } catch (e) {} } }
  }
  function setTab(name) {
    tab = name;
    $('viewHome').hidden = name !== 'home'; $('viewFind').hidden = name !== 'find'; $('viewNews').hidden = name !== 'news'; $('viewHelp').hidden = name !== 'help';
    $('progress').hidden = name !== 'find'; $('nav').hidden = name !== 'find' || steps()[step] === 'st0';
    Array.prototype.forEach.call($('tabs').children, function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-tab') === name)); });
    window.scrollTo(0, 0);
  }
  var LOOKS = ['reef', 'island', 'sunrise'], LOOKKEY = 'onedoor-look';
  function setLook(name, keep) {
    var look = LOOKS.indexOf(name) >= 0 ? name : 'reef';
    document.documentElement.setAttribute('data-look', look); $('look').value = look; if (keep) store(LOOKKEY, look);
  }
  function buildExtras() {
    var lk = $('look'), cur = document.documentElement.getAttribute('data-look') || 'reef'; lk.textContent = '';
    LOOKS.forEach(function (n) { var o = el('option', null, t('look.' + n)); o.value = n; lk.append(o); }); lk.value = cur; lk.setAttribute('aria-label', t('look.label'));
    $('newsNote').textContent = t('news.note', { date: country.checked });
    var nb = $('news'); nb.textContent = '';
    (country.news || []).forEach(function (n) {
      var c = el('article', 'card news'); c.append(el('span', 'pill grant', n.tag), el('h3', null, n.title), el('p', null, n.text));
      var m = el('p', 'src'); m.append(n.date + ' · '); var a = el('a', null, n.source); a.href = n.url; a.target = '_blank'; a.rel = 'noopener'; m.append(a); c.append(m); nb.append(c);
    });
    var nl = $('newsLinks'); nl.textContent = '';
    (country.newsLinks || []).forEach(function (x, i) { var a = el('a', null, x[0]); a.href = x[1]; a.target = '_blank'; a.rel = 'noopener'; if (i) nl.append(' · '); nl.append(a); });
    var cl = $('callList'); cl.textContent = '';
    if (country.callIn) {
      var ci = el('div', 'callin'); ci.append(el('p', 'sub', t('callin.title')), el('p', 'num', country.callIn.number));
      if (country.callIn.demo) ci.append(el('p', 'caution', t('callin.demo')));
      var ol = el('ol'); country.callIn.steps.forEach(function (x) { ol.append(el('li', null, x)); }); ci.append(ol); cl.append(ci);
    }
    var hh = $('hHow'), keepHow = hh.value; hh.textContent = '';
    ['call', 'whatsapp', 'text'].forEach(function (k) { var o = el('option', null, t('contact.' + k)); o.value = k; hh.append(o); }); if (keepHow) hh.value = keepHow;
    (country.callLines || []).forEach(function (L) {
      var row = el('div', 'callrow'); row.append(el('p', null, L.name));
      var nums = el('p'); L.numbers.forEach(function (n) { var a = el('a', null, n[0]); a.href = 'tel:' + n[1]; nums.append(a); }); row.append(nums); cl.append(row);
    });
    if (country.callNote) cl.append(el('p', 'note', country.callNote));
    $('personForm').hidden = false; $('hBtn').textContent = API ? t('person.button') : t('person.whatsapp');
    var pl = $('peopleList'); pl.textContent = '';
    (country.helpers || []).forEach(function (h) {
      var row = el('div', 'res'); row.append(el('p', 'for', h.who), el('p', 'note', h.what));
      var bt = el('button', 'ghost', t('people.ask')); bt.type = 'button';
      bt.addEventListener('click', function () { helpTo = h.who; $('hMsg').value = t('people.msg', { who: h.who }); $('personCard').scrollIntoView({ block: 'start' }); $('hName').focus(); });
      row.append(bt); pl.append(row);
    });
    // Banks and what each is a named lender for, worked out from the products in the country file.
    var bl = $('bankList'); bl.textContent = ''; $('bankNote').textContent = country.bankAsk || '';
    Object.keys(country.lenders).forEach(function (k) {
      if (k === 'none' || k === 'otherbank') return;
      var names = country.products.filter(function (p) { return (p.lenders || []).indexOf(k) >= 0; }).map(function (p) { return p.name; });
      var row = el('div', 'res'); row.append(el('p', 'for', country.lenders[k]), el('p', 'note', names.length ? t('banks.named') + ' ' + names.join(', ') : t('banks.generic')), el('p', 'note', t('banks.rep')));
      if (true) { var bt = el('button', 'ghost', t('banks.ask')); bt.type = 'button'; bt.addEventListener('click', function () { helpTo = country.lenders[k]; $('hMsg').value = t('banks.msg', { bank: country.lenders[k] }); $('personCard').scrollIntoView({ block: 'start' }); $('hName').focus(); }); row.append(bt); }
      bl.append(row);
    });
    var rb = $('resources'), hb = $('homeResources'); rb.textContent = ''; hb.textContent = '';
    (country.resources || []).forEach(function (r) {
      var c = el('article', 'card res'); c.append(el('p', 'for', r['for']), el('p', null, r.name), el('p', 'note', r.how));
      if (r.url) { var p = el('p'), a = el('a', null, r.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')); a.href = r.url; a.target = '_blank'; a.rel = 'noopener'; p.append(a); c.append(p); }
      rb.append(c); hb.append(c.cloneNode(true));
    });
  }

  var helpTo = '';   // the bank or helper the next call-back request is addressed to
  function card(m, open) {
    var d = el('details', 'match' + (open ? ' top' : '')); d.open = !!open;
    var s = el('summary'); s.setAttribute('data-show', t('card.show')); s.setAttribute('data-hide', t('card.hide'));
    s.append(el('h3', null, m.p.name), el('span', 'pill ' + m.fit, t('fit.' + m.fit))); d.append(s);
    var b = el('div', 'body'); b.append(el('p', 'note', m.p.kind));
    var dlist = el('dl', 'terms'); m.p.terms.forEach(function (x) { var w = el('div'); w.append(el('dt', null, x[0]), el('dd', null, x[1])); dlist.append(w); }); b.append(dlist);
    var why = el('div'); why.append(el('p', 'sub', t('card.why'))); var ul = el('ul'); ul.append(el('li', null, m.p.what));
    m.why.forEach(function (w) { ul.append(el('li', null, w)); });
    if (m.cost) ul.append(el('li', null, t('card.cost', { amount: E.money(country, m.cost.amount), years: m.cost.years, rate: m.cost.rate, monthly: E.wholeMoney(country, m.cost.monthly) })));
    why.append(ul); b.append(why);
    var go2 = el('div', 'go'); go2.append(el('p', 'sub', t('card.where')), el('p', null, E.lenderAdvice(country, m, answers, t))); b.append(go2);
    var caut = m.caution.slice(); if (m.overCap) caut.push(t('card.overCap'));
    if (caut.length) b.append(el('p', 'caution', t('card.know') + ': ' + caut.join(' ')));
    var src = el('p', 'note'), a = el('a', null, t('card.source')); a.href = m.p.url; a.target = '_blank'; a.rel = 'noopener'; src.append(a); b.append(src);
    d.append(b); return d;
  }
  function grantCard(g) {
    var d = el('details', 'match');
    var s = el('summary'); s.setAttribute('data-show', t('card.show')); s.setAttribute('data-hide', t('card.hide'));
    s.append(el('h3', null, g.name), el('span', 'pill grant', E.grantStatus(g, t))); d.append(s);
    var b = el('div', 'body'); b.append(el('p', 'note', g.from), el('p', null, g.what));
    var how = el('div', 'go'); how.append(el('p', 'sub', t('card.how')), el('p', null, g.how)); b.append(how);
    var src = el('p', 'note'), a = el('a', null, t('card.source') + ': ' + g.source); a.href = g.url; a.target = '_blank'; a.rel = 'noopener'; src.append(a); b.append(src);
    d.append(b); return d;
  }

  function renderOutputs() {
    var c = current(), x = extra();
    $('vouchBox').hidden = !x.missing.length;
    var rp = $('replace'); rp.textContent = ''; E.replaceTips(country, papers).forEach(function (tip) { rp.append(el('li', null, tip)); });
    $('nextStepText').textContent = E.nextStep(country, answers, c.ms, c.gs, t);
    $('scriptText').textContent = E.bankScript(country, answers, c.ms, x, t);
    var b = $('bring'); b.textContent = ''; E.documents(country, answers, x).forEach(function (y) { b.append(el('li', null, y)); });
    $('waLink').href = 'https://wa.me/?text=' + encodeURIComponent((E.nextStep(country, answers, c.ms, c.gs, t) + '\n\n' + t('take.say') + ': ' + E.bankScript(country, answers, c.ms, x, t)).slice(0, 900));
  }
  function render() {
    FIELDS.forEach(function (f) { $('f-' + f.key).value = answers[f.key] || ''; $('l-' + f.key).classList.toggle('unset', !answers[f.key]); });
    country.papers.forEach(function (p) { $('p-' + p.id).value = papers[p.id] || ''; });
    ['sector', 'need', 'bank'].forEach(function (k) { var o = $('o-' + k), on = answers[k] === 'other' || answers[k] === 'otherbank'; o.hidden = !on; if (document.activeElement !== o) o.value = on ? (notes[k] || '') : ''; });
    $('bannerText').textContent = isExample ? t('banner.example') : t('banner.saved');
    $('banner').hidden = helper || (!isExample && !story.value.trim());
    $('forgetBtn').hidden = isExample;
    $('helperBar').hidden = !helper; $('helperText').textContent = t('helper.bar', { n: helped });
    var c = current(), ms = c.ms, gs = c.gs;
    $('matchSummary').textContent = ms.length || gs.length ? t('s3.summary', { loans: ms.length, grants: gs.length }) : '';
    var gb = $('grants'); gb.textContent = ''; gs.forEach(function (g, i) { var gc = grantCard(g); gc.open = i === 0; gb.append(gc); });
    $('reliefBlock').hidden = !(E.test(country.reliefWhen, answers) || answers.need === 'refinance');
    var tm = $('topMatch'); tm.textContent = ''; if (ms.length) tm.append(card(ms[0], true));
    var mb = $('matches'); mb.textContent = ''; ms.slice(1).forEach(function (m) { mb.append(card(m, false)); });
    renderOutputs(); setSendLabel(); saveProfile(); go(step, true);
  }

  // ---- Reading the story --------------------------------------------------------------------------
  function askClaude(prompt) {
    if (sample) return sample.json(prompt, { modelTier: 'quick' });
    if (CFG.readerEndpoint) return fetch(CFG.readerEndpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: prompt }) }).then(function (r) { if (!r.ok) throw new Error('reader ' + r.status); return r.json(); });
    return null;
  }
  function readNow() {
    var text = story.value.trim();
    if (!text || text === lastRead) return;
    lastRead = text;
    isExample = country.examples.some(function (e) { return e.story === text; });
    answers = E.readStory(country, text); render();
    var p = askClaude(E.claudePrompt(country, FIELDS, text));
    if (!p) return;
    $('readStatus').textContent = t('s2.reading');
    p.then(function (obj) {
      if (story.value.trim() !== text) return;
      var got = E.validAnswers(FIELDS, obj); Object.keys(got).forEach(function (k) { answers[k] = got[k]; });
      render(); $('readStatus').textContent = t('s2.readClaude');
    }, function (e) { if (e && /not_granted|sampling_disabled|not_declared|capability_disabled/.test(e.code || '')) sample = null; $('readStatus').textContent = t('s2.hint'); });
  }

  // ---- Voice in: Claude dictation where offered, else the browser's speech recognition ---------------
  var SR = !inClaude && (window.SpeechRecognition || window.webkitSpeechRecognition);
  function setSpeakLabel() { $('speakBtn').textContent = listening ? t('s1.stop') : t('s1.speak'); }
  function setListening(on) { listening = on; setSpeakLabel(); $('micStatus').textContent = on ? t('s1.listening') : ''; }
  function addWords(text) { if (!text) return; if (isExample) { story.value = ''; isExample = false; } story.value = (story.value ? story.value.trim() + ' ' : '') + text.trim(); }
  function toggleSpeak() {
    if (dict) { if (listening) dict.stop().catch(function () {}); else { if (isExample) { story.value = ''; isExample = false; } dict.start().catch(function () { $('micStatus').textContent = t('s1.micOff'); }); } return; }
    if (!SR) return;
    if (listening && rec) { rec.stop(); return; }
    try {
      rec = new SR(); rec.lang = SPEECH[lang] || country.speechLanguage || 'en'; rec.continuous = true; rec.interimResults = false;
      rec.onresult = function (ev) { for (var i = ev.resultIndex; i < ev.results.length; i++) if (ev.results[i].isFinal) addWords(ev.results[i][0].transcript); };
      rec.onerror = function () { setListening(false); $('micStatus').textContent = t('s1.micOff'); };
      rec.onend = function () { var had = listening; setListening(false); if (had) render(); };
      if (isExample) { story.value = ''; isExample = false; }
      rec.start(); setListening(true);
    } catch (e) { setListening(false); $('micStatus').textContent = t('s1.micOff'); }
  }

  // ---- Voice out: Claude voice where offered, else the phone's own voice -----------------------------
  var synth = ('speechSynthesis' in window) ? window.speechSynthesis : null;
  function setListenLabel() { $('listenBtn').textContent = speaking ? t('take.stopListen') : t('take.listen'); }
  function setSpeaking(on) { speaking = on; setListenLabel(); }
  function toggleListen() {
    var c = current(), text = E.spokenPlan(country, answers, c.ms, c.gs, extra(), t);
    if (speaking) { if (tts) tts.stop().catch(function () {}); else if (synth) synth.cancel(); setSpeaking(false); return; }
    if (tts) { setSpeaking(true); tts.speak(text, lang === 'en' ? undefined : { language: lang === 'ht' ? 'fr' : lang }).then(function () { setSpeaking(false); }, function () { setSpeaking(false); }); return; }
    if (!synth) { $('copyStatus').textContent = t('take.noAudio'); return; }
    synth.cancel();
    var u = new SpeechSynthesisUtterance(text); u.lang = lang === 'en' ? (country.speechLanguage || 'en') : (SPEECH[lang] || lang); u.rate = 0.95;
    u.onend = u.onerror = function () { setSpeaking(false); };
    setSpeaking(true); synth.speak(u);
  }

  // ---- Saving -----------------------------------------------------------------------------------
  function saveFile(name, text, mime) {   // text may be a string or bytes
    var st = $('copyStatus');
    if (dl) { dl.save({ filename: name, data: text }).then(function () { st.textContent = t('take.saved'); }, function () { st.textContent = t('take.notSaved'); }); return; }
    try {
      var url = URL.createObjectURL(new Blob([text], { type: mime })), a = el('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000); st.textContent = t('take.saved');
    } catch (e) { st.textContent = t('take.notSaved'); }
  }

  // ---- Saving with the bank's team: an application ID that can be opened and changed later ----------
  function setSendLabel() { $('sendBtn').textContent = appId ? t('save.update') : t('save.button'); if (appId && !$('saveStatus').textContent) $('saveStatus').textContent = t('save.id', { id: appId }); }
  function payload() {
    var c = current(), x = extra();
    var app = E.exportApplication(country, lang, story.value, answers, papers, x.vouchers, c.ms, c.gs);
    app.household = $('jFamily').value || null;
    app.other = cleanNotes(notes);
    app.voucherDetail = [['v1name', 'v1role'], ['v2name', 'v2role']].map(function (ids) { return { name: $(ids[0]).value.trim(), role: $(ids[1]).value }; });
    return { application: app, contact: { name: $('cName').value.trim(), phone: $('cPhone').value.trim() }, consent: $('consent').checked, channel: helper ? 'helper' : 'web' };
  }
  function sendApplication() {
    var st = $('saveStatus');
    if (!$('cName').value.trim() || $('cPhone').value.replace(/\D/g, '').length < 7) { st.textContent = t('save.needContact'); ($('cName').value.trim() ? $('cPhone') : $('cName')).focus(); return; }
    if (!$('consent').checked) { st.textContent = t('save.needConsent'); return; }
    $('sendBtn').disabled = true;
    var post = function (id) { return fetch(API + '/applications' + (id ? '/' + encodeURIComponent(id) : ''), { method: id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload()) }); };
    post(appId).then(function (r) { if (r.status === 404 && appId) { appId = null; return post(null); } return r; })   // the saved ID no longer exists: save as new
      .then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then(function (d) { appId = d.id; isExample = false; st.textContent = t('save.done', { id: d.id }); setSendLabel(); saveProfile(); },
            function () { st.textContent = t('save.failed'); })
      .then(function () { $('sendBtn').disabled = false; });
  }
  function openApplication() {
    var id = $('openId').value.trim().toUpperCase(), st = $('openStatus'); if (!id) return;
    fetch(API + '/applications/' + encodeURIComponent(id)).then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).then(function (d) {
      var app = d.application || {}, a = app.answers || {};
      resetPerson(true);
      story.value = app.story || ''; lastRead = story.value.trim();
      answers = E.validAnswers(FIELDS, { sector: a.sector, disaster: a.disaster, need: a.need, amount: a.amountBand, sales: a.salesBand, years: a.yearsBand, collateral: a.collateral, bank: a.bank, region: a.region });
      country.papers.forEach(function (p) { var v = app.papers && app.papers[p.id]; if (v === 'have' || v === 'lost' || v === 'never') papers[p.id] = v; });
      notes = cleanNotes(app.other);
      (app.voucherDetail || []).slice(0, 2).forEach(function (v, i) { $('v' + (i + 1) + 'name').value = String(v.name || ''); $('v' + (i + 1) + 'role').value = String(v.role || ''); });
      $('cName').value = (d.contact && d.contact.name) || ''; $('cPhone').value = (d.contact && d.contact.phone) || ''; $('consent').checked = true;
      appId = d.id; isExample = false; $('saveStatus').textContent = t('save.id', { id: d.id });
      st.textContent = t('open.loaded', { id: d.id, status: t('status.' + d.status) });
      skipJoin = true; render(); go(steps().indexOf('st2'));
    }, function () { st.textContent = t('open.notFound'); });
  }

  // ---- Sign-up: name and phone once, used again when the application is saved ----------------------
  function join() {
    var name = $('jName').value.trim(), phone = $('jPhone').value.trim(), st = $('joinStatus');
    if (!name || phone.replace(/\D/g, '').length < 7) { st.textContent = t('save.needContact'); (name ? $('jPhone') : $('jName')).focus(); return; }
    if (!$('jConsent').checked) { st.textContent = t('save.needConsent'); return; }
    $('cName').value = name; $('cPhone').value = phone; $('consent').checked = true; st.textContent = '';
    if (!helper) { joined = true; store(JOINKEY, JSON.stringify({ name: name, phone: phone, family: $('jFamily').value })); }
    else skipJoin = true;
    if (API) fetch(API + '/signups', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: name, phone: phone, family: $('jFamily').value, consent: true, language: lang, channel: helper ? 'helper' : 'web' }) }).catch(function () {});
    go(0);
  }
  // A short original tune, made on the phone itself so there is no sound file to download.
  var song = null, player = null;
  var MUTEKEY = 'onedoor-muted';
  function setSongLabel() { var on = !!(song || player); $('songBtn').textContent = on ? t('join.songStop') : t('join.song'); $('muteBtn').textContent = on ? t('sound.mute') : t('sound.play'); }
  // The team's own recording is fetched only when someone taps the button; the built-in tune is the fallback.
  function toggleSong() {
    if (player) { player.pause(); player = null; store(MUTEKEY, '1'); setSongLabel(); return; }
    if (song) { synthSong(); store(MUTEKEY, '1'); return; }
    store(MUTEKEY, null);
    var a = new Audio('assets/song.m4a'); player = a; setSongLabel();
    var fail = function () { if (player === a) { player = null; synthSong(); } };
    a.addEventListener('ended', function () { if (player === a) { player = null; setSongLabel(); } });
    a.addEventListener('error', fail);
    var p = a.play(); if (p && p.catch) p.catch(fail);
  }
  // Plays by itself where the browser allows it; otherwise it starts at the first tap. Mute is remembered.
  function autoSong() {
    if (read(MUTEKEY) === '1' || player || song) return;
    var a = new Audio('assets/song.m4a'); player = a; setSongLabel();
    a.addEventListener('ended', function () { if (player === a) { player = null; setSongLabel(); } });
    var p = a.play();
    if (p && p.catch) p.catch(function () {
      if (player === a) { player = null; setSongLabel(); }
      // iPhones only allow sound from a real tap (a click), so keep trying on each tap until it starts.
      var tryStart = function (ev) {
        if (ev.target && ev.target.closest && ev.target.closest('#muteBtn, #songBtn')) return;
        if (read(MUTEKEY) === '1' || player || song) { document.removeEventListener('click', tryStart, true); return; }
        var b = new Audio('assets/song.m4a'); player = b; setSongLabel();
        b.addEventListener('ended', function () { if (player === b) { player = null; setSongLabel(); } });
        var q = b.play();
        if (q && q.then) q.then(function () { document.removeEventListener('click', tryStart, true); }, function () { if (player === b) { player = null; setSongLabel(); } });
      };
      document.addEventListener('click', tryStart, true);
    });
  }
  function synthSong() {
    if (song) { try { song.close(); } catch (e) {} song = null; setSongLabel(); return; }
    var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    var ctx = new AC(), t0 = ctx.currentTime + 0.05, beat = 0.42;
    var F = { C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0, A4: 440.0, C5: 523.25, D5: 587.33, E5: 659.25, C3: 130.81, F3: 174.61, G3: 196.0, A3: 220.0 };
    var tune = ['C4', 'E4', 'G4', 'C5', 'A4', 'G4', 'E4', 'G4', 'F4', 'A4', 'C5', 'A4', 'G4', 'E4', 'D4', 'E4', 'C4', 'E4', 'G4', 'C5', 'D5', 'C5', 'A4', 'G4', 'F4', 'G4', 'A4', 'G4', 'E4', 'D4', 'C4', 'C4'];
    var bass = ['C3', 'A3', 'F3', 'G3', 'C3', 'A3', 'F3', 'C3'];
    var note = function (f, at, len, vol, type) {
      var o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.value = f;
      g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vol, at + 0.03); g.gain.exponentialRampToValueAtTime(0.001, at + len);
      o.connect(g); g.connect(ctx.destination); o.start(at); o.stop(at + len + 0.05);
    };
    tune.forEach(function (n, i) { note(F[n], t0 + i * beat, beat * 1.6, 0.16, 'triangle'); });
    bass.forEach(function (n, i) { note(F[n], t0 + i * beat * 4, beat * 3.8, 0.1, 'sine'); });
    song = ctx; setSongLabel();
    setTimeout(function () { if (song === ctx) { try { ctx.close(); } catch (e) {} song = null; setSongLabel(); } }, (tune.length * beat + 1.2) * 1000);
  }

  // ---- Chat helper: answers from the country file; Claude words the answer when it is available -------
  function bubble(cls, text) { var b = el('div', 'bubble ' + cls, text); $('chatLog').append(b); return b; }
  function askChat(q) {
    q = String(q || $('chatQ').value).trim(); if (!q) { $('chatQ').focus(); return; }
    $('chatQ').value = ''; bubble('me', q);
    var local = E.answerQuestion(country, q), b = bubble('bot', local);
    if (!sample) return;
    var facts = (country.faq || []).map(function (f) { return '- ' + f.a; }).join('\n');
    sample('You are the OneDoor helper for small business owners in ' + country.country + ' after ' + country.event + '. Answer the question in at most three short, plain sentences' + (lang === 'en' ? '' : ', in the language with code ' + lang) + '. Use only these facts and do not invent programmes, amounts, dates or phone numbers. If the facts do not cover it, say you are not sure and suggest asking their bank.\n\nFacts:\n' + facts + '\n\nQuestion: ' + q.slice(0, 500), { modelTier: 'quick', cache: false })
      .then(function (r) { if (r && r.text) b.textContent = r.text; }, function (e) { if (e && /not_granted|sampling_disabled|not_declared|capability_disabled/.test(e.code || '')) sample = null; });
  }
  function buildChat() {
    var box = $('chatChips'); box.textContent = '';
    (country.faq || []).slice(0, 5).forEach(function (f) { var c = el('button', 'chip', f.q); c.type = 'button'; c.addEventListener('click', function () { askChat(f.q); }); box.append(c); });
    $('chatQ').placeholder = t('chat.placeholder');
  }

  // ---- Start ------------------------------------------------------------------------------------
  function setLang(code, first) {
    lang = LANGS[code] ? code : 'en';
    var p = lang === 'en' ? Promise.resolve(en) : getJSON('i18n/' + lang + '.json').catch(function () { return {}; });
    return p.then(function (s) {
      strings = s; if (!first) store(LANGKEY, lang);
      $('lang').value = lang; applyStrings(); buildFields(); buildPapers(); buildExamples(); buildExtras(); buildChat(); render();
    });
  }

  function wire() {
    Object.keys(LANGS).forEach(function (k) { var o = el('option', null, LANGS[k]); o.value = k; $('lang').append(o); });
    $('lang').addEventListener('change', function () { setLang($('lang').value); });
    story.addEventListener('input', function () { isExample = false; });
    $('fwdBtn').addEventListener('click', function () {
      var S = steps();
      if (step === S.length - 1) { if (helper) { helped += 1; resetPerson(true); render(); go(0); } return; }
      if (S[step] === 'st1') { readNow(); if (!$('readStatus').textContent || $('readStatus').textContent === t('s2.readClaude')) $('readStatus').textContent = t('s2.hint'); }
      go(step + 1);
    });
    $('backBtn').addEventListener('click', function () { if (step === 0) setTab('home'); else go(step - 1); });
    $('homeLogo').addEventListener('click', function () { setTab('home'); });
    $('homeLogo').addEventListener('keydown', function (e) { if (e.key === 'Enter') setTab('home'); });
    Array.prototype.forEach.call($('tabs').children, function (b) { b.addEventListener('click', function () { setTab(b.getAttribute('data-tab')); }); });
    $('look').addEventListener('change', function () { setLook($('look').value, true); });
    $('tileStart').addEventListener('click', function () { setTab('find'); go(step, true); });
    $('tileNews').addEventListener('click', function () { setTab('news'); });
    $('tileCall').addEventListener('click', function () { setTab('help'); $('personCard').scrollIntoView({ block: 'start' }); });
    $('hBtn').addEventListener('click', function () {
      var name = $('hName').value.trim(), phone = $('hPhone').value.trim(), st = $('hStatus');
      if (!name || phone.replace(/\D/g, '').length < 7) { st.textContent = t('save.needContact'); return; }
      var how = t('contact.how') + ' ' + t('contact.' + ($('hHow').value || 'call')) + '.';
      if (!API) {   // the public site has no server, so the request goes out through the person's own WhatsApp
        var w = el('a'); w.href = 'https://wa.me/?text=' + encodeURIComponent(t('appName') + ': ' + ($('hMsg').value.trim() || t('person.title')) + ' ' + how + ' - ' + name + ', ' + phone); w.target = '_blank'; w.rel = 'noopener';
        document.body.append(w); w.click(); w.remove(); st.textContent = t('person.waDone'); return;
      }
      $('hBtn').disabled = true;
      fetch(API + '/help', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: name, phone: phone, message: $('hMsg').value.trim(), to: $('hMsg').value.trim() ? helpTo : '', how: $('hHow').value || 'call', language: lang, applicationId: appId }) })
        .then(function (r) { if (!r.ok) throw new Error(String(r.status)); st.textContent = t('person.done'); $('hMsg').value = ''; helpTo = ''; }, function () { st.textContent = t('save.failed'); })
        .catch(function () { st.textContent = t('save.failed'); })
        .then(function () { $('hBtn').disabled = false; });
    });
    $('tileSpeak').addEventListener('click', function () { skipJoin = true; setTab('find'); go(steps().indexOf('st1')); if (!listening) toggleSpeak(); });
    $('tileHelp').addEventListener('click', function () { setTab('help'); });
    $('tileOpen').addEventListener('click', function () { skipJoin = true; setTab('find'); go(steps().indexOf('st1')); var d = document.querySelector('#st1 details.more'); d.open = true; $('openId').focus(); $('openId').scrollIntoView({ block: 'center' }); });
    $('clearBtn').addEventListener('click', function () { resetPerson(); render(); story.focus(); });
    $('forgetBtn').addEventListener('click', function () { resetPerson(); store(JOINKEY, null); joined = false; ['jName', 'jPhone', 'jFamily', 'cName', 'cPhone'].forEach(function (id) { $(id).value = ''; }); $('jConsent').checked = $('consent').checked = false; render(); go(0); });
    $('helper').addEventListener('change', function () { helper = $('helper').checked; resetPerson(true); if (!helper) restoreOwn(); render(); if (helper) story.focus(); });
    ['v1name', 'v1role', 'v2name', 'v2role'].forEach(function (id) { $(id).addEventListener('input', renderOutputs); $(id).addEventListener('change', renderOutputs); });
    $('sendBtn').addEventListener('click', sendApplication);
    $('openBtn').addEventListener('click', openApplication);
    $('joinBtn').addEventListener('click', join);
    $('skipBtn').addEventListener('click', function () { skipJoin = true; go(0); });
    $('songBtn').addEventListener('click', toggleSong);
    $('muteBtn').addEventListener('click', toggleSong);
    $('chatBtn').addEventListener('click', function () { askChat(); });
    $('chatQ').addEventListener('keydown', function (e) { if (e.key === 'Enter') askChat(); });
    $('speakBtn').addEventListener('click', toggleSpeak);
    $('listenBtn').addEventListener('click', toggleListen);
    $('copyBtn').addEventListener('click', function () {
      var c = current(), txt = E.planText(country, answers, c.ms, c.gs, extra(), t), st = $('copyStatus');
      var fallback = function () { var r = document.createRange(); r.selectNodeContents($('scriptText')); var s = getSelection(); s.removeAllRanges(); s.addRange(r); st.textContent = t('take.selected'); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(function () { st.textContent = t('take.copied'); }, fallback); else fallback();
    });
    $('saveBtn').addEventListener('click', function () { var c = current(); saveFile('my-financing-plan.txt', E.planText(country, answers, c.ms, c.gs, extra(), t), 'text/plain'); });
    $('pdfBtn').addEventListener('click', function () {
      var c = current(), x = extra();
      var doc = E.applicationDocument(country, answers, c.ms, c.gs, x, t, { id: appId, name: $('cName').value.trim(), phone: $('cPhone').value.trim(), story: story.value.trim(), other: cleanNotes(notes) });
      saveFile((appId || 'onedoor') + '-application.pdf', new Blob([window.OneDoorPDF.make(doc)], { type: 'application/pdf' }), 'application/pdf');
    });
    $('fileBtn').addEventListener('click', function () {
      var c = current(), x = extra();
      saveFile('onedoor-application.json', JSON.stringify(E.exportApplication(country, lang, story.value, answers, papers, x.vouchers, c.ms, c.gs), null, 2), 'application/json');
    });
  }

  function capabilities() {
    $('listenBtn').hidden = !synth;
    $('openBox').hidden = $('tileOpen').hidden = !API;
    $('speakBtn').hidden = $('tileSpeak').hidden = !SR;
    $('saveBtn').hidden = $('fileBtn').hidden = $('pdfBtn').hidden = inClaude;   // a page inside Claude can only save through the downloads capability
    if (!inClaude) return;
    var use = function (n) { return window.claude.use(n).catch(function () { return null; }); };
    use('sample').then(function (s) { sample = s || null; });
    use('tts').then(function (x) { if (x) { tts = x; $('listenBtn').hidden = false; } });
    use('downloads').then(function (d) { if (d) { dl = d; $('saveBtn').hidden = $('fileBtn').hidden = $('pdfBtn').hidden = false; } });
    use('dictation').then(function (d) {
      if (!d) return; dict = d; $('speakBtn').hidden = $('tileSpeak').hidden = false;
      d.onFinal(function (e) { addWords(e.text); });
      d.onState(function (e) { var was = listening; setListening(e.state === 'listening'); if (was && !listening) render(); });
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    story = $('story');
    var hashLook = (location.hash.match(/^#look-(\w+)$/) || [])[1];
    document.documentElement.setAttribute('data-look', LOOKS.indexOf(hashLook) >= 0 ? hashLook : LOOKS.indexOf(read(LOOKKEY)) >= 0 ? read(LOOKKEY) : (LOOKS.indexOf(CFG.look) >= 0 ? CFG.look : 'reef'));
    Promise.all([getJSON('i18n/en.json'), getJSON('countries/' + (CFG.country || 'jamaica') + '.json')]).then(function (r) {
      en = r[0]; country = r[1]; strings = en;
      wire(); FIELDS = E.fields(country, t);
      var saved = read(LANGKEY), nav = (navigator.language || 'en').slice(0, 2);
      lang = LANGS[saved] ? saved : (LANGS[nav] ? nav : 'en');
      buildFields(); buildPapers(); restoreOwn(); capabilities();
      try { var j = JSON.parse(read(JOINKEY) || 'null'); if (j && j.name) { joined = true; $('cName').value = $('jName').value = String(j.name); $('cPhone').value = $('jPhone').value = String(j.phone || ''); $('jFamily').value = String(j.family || ''); } } catch (e) {}
      return setLang(lang, true);
    }).then(function () { go(0, true); setTab('home'); document.body.classList.add('ready'); if (!inClaude) autoSong(); })
      .catch(function (e) { $('lede').textContent = 'Could not load. Check your connection and reload. (' + e.message + ')'; });
    if (!inClaude && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(function () {});
  });
})();
