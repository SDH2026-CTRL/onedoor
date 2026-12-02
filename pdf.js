/* OneDoor PDF: a small PDF writer with no dependencies, so the application can be saved as a PDF on a weak
   signal or offline. Text only, A4, built-in Helvetica. Runs in the browser and in Node.

     OneDoorPDF.make([{ style: 'h1' | 'h2' | 'p' | 'b' | 'small' | 'rule' | 'gap', text }]) -> Uint8Array   */
(function (root) {
  'use strict';
  var W = 595, H = 842, M = 44, MAXW = W - 2 * M;
  var STYLE = {
    h1: { size: 20, bold: true, lead: 1.25, before: 0, after: 4 },
    h2: { size: 12.5, bold: true, lead: 1.3, before: 12, after: 3 },
    p: { size: 10.5, bold: false, lead: 1.4, before: 0, after: 2 },
    b: { size: 10.5, bold: true, lead: 1.4, before: 0, after: 2 },
    small: { size: 8.5, bold: false, lead: 1.35, before: 0, after: 2, grey: true }
  };
  // Characters outside Latin-1 that Helvetica's WinAnsi encoding still has, or a plain stand-in.
  var MAP = { '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '…': 0x85, '€': 0x80, 'Œ': 0x8C, 'œ': 0x9C, ' ': 0x20 };
  function bytes(s) {
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i), b = c < 256 ? c : (MAP[s[i]] || 0x3F);
      if (b < 32) b = 32;
      out += (b === 0x28 || b === 0x29 || b === 0x5C) ? '\\' + String.fromCharCode(b) : String.fromCharCode(b);
    }
    return out;
  }
  // Helvetica is close to half an em per character on average; narrow and wide letters are adjusted.
  function width(s, size, bold) {
    var w = 0;
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      w += /[ilj.,:;'|!]/.test(ch) ? 0.26 : /[ftrI()\-\[\] ]/.test(ch) ? 0.32 : /[mwMW@%]/.test(ch) ? 0.86 : /[A-Z0-9$#&]/.test(ch) ? 0.66 : 0.54;
    }
    return w * size * (bold ? 1.05 : 1);
  }
  function wrap(text, size, bold) {
    var lines = [];
    String(text == null ? '' : text).split('\n').forEach(function (para) {
      var words = para.split(/\s+/).filter(Boolean), line = '';
      if (!words.length) { lines.push(''); return; }
      words.forEach(function (w) {
        while (width(w, size, bold) > MAXW) {            // a single word wider than the page
          var cut = Math.max(1, Math.floor(w.length * MAXW / width(w, size, bold)) - 1);
          if (line) { lines.push(line); line = ''; }
          lines.push(w.slice(0, cut)); w = w.slice(cut);
        }
        var next = line ? line + ' ' + w : w;
        if (width(next, size, bold) > MAXW) { lines.push(line); line = w; } else line = next;
      });
      if (line) lines.push(line);
    });
    return lines;
  }

  function make(blocks) {
    var pages = [[]], links = [[]], y = H - M;
    function page() { return pages[pages.length - 1]; }
    function need(h) { if (y - h < M) { pages.push([]); links.push([]); y = H - M; } }
    blocks.forEach(function (b) {
      if (b.style === 'gap') { y -= 8; return; }
      if (b.style === 'logo') {
        need(48); var top = y;
        page().push('0.043 0.447 0.522 rg ' + M + ' ' + (top - 36) + ' 26 34 re f');
        page().push('1 1 1 rg ' + (M + 5) + ' ' + (top - 36) + ' 16 28 re f');
        page().push('1 0.541 0.357 rg ' + (M + 16) + ' ' + (top - 24) + ' 3 3 re f');
        page().push('0.05 0.17 0.2 rg BT /F2 22 Tf ' + (M + 36) + ' ' + (top - 20) + ' Td (' + bytes(b.text || '') + ') Tj ET');
        if (b.sub) page().push('0.28 0.38 0.42 rg BT /F1 10.5 Tf ' + (M + 36) + ' ' + (top - 34) + ' Td (' + bytes(b.sub) + ') Tj ET');
        y -= 46; return;
      }
      if (b.style === 'rule') { need(10); page().push('0.043 0.447 0.522 rg ' + M + ' ' + (y - 4).toFixed(1) + ' ' + MAXW + ' 2.2 re f'); y -= 14; return; }
      var s = STYLE[b.style] || STYLE.p, lh = s.size * s.lead;
      y -= s.before;
      wrap(b.text, s.size, s.bold).forEach(function (line) {
        need(lh);
        y -= lh;
        if (b.link) {   // a clickable web address: coloured, underlined, with a link area over the line
          var lw = Math.min(MAXW, width(line, s.size, s.bold));
          page().push('0.043 0.447 0.522 rg ' + M + ' ' + (y - 1.6).toFixed(1) + ' ' + lw.toFixed(1) + ' 0.6 re f');
          links[links.length - 1].push('<< /Type /Annot /Subtype /Link /Rect [' + M + ' ' + (y - 3).toFixed(1) + ' ' + (M + lw).toFixed(1) + ' ' + (y + s.size).toFixed(1) + '] /Border [0 0 0] /A << /S /URI /URI (' + bytes(b.link) + ') >> >>');
        }
        page().push((b.link ? '0.043 0.447 0.522 rg' : s.grey ? '0.38 g' : '0.06 0.15 0.11 rg') + ' BT /' + (s.bold ? 'F2' : 'F1') + ' ' + s.size + ' Tf ' + M + ' ' + y.toFixed(1) + ' Td (' + bytes(line) + ') Tj ET');
      });
      y -= s.after;
    });

    var objs = [];                       // object n is objs[n - 1]
    objs[0] = '<< /Type /Catalog /Pages 2 0 R >>';
    objs[2] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
    objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
    var kids = [];
    pages.forEach(function (ops, i) {
      var foot = '0.38 g BT /F1 8 Tf ' + M + ' 26 Td (' + bytes('OneDoor  -  page ' + (i + 1) + ' of ' + pages.length) + ') Tj ET';
      var stream = ops.concat([foot]).join('\n');
      var pageNo = objs.length + 1, contentNo = pageNo + 1, an = links[i] || [];
      var annots = an.length ? ' /Annots [' + an.map(function (x, k) { return (contentNo + 1 + k) + ' 0 R'; }).join(' ') + ']' : '';
      objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + contentNo + ' 0 R' + annots + ' >>');
      objs.push('<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream');
      an.forEach(function (x) { objs.push(x); });
      kids.push(pageNo + ' 0 R');
    });
    objs[1] = '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + pages.length + ' >>';

    var out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', offsets = [];
    objs.forEach(function (o, i) { offsets.push(out.length); out += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
    var xref = out.length;
    out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n';
    offsets.forEach(function (o) { out += ('0000000000' + o).slice(-10) + ' 00000 n \n'; });
    out += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
    var u8 = new Uint8Array(out.length);
    for (var i = 0; i < out.length; i++) u8[i] = out.charCodeAt(i) & 0xFF;
    return u8;
  }

  var api = { make: make, pages: function (blocks) { return 0; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.OneDoorPDF = api;
})(typeof self !== 'undefined' ? self : this);
