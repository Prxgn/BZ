/*
 * Reads the item lines off a photo or PDF of a supplier's invoice, in the
 * browser, with nothing but the files in public/invoice-reader.
 *
 * No AI service, no key, no bill and no upload: the photo stays on the
 * device that took it. This used to be a language model behind an API key,
 * which is a feature that is off until somebody sets one and pays for it.
 *
 * It is slow on purpose, a minute or two a page, because one reading of a
 * phone photo cannot be trusted with money. The page is pulled level, its
 * ruled lines are taken out, and it is read a row at a time, twice; rows
 * still in doubt are read twice more. No supplier's layout is written down
 * here: the columns are found by what multiplies out (findColumns), so an
 * invoice nobody has seen before is read the same way as the rest.
 *
 * A line is "ok" only when quantity x cost equals the printed line total,
 * that total is known to be one, AND the barcode's check digit is right.
 * Everything else is "check" with the reason and a picture of the line. A
 * row of print that could not be read is still returned, empty, so nothing
 * is skipped quietly.
 *
 * What it cannot do is read a faint carbon copy. It says so (hardToRead).
 *
 * Plain JavaScript, typed by reader.d.ts beside it.
 */

const HOME = '/invoice-reader/';

/* Current devices do several sums at once and read a page in half the time;
   one too old for that gets the plain engine. These bytes are the smallest
   program that uses it, and asking whether it is valid does not run it. */
const FAST = [0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11];
const engine = () => {
  const fast = typeof WebAssembly === 'object' && WebAssembly.validate(new Uint8Array(FAST));
  return `${HOME}tesseract-core-${fast ? 'simd-' : ''}lstm.js`;
};

// Add suppliers here. Only the vendor name depends on this list; reading items does not.
const VENDORS = [
  { name: 'Red Bull Distribution Company', match: /RED\s*BULL\s*DISTRIB|redbulldistrib/i },
  { name: '7 Stars Wholesale', match: /7\s*STARS\s*WHOLESALE|ASHA\s*RETAIL|ASHAWHOLESALE/i },
  { name: 'PQ Wholesale', match: /PANTRY\s*QUIK|PQ\s*WHOLESALE|PQWHOLESALE/i },
  { name: 'Divine Distribution (PSM)', match: /DIVINE\s*DISTRIB|psmwpa/i },
  { name: 'Coca-Cola', match: /COCA.?COLA\s*(?:USA|BOTTLING|BEVERAGES)/i },
  { name: 'The H.T. Hackney Co.', match: /HACKNEY|621.?0100/i },
  { name: 'Gold Coast Eagle', match: /GOLD\s*COAST\s*EAG|7051 WIRELESS|355.?7685/i },
  { name: 'Seven-Up Snapple Southeast', match: /SEVEN.?UP|SNAPPLE|TRI COUNTY COMM|489.?0838/i },
];

// The height, in dots, at which the engine reads capitals best.
const PRINT = 30;

const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
const same = (a, b) => Math.abs(a - b) < 0.006;
const median = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

/* ---------- text -> items ---------- */

function upcValid(u) {
  if (!/^\d{12}$/.test(u)) return false;
  let sum = 0;
  for (let i = 0; i < 11; i++) sum += Number(u[i]) * (i % 2 ? 1 : 3);
  return (10 - sum % 10) % 10 === Number(u[11]);
}

// Same check digit rule for every retail barcode: UPC-A, EAN-8, EAN-13 and 14-digit case codes.
function barcodeValid(u) {
  if (!/^(\d{8}|\d{12,14})$/.test(u)) return false;
  let sum = 0;
  for (let i = u.length - 2, w = 3; i >= 0; i--, w = 4 - w) sum += Number(u[i]) * w;
  return (10 - sum % 10) % 10 === Number(u[u.length - 1]);
}

const DIGIT_LOOKALIKE = { O: '0', o: '0', Q: '0', D: '0', B: '8', S: '5', s: '5', I: '1', l: '1', L: '1', '|': '1', Z: '2', z: '2' };
const toDigits = s => s.replace(/[^\d]/g, c => DIGIT_LOOKALIKE[c] || '');

// Finds the barcode in a line, tolerating look-alike letters and ruled lines read as digits.
function findUpc(text) {
  const runs = [];
  const re = /[\dOoQDBSsIlLZz|]{10,16}/g;
  for (let m; (m = re.exec(text));) {
    if (m[0].replace(/\D/g, '').length < 9) continue;
    const d = toDigits(m[0]), start = m.index, end = m.index + m[0].length;
    // Longer than twelve is either a longer code, or a UPC with the quantity box or a ruled line stuck to
    // it. The last twelve are tried first, then the whole, then the first twelve. A piece out of the
    // middle can pass the check digit by luck, so it is never offered.
    if (d.length > 12) {
      const tail = d.slice(-12), clean = /^\d+$/.test(m[0]);
      if (upcValid(tail)) runs.push({ upc: tail, valid: true, start, end });
      else if (clean && d.length < 15 && barcodeValid(d)) runs.push({ upc: d, valid: true, start, end });
      else if (d.length === 13 && upcValid(d.slice(0, 12)) && d[12] === '1') runs.push({ upc: d.slice(0, 12), valid: true, start, end });
      else runs.push({ upc: tail, valid: false, start, end });
    } else if (d.length === 12) runs.push({ upc: d, valid: upcValid(d), start, end, exact: true });
    if ((d.length === 11 || d.length === 10) && m.index < text.length * 0.5) runs.push({ upc: d, valid: false, start, end });
  }
  return runs.find(r => r.valid) || runs.find(r => r.exact) || runs[0] || null;
}

const UNIT = '(?:OZ|0Z|O2|02|OQZ|CT|CTN|CIN|CTH|CRN|CAN|CEN|PK|PC|STK|QT|PT|ML|LB|GAL|LTR|EA)';
const PACK_RE = new RegExp('^[^\\w.]*(\\d{0,3})\\s*([\\d./]*)\\s*[|\\[({b]?\\s*(' + UNIT + ')(?![A-Z]{2,}\\s*\\d{3})\\b[\\s|\\[({.]*', 'i');
const GLUED_ML = /^[^\w.]*(\d{1,3})\s+[^\w]*(\S{0,2}\/\s?1\.\s?\d)\s*ML\s*/i;

function findMoney(words) {
  // words: [{text,x0,x1}] - merges "22." + "58", accepts comma decimals
  const out = [];
  for (let i = 0; i < words.length; i++) {
    let t = words[i].text, x1 = words[i].x1, used = i;
    if (/\d[.,]$/.test(t) && words[i + 1] && /^\d\d\D*$/.test(words[i + 1].text)) { t += words[i + 1].text; x1 = words[i + 1].x1; used = i + 1; }
    const next = words[used + 1] ? words[used + 1].text : '';
    const m = t.match(/^[^\d.]{0,3}(\d{1,3}(?:,\d{3})+|\d{1,6})[.,](\d{2})\D{0,3}$/);
    if (m && !new RegExp('^' + UNIT + '\\b', 'i').test(next)) {
      out.push({ value: Number(m[1].replace(/,/g, '') + '.' + m[2]), x0: words[i].x0, x1 });
    }
    i = used;
  }
  return out;
}

const tidyName = s => s
  .replace(/[|\[\]{}_~“”"=<>«»©®]+/g, ' ')
  .replace(/^[\s.,:;'’\-*/\\]+/, '').replace(/[\s.,:;'’\-*\\]+$/, '')
  .replace(/\s+/g, ' ').trim();
const letters = s => (s.match(/[A-Za-z]/g) || []).length;

const SUMMARY_RE = /\b(sub\s*total|total|tot\s*sale|amount\s*due|balance|cases:|selling units|pkg|bottles|kegs|credits|sales\s*tax|whsle|phone|page|invoice|customer|account)\b/i;

// Headings that group items on wholesaler invoices.
const SECTIONS = [
  [/\bCIGS\b|CIGARETTE/i, 'Cigarettes'], [/TOBACCO\s+PROD/i, 'Tobacco'], [/\bCANDY\b/i, 'Candy'], [/\bGROCERY\b/i, 'Grocery'],
  [/DAIRY/i, 'Dairy'], [/SNACKS/i, 'Snacks'], [/\bDRINKS\b/i, 'Drinks'], [/COOKIES/i, 'Cookies'], [/DELICATESSEN/i, 'Deli'],
];

// lines: [{ words:[{text,x0,x1}], y, h }] top to bottom
function parseLines(lines) {
  let section = '';
  const rows = [], add = r => { r.section = section; rows.push(r); };
  // Specks and stray marks would otherwise separate an item from its second line.
  const info = lines.filter(l => l.words.some(w => /[A-Za-z\d]{2}/.test(w.text))).map(l => {
    const text = l.words.map(w => w.text).join(' ');
    return { ...l, text, upc: findUpc(text) };
  });
  for (const l of info) {
    // Words after the UPC and, when present, after the supplier's item number.
    let pos = 0, cut = -1, itemNumber = '';
    const from = l.upc ? l.upc.end : 0;
    const spans = l.words.map(w => { const s = pos; pos += w.text.length + 1; return { w, s, e: pos - 1 }; });
    l.after = spans.filter(p => p.s >= from);
    l.before = l.upc ? spans.filter(p => p.e <= l.upc.start) : [];
    const own = l.upc ? spans.filter(p => p.e > l.upc.start && p.s < l.upc.end).map(p => p.w) : [];
    l.at = own.length ? { uy: l.y, ux0: Math.min(...own.map(w => w.x0)), ux1: Math.max(...own.map(w => w.x1)) } : { uy: l.y };
    if (l.upc) {
      for (let i = l.after.length - 1; i >= 0; i--) {
        const m = l.after[i].w.text.match(/^\W{0,2}([\dOBSIl]{7})\W{0,2}$/);
        if (m && m[1].replace(/\D/g, '').length >= 5 && i > 0) { cut = i; itemNumber = toDigits(m[1]); break; }
      }
    }
    l.itemNumber = itemNumber;
    l.descWords = (cut >= 0 ? l.after.slice(0, cut) : l.after).map(p => p.w);
    l.tailWords = (cut >= 0 ? l.after.slice(cut + 1) : l.after).map(p => p.w);
    l.money = findMoney(l.tailWords);
    // Carbon-copy forms print the last column with a ruled line instead of a decimal point.
    if (l.upc && cut >= 0 && l.money.length) {
      const lastMoney = l.money[l.money.length - 1];
      const tail = l.tailWords.filter(w => w.x0 >= lastMoney.x1 && /\d{3}/.test(w.text));
      const m = tail.length && tail[0].text.match(/^\D{0,2}(\d{3,6})\D{0,2}$/);
      if (m) l.money.push({ value: Number(m[1]) / 100, x0: tail[0].x0, x1: tail[0].x1, implied: true });
    }
  }

  const intsOf = words => words.map(w => (w.text.match(/^\W{0,2}(\d{1,3})\W{0,2}$/) || [])[1]).filter(x => x !== undefined).map(Number);

  for (let i = 0; i < info.length; i++) {
    const l = info[i], next = info[i + 1];
    if (!l.upc && !l.money.length) { const s = SECTIONS.find(s => s[0].test(l.text)); if (s) section = s[1]; }
    if (l.upc && l.money.length >= 1) {
      // One-line item: qty UPC pack size DESCRIPTION item# ... net ext  (or description on the next line)
      const before = intsOf(l.before.map(p => p.w));
      let desc = l.descWords.map(w => w.text).join(' '), pack = '';
      if (l.itemNumber) {
        const m = desc.match(GLUED_ML) || desc.match(PACK_RE);
        if (m) { pack = tidyName(m[0]); desc = desc.slice(m[0].length); }
      } else desc = desc.replace(/\S*\d[.,]\s?\d\d\S*/g, ' ');
      let name = letters(desc) >= 4 ? tidyName(desc) : '';
      let supplierNo = l.itemNumber;
      if (!l.itemNumber) {
        const m = l.before.map(p => p.w.text).join(' ').match(/(?:^|\s)\W?(\d{5})\b/);
        if (m) supplierNo = m[1];
        const nameLine = next && !next.upc && next.money.length === 0 && letters(next.text) >= 4 ? next : null;
        if (nameLine) {
          // The description starts under the quantity; anything further left is off the paper.
          const q = l.before.map(p => p.w).filter(w => /^\W{0,2}\d{1,3}\W{0,2}$/.test(w.text)).pop();
          const onPaper = q ? nameLine.words.filter(w => w.x0 >= q.x0 - 4) : nameLine.words;
          name = tidyName((onPaper.length ? onPaper : nameLine.words).map(w => w.text).join(' ')); i++;
        }
      }
      add(makeRow({ at: l.at, y: l.y, upc: l.upc.upc, qty: before.length ? before[before.length - 1] : null, money: l.money, name, pack, itemNumber: supplierNo }));
    } else if (l.upc && next && !next.upc && next.money.length >= 2 && !SUMMARY_RE.test(next.text)) {
      // Two-line item: DESCRIPTION UPC/SKU, then  list  CASES units  net tax amount
      const sku = l.text.slice(l.upc.end).match(/\d{6,9}/);
      const amounts = findMoney(next.words);
      const first = next.words.findIndex(w => /\d[.,]\s?\d\d/.test(w.text) || /\d[.,]$/.test(w.text));
      const ints = intsOf(next.words.slice(first + 1));
      const beforeUpc = l.before.map(p => p.w.text).join(' ');
      add(makeRow({ at: l.at, y: next.y, upc: l.upc.upc, qty: ints.length ? ints[0] : null, money: amounts, name: tidyName(beforeUpc), pack: ints[1] && ints[1] % (ints[0] || 1) === 0 ? ints[1] / (ints[0] || 1) + ' ct' : '', itemNumber: sku ? sku[0] : '' }));
      i++;
    } else if (l.upc && l.itemNumber) {
      add(makeRow({ at: l.at, y: l.y, upc: l.upc.upc, qty: intsOf(l.before.map(p => p.w)).pop() ?? null, money: [], name: tidyName(l.descWords.map(w => w.text).join(' ').replace(PACK_RE, '')), pack: '', itemNumber: l.itemNumber }));
    } else if (!l.upc && !SUMMARY_RE.test(l.text) && l.money.length >= 1) {
      // No UPC: ordinary invoices ("Widget  3  4.50  13.50"), or a row whose UPC was unreadable.
      const firstMoney = l.words.findIndex(w => /\d[.,]\d\d\D{0,2}$/.test(w.text));
      const head = l.words.slice(0, firstMoney);
      const ints = intsOf(head);
      const name = tidyName(head.map(w => w.text).join(' ').replace(/\s\d{1,4}\s*$/, '').replace(/^\W*\d{1,3}\s+(?=[A-Za-z])/, ''));
      if (letters(name) < 4) continue;
      const row = makeRow({ at: l.at, y: l.y, upc: '', qty: ints.length ? ints[ints.length - 1] : (l.money.length === 1 ? 1 : null), money: l.money, name, pack: '', itemNumber: '' });
      if (ints.length > 1 && !row.math) {
        const alt = makeRow({ ...row, at: l.at, qty: ints[0], money: l.money });
        if (alt.math) Object.assign(row, alt);
      }
      // Without a UPC, only believe rows that look like a real charge.
      if (row.math || l.money.length === 1 && /\$/.test(l.text) || l.money.length >= 3) add(row);
    }
  }
  // The line-total column sits at a fixed right edge. A row whose last amount stops short lost its total.
  checkEdge(rows, rows, median(lines.map(l => l.h)) || 20);
  return rows;
}

/* ---------- any supplier's table ---------- */

/* Nobody can list every supplier's layout, so this one is worked out from the arithmetic. On any
   invoice some rows have a quantity above one, and there quantity x cost = total can only be true of
   the right three columns. Those rows show where the columns are, and every other row is read there.
   A row of print among the items that will not read is handed back as unread, never left out. */

// "1/307660746706|" and "12|RL" are two boxes of a form with the ruled line between them read as print.
function splitAtRules(words) {
  return words.flatMap(w => {
    const parts = w.text.replace(/^(\W{0,2}\d{1,3})\/(?=\d{9})/, '$1|').split(/([|\[\]{}!¦_]+)/), per = (w.x1 - w.x0) / Math.max(1, w.text.length), out = [];
    let at = 0;
    parts.forEach((s, i) => { if (i % 2 === 0 && s) out.push({ ...w, text: s, x0: w.x0 + at * per, x1: w.x0 + (at + s.length) * per }); at += s.length; });
    return out;
  });
}

// Every number in a row. "3800" and "38 00" are how the engine reads a faint 38.00.
function numbersIn(words) {
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i], raw = w.text.replace(/[|\[\]{}!]/g, ' ').trim();
    const t = raw.replace(/^[^\d.,(\-]*[$S]?(?=[\d(\-.])/, '').replace(/[^\d)]+$/, '');
    const next = words[i + 1], minus = /^[$(]?-|^\(.*\)$/.test(raw.replace(/^\W*(?=[-(])/, ''));
    const d = t.replace(/^[-(]+|\)+$/g, '');
    const gap = next ? next.x0 - w.x1 : 1e9, tall = w.y1 - w.y0 || 20;
    let m;
    if (/^(?:[Il]|L[IE])$/.test(raw)) { out.push({ x0: w.x0, x1: w.x1, whole: 1, faint: true, at: i, to: i }); continue; }
    if (/^\d{1,5}[.,]?$/.test(d) && next && gap < tall * 1.3 && (m = next.text.match(/^[.,]?(\d\d)\D{0,2}$/)) && (/[.,]$/.test(d) || /^[.,]/.test(next.text) || d.length < 4)) {
      const joined = { x0: w.x0, x1: next.x1, cents: Number(d.replace(/\D/g, '')) * 100 + Number(m[1]), sure: /[.,]$/.test(d) || /^[.,]/.test(next.text), minus, at: i, to: i + 1 };
      out.push(joined);
      if (joined.sure) { i++; continue; }
    }
    if ((m = d.match(/^(\d{1,3}(?:,\d{3})+|\d{1,6})[.,](\d\d)$/)) || (m = d.match(/^(\d{0,1})[.,](\d\d)$/))) out.push({ x0: w.x0, x1: w.x1, cents: Number((m[1] || '0').replace(/,/g, '')) * 100 + Number(m[2]), sure: true, minus, at: i, to: i });
    else if (/^[\dBSOIl]{3,6}$/.test(raw) && /\D/.test(raw) && raw.replace(/\D/g, '').length >= 2) out.push({ x0: w.x0, x1: w.x1, cents: Number(toDigits(raw)), sure: false, at: i, to: i });
    else if ((m = raw.match(/^\W?(\d{1,2})\d{12}$/))) {
      // The quantity run into its barcode, sometimes with the ruled line between them read as a 1.
      const per = (w.x1 - w.x0) / raw.length, q = m[1];
      out.push({ x0: w.x0, x1: w.x0 + per * q.length, whole: Number(q), at: i, to: i });
      if (q.length === 2 && q[1] === '1') out.push({ x0: w.x0, x1: w.x0 + per, whole: Number(q[0]), at: i, to: i });
    }
    else if (/^\d{1,7}$/.test(d) && !/[A-Za-z]{2}/.test(raw)) {
      if (d.length <= 3) out.push({ x0: w.x0, x1: w.x1, whole: Number(d), at: i, to: i });
      if (d.length >= 3 && d.length <= 6) out.push({ x0: w.x0, x1: w.x1, cents: Number(d), sure: false, minus, at: i, to: i });
    }
  }
  return out;
}

const digitsOff = (m, n) => { const a = String(m), b = String(n); return a.length !== b.length ? 9 : [...a].filter((c, i) => c !== b[i]).length; };
const middle = n => (n.x0 + n.x1) / 2;

const tableInfo = lines => lines.filter(l => l.words.some(w => /[A-Za-z\d]{2}/.test(w.text))).map(l => ({ ...l, text: l.words.map(w => w.text).join(' '), nums: l.nums || numbersIn(l.words) }));

function findColumns(lines) {
  const h = median(lines.map(l => l.h)) || 20, info = tableInfo(lines);
  // 1. Rows that prove themselves with a quantity above one, or with a price that repeats as the total.
  const found = [];
  for (const l of info) {
    const money = l.nums.filter(n => n.cents !== undefined && n.cents > 0), whole = l.nums.filter(n => n.whole !== undefined && n.whole > 0 && n.whole < 1000);
    for (const e of money.slice(-3 * (l.looks || 1))) for (const p of money) {
      if (p.x1 >= e.x0 || p.at === e.at) continue;
      const sure = (p.sure ? 1 : 0.4) * (e.sure ? 1 : 0.4);
      for (const q of whole) if (q.whole > 1 && q.x1 < p.x0) {
        if (q.whole * p.cents === e.cents) found.push({ y: l.y, q, p, e, w: 2 * sure });
        // Forms that rule a line through the total cost it a digit, on nearly every row.
        else if (!e.sure && p.sure && e.cents > 999 && digitsOff(q.whole * p.cents, e.cents) === 1) found.push({ y: l.y, q, p, e, w: 0.7 });
      }
      // A price that repeats is the total only when nothing is printed beyond it. Forms print the cost twice.
      const last = !money.some(n => n.x0 > e.x1);
      if (last && p.cents === e.cents && p.cents >= 100) for (const q of whole) if (q.whole === 1 && q.x1 < p.x0) found.push({ y: l.y, q, p, e, w: 0.25 * sure });
      if (last && p.cents === e.cents && p.cents >= 100) found.push({ y: l.y, q: null, p, e, w: 0.3 * sure });
      // List price, less a discount: "42.00 ... 5.75 ... 72.50" for two.
      for (const d of money) if (d.cents > 0 && d.x0 > p.x1 && d.x1 < e.x0 && d.cents < p.cents) {
        const net = p.cents - d.cents;
        for (const q of whole) if (q.whole > 1 && q.x1 < p.x0 && q.whole * net === e.cents) found.push({ y: l.y, q, p, e, d, w: 2 * sure });
        if (last && d.cents > 0 && net === e.cents) found.push({ y: l.y, q: null, p, e, d, w: 0.3 * sure });
      }
    }
  }
  if (found.length < 3) return findPrices(info, h);
  // 2. Where the columns are: the set of three that most rows agree on. Edges drift down a leaning page, so compare nearby rows.
  const near = (a, b, r) => Math.abs(a - b) < h * r;
  const lean = f => found.reduce((s, g) => s + (near(g.e.x1, f.e.x1, 2.5) && near(g.p.x1, f.p.x1, 2.5) && (!f.q || !g.q || near(middle(g.q), middle(f.q), 2.2)) ? g.w * (f.q && g.q ? 1.5 : 1) : 0), 0);
  const top = found.map(f => ({ f, s: lean(f) + (f.q ? 0.5 : 0) })).sort((a, b) => b.s - a.s)[0].f;
  const good = found.filter(g => near(g.e.x1, top.e.x1, 5) && near(g.p.x1, top.p.x1, 5) && (!g.q || !top.q || near(middle(g.q), middle(top.q), 3.5)));
  if (good.length < 3) return findPrices(info, h);
  const withQ = good.filter(g => g.q);
  // A column leans on a photographed page, so it is followed from the proven rows outwards, a row at a time.
  const follow = (known, usable, where) => {
    const close = y => known.slice().sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y)), guess = y => median(close(y).slice(0, 3).map(k => k.x));
    const rest = info.filter(l => !known.some(k => k.y === l.y));
    while (rest.length) {
      let best = 0, gap = 1e9;
      rest.forEach((l, i) => { const g = Math.abs(close(l.y)[0].y - l.y); if (g < gap) { gap = g; best = i; } });
      const l = rest.splice(best, 1)[0], x = guess(l.y), hit = l.nums.filter(n => usable(n) && near(where(n), x, 1.3)).sort((a, b) => Math.abs(where(a) - x) - Math.abs(where(b) - x))[0];
      if (hit) known.push({ y: l.y, x: where(hit) });
    }
    return guess;
  };
  const right = n => n.x1, isMoney = n => n.cents !== undefined, isWhole = n => n.whole !== undefined;
  const colE = follow(good.map(g => ({ y: g.y, x: g.e.x1 })), isMoney, right), colP = follow(good.map(g => ({ y: g.y, x: g.p.x1 })), isMoney, right);
  let colQ = withQ.length ? follow(withQ.map(g => ({ y: g.y, x: middle(g.q) })), isWhole, middle) : null;
  const from = Math.min(...good.map(g => g.y)), to = Math.max(...good.map(g => g.y));
  if (!withQ.length) {
    // Everything came in ones. The quantity is the column of small numbers with the most of them.
    const ones = info.filter(l => l.y >= from && l.y <= to).flatMap(l => l.nums.filter(n => n.whole !== undefined && n.x1 < colP(l.y) - h * 2));
    const best = ones.map(n => ({ n, s: ones.filter(o => near(middle(o), middle(n), 1.2)).length })).sort((a, b) => b.s - a.s || a.n.x0 - b.n.x0)[0];
    colQ = !best || best.s < 2 ? () => null : follow(ones.length ? [{ y: info.find(l => l.nums.includes(best.n)).y, x: middle(best.n) }] : [], isWhole, middle);
  }
  const pitch = median(good.map(g => g.y).filter((y, i, a) => a.indexOf(y) === i).sort((a, b) => a - b).map((y, i, a) => (i ? y - a[i - 1] : 0)).filter(Boolean)) || h * 2;
  return { colE, colP, colQ, from, to, pitch, counted: new Set(withQ.filter(g => g.q.whole > 1).map(g => g.y)).size };
}

/* No row multiplies out: the photo cut the totals off, or none are printed. The fullest column of prices
   beside words is taken for the cost and the fullest column of small numbers left of it, with words
   between, for the quantity. Nothing proves such a row, so every one of them is for a person to check. */
function findPrices(info, h) {
  const rows = info.filter(l => letters(l.text) >= 5 && !SUMMARY_RE.test(l.text)), near = (a, b, r) => Math.abs(a - b) < h * r;
  const fullest = (list, where, room) => list.map(n => ({ n, s: new Set(list.filter(o => near(where(o.n), where(n.n), room)).map(o => o.l)).size })).sort((a, b) => b.s - a.s)[0];
  const price = fullest(rows.flatMap(l => l.nums.filter(n => n.sure && n.cents >= 25).map(n => ({ n, l }))), n => n.x1, 1.5);
  if (!price || price.s < 4) return null;
  const xp = price.n.n.x1, priced = rows.filter(l => l.nums.some(n => n.cents !== undefined && near(n.x1, xp, 2.5)));
  const wordsBetween = (l, n) => l.words.some(w => w.x0 > n.x1 && w.x1 < xp && /[A-Za-z]{3}/.test(w.text));
  const qty = fullest(priced.flatMap(l => l.nums.filter(n => n.whole > 0 && n.whole < 200 && wordsBetween(l, n)).map(n => ({ n, l }))), n => middle(n), 1.8);
  const ys = priced.map(l => l.y), xq = qty && qty.s >= 3 ? middle(qty.n.n) : null;
  const follow = (x, usable, where) => { let at = [{ y: price.n.l.y, x }]; for (const l of priced.slice().sort((a, b) => Math.abs(a.y - at[0].y) - Math.abs(b.y - at[0].y))) { const from = at.slice().sort((a, b) => Math.abs(a.y - l.y) - Math.abs(b.y - l.y))[0].x, hit = l.nums.filter(n => usable(n) && near(where(n), from, 1.8)).sort((a, b) => Math.abs(where(a) - from) - Math.abs(where(b) - from))[0]; if (hit) at.push({ y: l.y, x: where(hit) }); } return y => at.slice().sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0].x; };
  return {
    colE: () => 1e9, colP: follow(xp, n => n.cents !== undefined, n => n.x1), colQ: xq === null ? () => null : follow(xq, n => n.whole !== undefined, middle),
    from: Math.min(...ys), to: Math.max(...ys), pitch: median(ys.slice(1).map((y, i) => y - ys[i])) || h * 2, counted: 0, unproven: true,
  };
}

function parseTable(lines, columns = findColumns(lines)) {
  if (!columns) return [];
  const { colE, colP, colQ, from, to, pitch, counted, unproven } = columns, h = median(lines.map(l => l.h)) || 20, info = tableInfo(lines);
  const near = (a, b, r) => Math.abs(a - b) < h * r;
  // 3. Read every row at those columns, a little past the first and last proven ones too.
  const isItem = l => l.nums.some(n => n.cents !== undefined && near(n.x1, colE(l.y), 1.6)) || l.nums.filter(n => n.cents !== undefined && near(n.x1, colP(l.y), 1.6)).length > 0;
  let a = info.findIndex(l => l.y >= from - 1), b = info.length - 1 - info.slice().reverse().findIndex(l => l.y <= to + 1);
  const ends = l => SUMMARY_RE.test(l.text) || /quantity|description|grand|shipping|due\b|tax\b|freight|sales\s?rep|driver|terms/i.test(l.text) || (!/[A-Za-z]{3}/.test(l.text) && !findUpc(l.text));
  while (a > 0 && info[a].y - info[a - 1].y < pitch * 2.2 && !ends(info[a - 1]) && (isItem(info[a - 1]) || (a > 1 && !ends(info[a - 2]) && isItem(info[a - 2])))) a--;
  while (b < info.length - 1 && info[b + 1].y - info[b].y < pitch * 2.2 && !ends(info[b + 1]) && (isItem(info[b + 1]) || (b < info.length - 2 && !ends(info[b + 2]) && (isItem(info[b + 2]) || findUpc(info[b + 1].text))))) b++;
  // Receipts print the code over the item's figures, others under them. The first and last items tell which.
  const bare = l => !!l && !isItem(l) && !!findUpc(l.text), items = info.slice(a, b + 1).filter(l => isItem(l) && !SUMMARY_RE.test(l.text));
  const one = info.indexOf(items[0]), last = info.indexOf(items[items.length - 1]);
  const leads = items.length > 0 && !findUpc(info[one].text) && bare(info[one - 1]) && info[one].y - info[one - 1].y < h * 2.6 && !(bare(info[last + 1]) && info[last + 1].y - info[last].y < h * 2.6);
  if (!leads && b < info.length - 1 && info[b + 1].y - info[b].y < h * 2.6 && !findUpc(info[b].text) && findUpc(info[b + 1].text) && !/[A-Za-z]{4}/.test(info[b + 1].text)) b++;
  const rows = [];
  let section = '';
  for (let i = a; i <= b; i++) {
    const l = info[i], xe = colE(l.y), xp = colP(l.y), xq = colQ(l.y);
    // A barcode printed on its own line under the item. The bars beside it read as stray figures.
    const over = rows[rows.length - 1], lone = findUpc(l.text);
    if (!leads && lone && over && !over.upc && l.y - over.y < h * 2.6 && !l.words.some(w => /[A-Za-z]{4}/.test(w.text))) {
      Object.assign(over, { upc: lone.upc, uy: l.y, ux0: l.words[0].x0, ux1: l.words[l.words.length - 1].x1 });
      continue;
    }
    if (!isItem(l)) {
      const s = SECTIONS.find(s => s[0].test(l.text)); if (s) section = s[1];
      // A barcode, or the rest of a long name, printed under its item.
      const above = rows[rows.length - 1], code = findUpc(l.text);
      if (!leads && above && l.y - above.y < Math.max(pitch * 0.8, h * 2.6)) {
        if (code && !above.upc && !l.nums.some(n => n.cents !== undefined && n.sure)) { above.upc = code.upc; above.uy = l.y; above.ux0 = l.words[0].x0; above.ux1 = l.words[l.words.length - 1].x1; }
      }
      continue;
    }
    if (SUMMARY_RE.test(l.text) && !findUpc(l.text)) continue;
    const pick = (x, r, f) => l.nums.filter(n => f(n) && near(n.x1, x, r)).sort((m, n) => Math.abs(m.x1 - x) - Math.abs(n.x1 - x) || (n.sure ? 1 : 0) - (m.sure ? 1 : 0));
    const es = pick(xe, 2, n => n.cents !== undefined), ps = pick(xp, 2, n => n.cents !== undefined && (!es[0] || n.at !== es[0].at));
    const qs = xq === null ? [] : l.nums.filter(n => n.whole !== undefined && near(middle(n), xq, 2)).sort((m, n) => Math.abs(middle(m) - xq) - Math.abs(middle(n) - xq));
    const count = (list, f, v) => list.filter(n => n[f] === v).length;
    const often = (list, f) => list.slice().sort((m, n) => count(list, f, n[f]) - count(list, f, m[f]))[0] || null;
    let e = often(es, 'cents'), p = often(ps, 'cents'), q = often(qs, 'whole'), math = false, clash = false;
    // Every way the figures in these columns can prove each other, and how many times each figure was read.
    const proofs = new Map();
    const prove = (x, y, z, n) => {
      const key = z.whole + '|' + n, s = count(es, 'cents', x.cents) + count(ps, 'cents', y.cents) + count(qs, 'whole', z.whole);
      if (!proofs.has(key) || proofs.get(key).s < s) proofs.set(key, { x, y, z, n, s });
    };
    for (const x of es) for (const y of ps) for (const z of qs) {
      if (x.at === y.at || !(z.whole > 0) || !(y.cents > 0)) continue;
      if (z.whole * y.cents === x.cents) prove(x, y, z, y.cents);
      // Less a discount printed between the two.
      else for (const d of l.nums) if (d.cents > 0 && d.x0 > y.x1 && d.x1 < x.x0 && d.cents < y.cents && z.whole * (y.cents - d.cents) === x.cents) prove(x, y, z, y.cents - d.cents);
    }
    const ranked = [...proofs.values()].sort((m, n) => n.s - m.s);
    let net = p ? p.cents : null;
    if (ranked.length) { const w = ranked[0]; e = w.x; p = w.y; q = w.z; net = w.n; math = true; clash = ranked.length > 1 && ranked[1].s >= w.s; }
    // The quantity is lost under a pen tick, but cost and total were each read alike twice and fit once.
    let given = null;
    // Not proven: still take a discount off the list price when that comes within a digit of the total.
    if (!math && q && p && e) { const d = l.nums.find(d => d.cents > 0 && d.x0 > p.x1 && d.x1 < e.x0 && d.cents < p.cents && Math.abs(q.whole * (p.cents - d.cents) - e.cents) <= 10); if (d) net = p.cents - d.cents; }
    if (!math && !qs.length && counted >= 2 && p && e && p.cents > 0 && count(ps, 'cents', p.cents) >= 2 && count(es, 'cents', e.cents) >= 2 && e.cents % p.cents === 0 && e.cents / p.cents <= 60) { given = e.cents / p.cents; math = true; }
    // Some forms rule a line straight through the total. One digit lost to it is forgiven only when the
    // cost is printed twice (or is price less allowance plus tax) and no other quantity could fit.
    if (!math && q && p && e && !e.sure && q.whole > 0) {
      const money = l.nums.filter(n => n.cents !== undefined && n.at !== e.at && n.at !== p.at && n.x1 < p.x0).map(n => n.cents);
      const twice = money.filter(c => c > 0).includes(p.cents) || money.some(a => money.some(b => a + b === p.cents || money.some(c => a + b - c === p.cents)));
      const off = n => digitsOff(n, e.cents);
      if (twice && off(q.whole * p.cents) <= 1 && !Array.from({ length: 200 }, (_, i) => i + 1).some(n => n !== q.whole && off(n * p.cents) <= 1)) { math = true; e = { ...e, cents: q.whole * p.cents }; }
    }
    // The words between the numbers are the name; the longest number is its code.
    const taken = new Set([e, p, q].filter(Boolean).flatMap(n => [n.at, n.to]));
    const left = q ? q.x1 : -1e9, edge = p ? p.x0 : xp - h * 3;
    const code = findUpc(l.text), codeSpan = code ? l.words.filter(w => toDigits(w.text).length >= 10 && w.text.replace(/\D/g, '').length >= 9) : [];
    const free = l.words.filter((w, k) => !taken.has(k) && !codeSpan.includes(w) && w.x1 < edge + h && (w.x0 > left || /[A-Za-z]{3}/.test(w.text)));
    const wordy = w => /[A-Za-z]{2}/.test(w.text) && !/^\W*[A-Z]{2}\d{4,}\W*$/.test(w.text), named = free.filter(wordy);
    const inName = w => named.length > 0 && w.x0 > named[0].x0 && w.x1 < named[named.length - 1].x1;
    const other = l.words.filter((w, k) => !taken.has(k) && !codeSpan.includes(w) && !inName(w)).map(w => (w.text.match(/^\W{0,2}((?:[A-Z]{2})?\d{3,9})\W{0,2}$/) || [])[1]).filter(Boolean);
    let run = free.slice();
    while (run.length && !wordy(run[0])) run.shift();
    while (run.length && (!wordy(run[run.length - 1]) && /^\W*[\d$.,]*\W*$/.test(run[run.length - 1].text))) run.pop();
    const qty = given ?? (q ? q.whole : null), unitCost = net !== null ? net / 100 : null, lineTotal = e ? e.cents / 100 : null;
    if (qty === 0 && lineTotal === 0) math = true;
    const row = { y: l.y, uy: l.y, upc: code ? code.upc : '', itemNumber: other.sort((m, n) => n.length - m.length)[0] || '', name: tidyName(run.map(w => w.text).join(' ')), pack: '', section, qty, unitCost, lineTotal, math, clash, unproven, derived: false, credit: !!(e && e.minus), table: true, lastX: e ? e.x1 : 0 };
    if (codeSpan.length) { row.ux0 = Math.min(...codeSpan.map(w => w.x0)); row.ux1 = Math.max(...codeSpan.map(w => w.x1)); }
    if (leads && !row.upc && bare(info[i - 1]) && l.y - info[i - 1].y < h * 2.6) {
      const head = info[i - 1], at = head.words.findIndex(w => toDigits(w.text).replace(/\D/g, '').length >= 10);
      row.upc = findUpc(head.text).upc; row.uy = head.y;
      if (at > 0) { row.name = tidyName(head.words.slice(0, at).map(w => w.text).join(' ')) || head.words.slice(0, at).map(w => w.text).join(' '); row.ux0 = head.words[at].x0; row.ux1 = head.words[at].x1; }
    }
    if (!math && qty === null && p && e && p.cents > 0 && e.cents % p.cents === 0 && e.cents / p.cents < 500) { row.qty = e.cents / p.cents; row.derived = true; }
    if (letters(row.name) < 3 && !row.upc && !row.itemNumber && !math) continue;
    rows.push(row);
  }
  return rows;
}

// Both ways of making rows out of one reading, joined into one list. They share the same print, so
// they must not count as two readings that agree.
function readRows(lines, columns) {
  const plain = parseLines(lines), table = parseTable(lines, columns || undefined), h = median(lines.map(l => l.h)) || 20;
  if (!table.length) return plain;
  // Where the codes are printed under the items, the other parser pairs each code with the NEXT item.
  const below = table.filter(r => r.upc && r.uy > r.y + h * 0.6).length;
  if (below >= 2 && below >= table.length * 0.4) return table;
  const top = Math.min(...table.map(r => r.y)) - h, end = Math.max(...table.map(r => r.y)) + h, left = plain.slice(), out = [];
  for (const r of table) {
    const i = left.findIndex(p => Math.abs((p.uy ?? p.y) - r.y) < h * 0.8 || Math.abs(p.y - r.y) < h * 0.8 || (p.upc && p.upc === r.upc && Math.abs(p.y - r.y) < h * 4));
    const p = i >= 0 ? left.splice(i, 1)[0] : null;
    if (!p) { out.push(r); continue; }
    const lead = r.math || !p.math ? r : p, rest = lead === r ? p : r;
    out.push({ ...rest, ...lead, y: r.y, upc: lead.upc || rest.upc, uy: rest.uy ?? lead.uy, ux0: lead.ux0 ?? rest.ux0, ux1: lead.ux1 ?? rest.ux1,
      name: letters(p.name) >= letters(r.name) * 0.8 && !/\d{5}/.test(p.name) ? p.name : r.name, pack: p.pack || r.pack, itemNumber: p.itemNumber || r.itemNumber, section: p.section || r.section });
  }
  // Totals and signatures read as rows. Outside the table, only a line with its own barcode is an item.
  const used = new Set(out.map(r => r.upc).filter(Boolean));
  const under = y => out.some(r => r.uy > r.y + h && Math.abs(r.uy - y) < h * 0.8);
  out.push(...left.filter(p => (p.upc && !used.has(p.upc) && !under(p.uy ?? p.y)) || (!p.upc && p.math && p.y > top && p.y < end)));
  return out.sort((a, b) => a.y - b.y);
}

/* Every reading of the page, row by row, made into one list of items. sheets[k][i] is row i as the k-th
   reading saw it, or null when that reading skipped it.
   Each reading makes its own list first. Then the figures of all of them are laid over each other: the
   quantity may be clear in one, the cost in another and the total in a third, and the three still have
   to prove each other. */
function assemble(sheets, h) {
  const first = sheets[0];
  const over = first.map((l, i) => ({ ...l, looks: sheets.filter(s => s[i]).length, nums: sheets.flatMap((s, k) => (s[i] ? numbersIn(s[i].words).map(n => ({ ...n, at: n.at + k * 1000, to: n.to + k * 1000 })) : [])).sort((a, b) => a.x0 - b.x0) }));
  const columns = findColumns(over), readings = sheets.map(s => {
    const seen = s.filter(Boolean).map(l => l.y), rows = readRows(s.map((l, i) => l || first[i]), columns);
    return s.every(Boolean) ? rows : rows.filter(r => seen.some(y => Math.abs(y - r.y) < h * 0.7));
  });
  // It adds no new look at the names or the codes, only at the figures.
  readings.push(parseTable(over, columns).map(r => ({ ...r, upc: '', name: '', itemNumber: '', pooled: true })));
  const rows = mergeReadings(readings, h);
  /* "1 x 2.44 = 2.44" is true of any form that prints the cost twice, whatever came. So a one is only
     proven where other rows, with a quantity above one, show that this is the column of totals. */
  const anchors = rows.filter(r => r.math && r.qty > 1 && r.lastX);
  for (const r of rows) if (r.math && r.qty === 1) {
    const by = anchors.slice().sort((a, b) => Math.abs(a.y - r.y) - Math.abs(b.y - r.y)).slice(0, 2);
    if (by.length < 2 || !by.some(a => Math.abs(a.lastX - r.lastX) < h * 3)) r.lone = true;
  }
  if (rows.length < 3) return rows;
  // A line of print between the items that carries a code or prices, and became nothing, is owned up to.
  const top = rows[0].y, end = rows[rows.length - 1].y, missed = [];
  first.forEach((l, i) => {
    if (l.y < top || l.y > end || rows.some(r => Math.abs(r.y - l.y) < h * 0.85 || Math.abs((r.uy ?? r.y) - l.y) < h * 0.85)) return;
    const looks = sheets.map(s => s[i]).filter(Boolean).map(s => ({ text: s.words.map(w => w.text).join(' '), prices: numbersIn(s.words).filter(n => n.sure && n.cents > 0).length }));
    if (looks.some(s => SUMMARY_RE.test(s.text))) return;
    if (looks.filter(s => s.prices >= 2 || findUpc(s.text)).length * 2 >= looks.length) missed.push(blankRow(l.y));
  });
  return rows.concat(missed).sort((a, b) => a.y - b.y);
}

const blankRow = y => ({ y, uy: y, upc: '', itemNumber: '', name: '', pack: '', qty: null, unitCost: null, lineTotal: null, unread: true });

// Compares each row with its nearest neighbours, because the edge drifts down a tilted page.
function checkEdge(rows, reference, h) {
  const ref = reference.filter(r => r.lastX && r.lineTotal !== null);
  if (ref.length < 4) return;
  for (const r of rows) {
    if (!r.math) continue;
    const near = ref.filter(q => q !== r).sort((a, b) => Math.abs(a.y - r.y) - Math.abs(b.y - r.y)).slice(0, 7);
    if (r.lastX < median(near.map(q => q.lastX)) - h * 3.2) r.math = false;
  }
}

function makeRow({ at, y, upc, qty, money, name, pack, itemNumber }) {
  const v = money.map(m => m.value);
  const row = { ...at, y, upc, itemNumber, name, pack, qty, unitCost: null, lineTotal: null, math: false, derived: false, lastX: money.length ? money[money.length - 1].x1 : 0 };
  if (!v.length) return row;
  const ext = v[v.length - 1];
  row.lineTotal = ext;
  if (qty === 0 && ext === 0) { row.unitCost = v.length > 1 ? Math.max(...v) : 0; row.math = true; return row; }
  for (let i = v.length - 2; i >= 0; i--) {
    if (qty && v[i] > 0 && same(round2(qty * v[i]), ext)) { row.unitCost = v[i]; row.math = true; return row; }
  }
  // Receipts print the list price and discount too, which can stand in for a smudged net price.
  for (let i = 0; i + 1 < v.length - 1; i++) {
    const net = round2(v[i] - v[i + 1]);
    if (qty && v[i + 1] > 0 && net > 0 && same(round2(qty * net), ext)) { row.unitCost = net; row.math = true; return row; }
  }
  // The line total itself is missing when the row ends in a zero deposit or repeats the net price.
  if (ext === 0) { row.lineTotal = null; row.unitCost = v.filter(x => x > 0).pop() ?? null; return row; }
  if (qty > 1 && same(ext, v[v.length - 2] ?? -1)) { row.unitCost = ext; row.lineTotal = round2(qty * ext); return row; }
  // Quantity unreadable or misread: the two printed amounts can still give it, but a person must confirm.
  for (let i = v.length - 2; i >= Math.max(0, v.length - 3); i--) {
    const q = v[i] > 0 ? ext / v[i] : 0;
    if (q >= 1 && q <= 500 && Math.abs(q - Math.round(q)) < 0.0005) { row.qty = Math.round(q); row.unitCost = v[i]; row.derived = true; return row; }
  }
  if (v.length === 1) row.unitCost = qty ? round2(ext / qty) : ext;
  else row.unitCost = v.slice(0, -1).filter(x => x > 0).pop() ?? null;
  return row;
}

// Combine several readings of the same page. Each number comes from the reading that proved itself.
function mergeReadings(readings, rowHeight) {
  const merged = [];
  for (const rows of readings) {
    const taken = new Set();
    for (const r of rows) {
      const hit = merged.find(m => !taken.has(m) && Math.abs(m.y - r.y) < rowHeight * 0.8);
      if (hit) { hit.reads.push(r); taken.add(hit); }
      else if (!r.pooled || r.math) { const m = { y: r.y, reads: [r] }; merged.push(m); taken.add(m); }
    }
  }
  merged.sort((a, b) => a.y - b.y);
  return merged.map(({ y, reads }) => {
    const good = reads.filter(r => r.math && !(r.qty === 0 && reads.some(o => o.qty > 0 || o.lineTotal > 0)));
    const votes = {};
    good.forEach(r => { const k = r.qty + '|' + r.unitCost; votes[k] = (votes[k] || 0) + 1; });
    const keys = Object.keys(votes).sort((a, b) => votes[b] - votes[a]);
    const conflict = (keys.length > 1 && votes[keys[0]] === votes[keys[1]]) || reads.some(r => r.pooled && r.math && r.clash);
    // "None came" is only believed when no reading saw anything else.
    const none = r => r.qty === 0 && r.lineTotal === 0, doubted = reads.some(none) && reads.some(r => r.qty > 0 || r.lineTotal > 0);
    const best = good.find(r => r.qty + '|' + r.unitCost === keys[0]) || reads.find(r => r.pooled && r.unitCost && (r.lineTotal || r.unproven)) || reads.find(r => r.derived) || reads.slice().sort((a, b) => (b.lineTotal !== null) - (a.lineTotal !== null))[0];
    const upcs = reads.map(r => r.upc).filter(Boolean);
    const validUpcs = upcs.filter(barcodeValid);
    // No reading got it whole: if the digits they disagree on can make only one good code, offer that, to be checked.
    let mended = '';
    if (!validUpcs.length) {
      const same = upcs.filter(u => u.length === 12), spots = Array.from({ length: 12 }, (_, i) => [...new Set(same.map(u => u[i]))]);
      if (same.length > 1 && spots.reduce((n, s) => n * s.length, 1) <= 64) { const all = spots.reduce((l, s) => l.flatMap(a => s.map(d => a + d)), ['']).filter(upcValid); if (all.length === 1) mended = all[0]; }
    }
    // One digit too many can pass the check by luck, so a long code needs every reading to be as long.
    const long = u => u.length > 12 && upcs.some(o => o.length < u.length && o.length > 10);
    const topUpc = validUpcs.slice().sort((a, b) => validUpcs.filter(u => u === b).length - validUpcs.filter(u => u === a).length)[0];
    const pick = f => { // most common non-empty value; first reading wins ties
      const c = {}; let top = '';
      reads.forEach(r => { if (r[f]) { c[r[f]] = (c[r[f]] || 0) + 1; if (!top || c[r[f]] > c[top]) top = r[f]; } });
      return top;
    };
    return { ...best, y, upc: topUpc || mended || upcs[0] || '', upcAgreed: !mended && !(topUpc && long(topUpc)) && (!topUpc || reads.filter(r => !r.pooled).length < 2 || validUpcs.filter(u => u === topUpc).length >= 2), name: pick('name'), pack: pick('pack'), itemNumber: pick('itemNumber'), section: pick('section'), math: good.length > 0 && !conflict && !(doubted && !good.length), conflict };
  });
}

// Beer and drinks print the case as packs/units/size: "24/12 Can" is 24, "4/6/12 LN" is 4 x 6 = 24.
// Returns the single cans or bottles in a case, or null when it is not printed that way.
function caseUnits(name, pack) {
  // "12PK/CS", "24ct/cs", "12Ct/Box": said outright.
  const said = String(name || '').match(/(?:^|[\s(])(\d{1,3})\s*(?:ct|pk|pc|ea)\s*\/\s*(?:cs|case|bx|box|bottle|jar)\b/i);
  if (said && Number(said[1]) >= 2) return Number(said[1]);
  name = String(name || '').replace(/(^|\s)\d{1,2}\/\$?\d{1,2}\.\d\d(?!\d)/g, ' ');
  const m = String(pack || '').match(/^\*?((?:\d{1,2}\/){1,2})\d/) || String(name || '').match(/(?:^|\s)((?:\d{1,2}\/){1,2})\d[\d.]*\s*(?:oz|ml|l|liter|can|ln|nr|bt|btl)\b/i)
    || String(name || '').match(/(?:^|\s)((?:\d{1,2}\/){1,2})\d[\d.]*(?=\s|$)/);
  if (!m) return null;
  const n = m[1].split('/').filter(Boolean).reduce((a, b) => a * Number(b), 1);
  return n >= 2 && n <= 60 ? n : null;
}

function finishItem(r, pageUsesUpc, proven) {
  const issues = [];
  if (r.unread) issues.push('There is a line here that could not be read. Type it in from the paper');
  else if (r.unproven && r.unitCost !== null && r.lineTotal === null) issues.push('The line total is not on the photo, so nothing proves this quantity and cost');
  else if (r.unitCost === null || r.lineTotal === null) issues.push('Price could not be read');
  else if (r.conflict) issues.push('Two readings disagree on quantity or cost');
  else if (r.derived && !r.math) issues.push('Quantity worked out from the prices');
  else if (!r.math) issues.push('Quantity × cost does not match the line total');
  if (r.lone && r.math && !proven) issues.push('This may be the cost printed twice rather than a line total. Check the quantity');
  if (r.credit) issues.push('This looks like a credit or a return. Take it off by hand if it is');
  if (!r.unread) {
    if (!r.upc) { if (pageUsesUpc) issues.push('UPC could not be read'); }
    else if (!barcodeValid(r.upc)) issues.push('UPC looks misread (check digit is wrong)');
    else if (r.upcAgreed === false) issues.push('UPC was only read once - compare it with the paper');
  }
  if (!r.name && !r.unread) issues.push('Description could not be read');
  // "1 CTN" is one carton, not one unit. How many packs it holds is not printed, so leave it open.
  const carton = /CTN|CIN|CTH|CRN/i.test(r.pack);
  const inCase = carton ? null : (String(r.pack).match(/^\*?(\d{1,3})\s+(?=[\d.*]|CAN|CEN|CT|PK|PC|EA|STK|QT|PT|GAL)/i) || [])[1];
  const printed = carton ? null : caseUnits(r.name, r.pack);
  return { upc: r.upc, itemNumber: r.itemNumber, name: r.name, section: r.section || '', pack: r.pack, unitsPerCase: printed || (inCase ? Number(inCase) : null), qty: r.qty, unitCost: r.unitCost, lineTotal: r.lineTotal, status: issues.length ? 'check' : 'ok', issues, unread: !!r.unread };
}

function parseHeader(all) {
  // "1Z/31/24" is a date.
  all = all.replace(/\b[\dZOIl]{1,2}\/[\dZOIl]{1,2}\/\d{2,4}\b/g, d => d.split('/').map(toDigits).join('/'));
  const vendor = (VENDORS.find(v => v.match.test(all)) || {}).name || '';
  let invoiceNumber = '', invoiceDate = '', dueDate = '', pageNumber = null, pageOf = null, printedTotal = null, printedCases = null;
  const inv = all.match(/\b[Il1L|]?[nr]?vo[il1]\w{0,4}\s*(?:NO|NUM\w*)?[\s#.:;)}*f]{0,6}\s*(\d{4,12})\b(?![.,/]\d)/i)
    || all.match(/\b[Il1L|]n?vo\s?[il1]\w{0,4}[#.:;]+\s*(\d{4,12})\b(?![.,/]\d)/i)
    || all.match(/\b[Il1][no]?v[eo]\w{0,5}[\s#.:;]{0,4}(\d{5,12})\b(?![.,/]\d)/i);
  if (inv) invoiceNumber = inv[1];
  else { const order = all.match(/\b((?:ORD|INV|SO)-?\d{4,10})\b/); if (order) invoiceNumber = order[1]; }
  const thisYear = new Date().getFullYear();
  const iso = (y, m, d) => { const long = String(y).length; if (long === 3) return ''; y = Number(y); if (y < 100) y += 2000; m = Number(m); d = Number(d); return y >= 1970 && y <= thisYear + 1 && m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : ''; };
  const D = '(\\d{1,2})\\/(\\d{1,2})\\/(\\d{2,4})', MON = 'Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec';
  const month = m => 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(m.toLowerCase()) / 3 + 1;
  // "order date | invoice date" boxes sit side by side: the invoice date is the second.
  const pair = all.match(new RegExp(D + '[\\s|\\]\\[()/Il]+' + D));
  const labelled = all.match(new RegExp('(?:INVOICE\\s*)?(?<!DUE\\s{0,3})DATE\\s*[:.;]?\\s*' + D, 'i'));
  const wordy = all.match(new RegExp('\\b(' + MON + ')[a-z]*\\.?\\s+(\\d{1,2}),?\\s+(20\\d\\d)', 'i'));
  const dayFirst = all.match(new RegExp('\\b(\\d{1,2})\\s+(' + MON + ')[a-z]*\\.?\\s+(\\d{4}|\\d{2})\\b', 'i'));
  const due = all.match(new RegExp('(?:\\bBY|\\bDUE(?:\\s*DATE)?)[\\s:.]*' + D, 'i'));
  const dueWordy = all.match(new RegExp('\\bDUE(?:\\s*DATE)?[\\s:.]*(\\d{1,2})\\s+(' + MON + ')[a-z]*\\.?\\s+(\\d{4}|\\d{2})\\b', 'i'));
  if (due) dueDate = iso(due[3], due[1], due[2]);
  else if (dueWordy) dueDate = iso(dueWordy[3], month(dueWordy[2]), dueWordy[1]);
  const page = pair && all.slice(pair.index + pair[0].length).match(/^[\s|\]\[()Il]+(\d{1,2})\b/);
  if (page) pageNumber = Number(page[1]);
  const ofPages = all.match(/\bpage\b\W{0,4}([\dTfIl|]{1,2})\s*(?:of|or|\/)\s*(\d{1,2})\b/i);
  if (ofPages) ofPages[1] = ofPages[1].replace(/[TfIl|]/g, '1');
  if (ofPages && Number(ofPages[1]) >= 1 && Number(ofPages[1]) <= Number(ofPages[2])) { pageNumber = Number(ofPages[1]); pageOf = Number(ofPages[2]); }
  const cases = all.match(/^\W*Cases\s*[:.;]\s*(\d{1,5})\b/im) || all.match(/TOT\s*SALE\s+(\d{1,5})\s+\d{1,6}\s+\d/i) || all.match(/\bCases\s+Delivered\s*[:.;]?\s*(\d{1,5})\b/i) || all.match(/\bTotal\s+Quantity\W{0,4}(\d{1,5})\b/i);
  if (cases) printedCases = Number(cases[1]);
  if (pair) invoiceDate = iso(pair[6], pair[4], pair[5]);
  if (!invoiceDate && labelled) invoiceDate = iso(labelled[3], labelled[1], labelled[2]);
  if (!invoiceDate && wordy) invoiceDate = iso(wordy[3], month(wordy[1]), wordy[2]);
  if (!invoiceDate && dayFirst) invoiceDate = iso(dayFirst[3], month(dayFirst[2]), dayFirst[1]);
  // No label at all: the first date with a time beside it is when it was printed.
  if (!invoiceDate) { const stamp = all.match(new RegExp(D + '\\s+\\d{1,2}:?\\d\\d', 'i')); if (stamp) invoiceDate = iso(stamp[3], stamp[1], stamp[2]); }
  // Nobody is given a year to pay, or a date before the goods came.
  if (dueDate && invoiceDate && (dueDate < invoiceDate || Date.parse(dueDate) - Date.parse(invoiceDate) > 180 * 864e5)) dueDate = '';
  // Every figure the page calls a total. The one that matters is settled against the lines.
  const totals = [...all.matchAll(/(?:total(?!\s*(?:credit|paid|unit|quant|tax|disc|case|item))|amount\s*due|tot\s*sale|balance\s*due|^\W*invoice(?=\s+\$)|\sinvoice(?=\s+\$))[^\n]*?(\d{1,3}(?:,\d{3})+|\d+)\.\s?(\d{2})\b/gim)].map(m => Number(m[1].replace(/,/g, '') + '.' + m[2])).filter(n => n > 0);
  if (totals.length) printedTotal = totals.slice().sort((a, b) => totals.filter(v => v === b).length - totals.filter(v => v === a).length)[0];
  return { vendor, invoiceNumber, invoiceDate, dueDate, pageNumber, pageOf, printedTotal, printedCases, totals };
}

function buildResult(rows, headerTexts) {
  // Several readings of the same heading: keep what most of them say.
  const all = headerTexts.map(parseHeader), header = { ...(all[0] || parseHeader('')) };
  for (const k in header) {
    // The later readings are the closer ones, so they settle a tie.
    const seen = all.map(h => h[k]).filter(v => v !== '' && v !== null).reverse();
    if (seen.length) header[k] = seen.slice().sort((a, b) => seen.filter(v => v === b).length - seen.filter(v => v === a).length)[0];
  }
  // "Beverages 11 ... 308.96" under eleven cases that come to 308.96 is their subtotal, not a twelfth.
  // Its label may be misread and the subtotals before it already gone, so any run of lines above will do.
  const above = [];
  rows = rows.filter(r => {
    if (!r.upc && !r.math && r.unitCost === null && r.lineTotal > 0) for (let i = above.length - 1, sum = 0; i >= 0; i--) { sum += above[i]; if (same(r.lineTotal, round2(sum))) return false; }
    above.push(r.math ? r.qty * r.unitCost : 0);
    return true;
  });
  const pageUsesUpc = rows.filter(r => r.upc).length > rows.length / 2;
  const items = [], notDelivered = [];
  const pictures = new Map();
  // The total printed at the bottom proves every quantity above it.
  const sum = round2(rows.reduce((s, r) => s + (r.qty || 0) * (r.unitCost || 0), 0)), proven = all.some(h => h.totals.some(v => same(v, sum)));
  // With the total met, a line with no code and no price left over is a misread subtotal ("PKG 5 60").
  if (proven) rows = rows.filter(r => r.upc || r.math || r.unitCost !== null || r.unread);
  for (const r of rows) {
    const it = finishItem(r, pageUsesUpc, proven);
    (r.qty === 0 && r.lineTotal === 0 && r.math ? notDelivered : items).push(it);
    if (r.picture) pictures.set(it, r.picture);
  }
  const total = round2(items.reduce((s, i) => s + (i.qty || 0) * (i.unitCost || 0), 0));
  const saw = v => all.filter(h => h.totals.includes(v)).length, totals = [...new Set(all.flatMap(h => h.totals))];
  const said = totals.find(v => same(v, total)) || (header.printedTotal && totals.sort((a, b) => saw(b) - saw(a) || (b === header.printedTotal) - (a === header.printedTotal))[0]);
  if (said) header.printedTotal = said;
  delete header.totals;
  if (!header.invoiceDate) header.dueDate = '';
  // Nothing on the page proves its number, so two readings of it have to agree.
  const numbers = all.map(h => h.invoiceNumber).filter(Boolean);
  header.numberUnsure = all.length > 2 && numbers.length > 0 && (numbers.filter(n => n === header.invoiceNumber).length < 2 || numbers.some(n => !header.invoiceNumber.includes(n)));
  // A page whose printed case count or total agrees with its lines is complete, so a suspected skipped line was only a stray mark.
  const allCases = items.reduce((s, i) => s + (i.qty || 0), 0);
  if ((header.printedCases && header.printedCases === allCases) || (header.printedTotal && same(header.printedTotal, total))) for (let i = items.length - 1; i >= 0; i--) if (items[i].unread) items.splice(i, 1);
  const doubtful = items.filter(i => i.status !== 'ok').length, hardToRead = doubtful >= 3 && doubtful > items.length * 0.4;
  // On a page this unclear even the lines that add up may be wrong, so a person checks them all.
  if (hardToRead) for (const i of items) if (i.status === 'ok') { i.status = 'check'; i.issues.push('Hard-to-read photo - compare this line with the paper'); }
  for (const [it, picture] of pictures) if (it.status !== 'ok') it.image = picture();
  const unreadLines = items.filter(i => i.unread).length;
  const cases = items.reduce((s, i) => s + (i.qty || 0), 0);
  return { ...header, total, cases, unreadLines, hardToRead, items, notDelivered, rawText: headerTexts[headerTexts.length - 1] || '' };
}

/* ---------- image clean-up ---------- */

const ctxOf = c => c.getContext('2d', { willReadFrequently: true });

function rotated(src, deg, scale, make, crop) {
  const c = crop || { x: 0, y: 0, w: src.width, h: src.height };
  const w = Math.round(c.w * scale), h = Math.round(c.h * scale), side = deg % 180 !== 0;
  const out = make(side ? h : w, side ? w : h), ctx = ctxOf(out);
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate(deg * Math.PI / 180);
  ctx.drawImage(src, c.x, c.y, c.w, c.h, -w / 2, -h / 2, w, h);
  return out;
}

// The part of the photo that ended up at this box once the photo was turned and enlarged.
function boxInPhoto(src, deg, scale, b) {
  const x = b.x / scale, y = b.y / scale, w = b.w / scale, h = b.h / scale;
  if (deg === 90) return { x: y, y: src.height - x - w, w: h, h: w };
  if (deg === 180) return { x: src.width - x - w, y: src.height - y - h, w, h };
  if (deg === 270) return { x: src.width - y - h, y: x, w: h, h: w };
  return { x, y, w, h };
}

// Evens out shading (glare, grey bars, shadows) so the print is dark on a flat white page.
// The paper's own brightness is taken from its bright dots only. A plain average is pulled down
// inside a dense block of figures, and the thin strokes of a 5 or a 0 were wiped out as paper.
function flatten(canvas, reach) {
  const { width: W, height: H } = canvas, ctx = ctxOf(canvas), img = ctx.getImageData(0, 0, W, H), p = img.data;
  const r = Math.max(8, Math.round(reach || W / 110)), S = Math.max(1, Math.floor(r / 6)), w = Math.ceil(W / S), h = Math.ceil(H / S), k = Math.round(r / S);
  const g = new Uint8Array(W * H), sum = new Float32Array(w * h), many = new Float32Array(w * h);
  // Averages are taken over squares of S dots: a phone has not the memory to keep one for every dot.
  const spread = cells => {
    const run = new Float64Array((w + 1) * (h + 1)), out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) { let line = 0; for (let x = 0; x < w; x++) { line += cells[y * w + x]; run[(y + 1) * (w + 1) + x + 1] = run[y * (w + 1) + x + 1] + line; } }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - k), x1 = Math.min(w, x + k + 1), y0 = Math.max(0, y - k) * (w + 1), y1 = Math.min(h, y + k + 1) * (w + 1);
      out[y * w + x] = run[y1 + x1] - run[y0 + x1] - run[y1 + x0] + run[y0 + x0];
    }
    return out;
  };
  const cell = (x, y) => ((y / S) | 0) * w + ((x / S) | 0);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) { g[i] = 0.3 * p[i * 4] + 0.59 * p[i * 4 + 1] + 0.11 * p[i * 4 + 2]; const c = cell(x, y); sum[c] += g[i]; many[c]++; }
  const total = spread(sum), dots = spread(many);
  sum.fill(0); many.fill(0);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) { const c = cell(x, y); if (g[i] >= total[c] / dots[c] * 0.98) { sum[c] += g[i]; many[c]++; } }
  const lit = spread(sum), bright = spread(many);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
    const c = cell(x, y), paper = bright[c] > 0 ? lit[c] / bright[c] : g[i];
    p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = Math.max(0, Math.min(255, (g[i] / (paper + 1) - 0.42) / 0.5 * 255)); p[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

// Takes out the ruled lines of a form. The engine reads upright ones as 1, l and |. A rule is a dark
// run far taller than a letter, and it leans with the photo, so each lean is tried in turn. Level ones
// it reads as a row of dashes, slowly.
function unrule(canvas, h) {
  const { width: W, height: H } = canvas, ctx = ctxOf(canvas), img = ctx.getImageData(0, 0, W, H), p = img.data;
  const need = Math.round(h * 2.1), dark = new Uint8Array(W * H), kill = new Uint8Array(W * H);
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) if (p[i * 4] < 185) { dark[i] = 1; if (x) dark[i - 1] = 1; }
  for (let lean = -0.12; lean <= 0.121; lean += 0.015) {
    const shift = Int32Array.from({ length: H }, (_, y) => Math.round(lean * y));
    for (let x0 = -Math.ceil(0.13 * H); x0 < W + 0.13 * H; x0++) {
      let run = 0;
      for (let y = 0; y <= H; y++) {
        const x = y < H ? x0 + shift[y] : -1;
        if (y < H && x >= 0 && x < W && dark[y * W + x]) { run++; continue; }
        if (run >= need) for (let k = y - run; k < y; k++) kill[k * W + x0 + shift[k]] = 1;
        run = 0;
      }
    }
  }
  for (let y = 1; y < H - 1; y++) for (let x = 0, run = 0; x <= W; x++) {
    if (x < W && (dark[y * W + x] || dark[(y - 1) * W + x])) { run++; continue; }
    // A letter standing on the line keeps its foot.
    if (run >= h * 5) for (let k = x - run; k < x; k++) { const up = y - 4 < 0 || p[((y - 4) * W + k) * 4] >= 140, down = y + 4 >= H || p[((y + 4) * W + k) * 4] >= 140; if (up || down) p[(y * W + k) * 4 + 1] = 255; }
    run = 0;
  }
  const T = Math.max(1, Math.round(h * 0.07)), arm = Math.round(h * 0.2);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (kill[y * W + x]) {
    // A stroke that carries on across the rule belongs to a letter.
    const through = x - arm - T >= 0 && x + arm + T < W && p[(y * W + x - arm - T) * 4] < 140 && p[(y * W + x + arm + T) * 4] < 140;
    if (!through) for (let k = -T; k <= T; k++) if (x + k >= 0 && x + k < W) { const i = (y * W + x + k) * 4; p[i + 1] = 255; }
  }
  for (let i = 0; i < W * H; i++) if (p[i * 4 + 1] === 255 && p[i * 4] !== 255) p[i * 4] = p[i * 4 + 2] = 255;
  ctx.putImageData(img, 0, 0);
  return canvas;
}

// Where the rows of print are on a level page, between two edges.
function findRows(canvas, x0, x1, h) {
  const { width: W, height: H } = canvas, p = ctxOf(canvas).getImageData(0, 0, W, H).data, ink = new Float32Array(H);
  for (let y = 0; y < H; y++) { let s = 0; for (let x = x0; x < x1; x++) { const v = 255 - p[(y * W + x) * 4]; if (v > 90) s += v; } ink[y] = s / 255; }
  const r = Math.max(2, Math.round(h * 0.3)), at = y => (y >= 0 && y < H ? smooth[y] : 0);
  const smooth = ink.map((_, y) => { let s = 0; for (let k = -r; k <= r; k++) s += ink[y + k] || 0; return s / (2 * r + 1); });
  const rows = [], near = Math.round(h * 0.6);
  for (let y = 0; y < H; y++) {
    if (smooth[y] < h * 0.2) continue;
    let peak = true;
    for (let k = -near; k <= near && peak; k++) if (at(y + k) > smooth[y] || (at(y + k) === smooth[y] && k < 0)) peak = false;
    if (!peak) continue;
    const low = d => { let m = 1e9, where = y; for (let k = 1; k <= h * 1.1; k++) if (at(y + d * k) < m) { m = at(y + d * k); where = y + d * k; } return [m, where]; };
    const [ma, a] = low(-1), [mb, b] = low(1);
    if (smooth[y] >= Math.min(ma, mb) * 1.15) rows.push({ y, a: Math.max(0, a - 1), b: Math.min(H, b + 1) });
  }
  return rows;
}

/* Rows of print on a tilted or curled page: look at small windows of the page, and for each find the
   slant at which its rows line up best (dark rows darkest, gaps emptiest). No reading needed, so it
   works on a page the engine cannot read yet. Then fit one smooth bend through all the windows. */
function measureSlope(canvas, limit, from, to) {
  const { width: W, height: H } = canvas, k = Math.max(1, Math.floor(Math.max(W, H) / 1500)), w = Math.floor(W / k), h = Math.floor(H / k);
  const px = ctxOf(canvas).getImageData(0, 0, W, H).data, ink = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) s += 255 - px[((y * k + j) * W + x * k + i) * 4]; ink[y * w + x] = s / (k * k * 255); }
  // Only where the print is: a countertop's grain has a slope of its own.
  const left = Math.floor((from || 0) / k), wide = Math.min(w, Math.floor((to || W) / k)) - left;
  const tw = Math.round(wide / 4), th = Math.round(Math.min(h / 5, wide / 4)), pts = [];
  const score = (x0, y0, slant) => {
    const rows = new Float32Array(th + 2); let used = 0;
    for (let x = 0; x < tw; x += 2) { const d = Math.round(slant * (x - tw / 2)); for (let y = 0; y < th; y++) { const yy = y0 + y + d; if (yy >= 0 && yy < h) rows[y] += ink[yy * w + x0 + x]; } }
    let e = 0; for (let y = 1; y < th; y++) { const q = rows[y] - rows[y - 1]; e += q * q; used += rows[y]; }
    return { e, used };
  };
  for (let gy = 0; gy <= 12; gy++) for (let gx = 0; gx <= 9; gx++) {
    const x0 = left + Math.round((wide - tw) * gx / 9), y0 = Math.round((h - th) * gy / 12);
    const { used } = score(x0, y0, 0), share = used / (tw / 2 * th);
    if (share < 0.02 || share > 0.45) continue;
    let best = { e: -1, s: 0 }, all = [];
    for (let s = -limit; s <= limit + 1e-9; s += 0.005) { const { e } = score(x0, y0, s); all.push(e); if (e > best.e) best = { e, s }; }
    for (const step of [0.0025, 0.00125]) for (const s of [best.s - step, best.s + step]) { const { e } = score(x0, y0, s); if (e > best.e) best = { e, s }; }
    const usual = median(all), sharp = best.e / (usual + 1e-9);
    if (sharp < 1.35 || Math.abs(best.s) > limit - 0.004) continue; // countertop, or a picture: no rows in it
    pts.push({ x: (x0 + tw / 2) / w - 0.5, y: (y0 + th / 2) / h - 0.5, s: best.s, w: Math.min(4, sharp - 1) });
  }
  return pts;
}

function fitSlope(canvas, limit, from, to) {
  const { width: W, height: H } = canvas, pts = measureSlope(canvas, limit, from, to);
  if (pts.length < 8) return null;
  const basis = (x, y) => [1, x, y, x * x, x * y, y * y], N = 6;
  let coef = [median(pts.map(p => p.s)), 0, 0, 0, 0, 0];
  for (let pass = 0; pass < 12; pass++) {
    const A = Array.from({ length: N }, () => new Array(N + 1).fill(0));
    for (const p of pts) {
      const b = basis(p.x, p.y), res = p.s - b.reduce((t, v, i) => t + v * coef[i], 0);
      const wt = p.w / (1 + Math.pow(res / (pass < 4 ? 0.03 : 0.008), 2));
      for (let i = 0; i < N; i++) { for (let j = 0; j < N; j++) A[i][j] += wt * b[i] * b[j]; A[i][N] += wt * b[i] * p.s; }
    }
    for (let i = 1; i < N; i++) A[i][i] += 2e-3 * pts.length;
    for (let i = 0; i < N; i++) {
      let piv = i; for (let k = i + 1; k < N; k++) if (Math.abs(A[k][i]) > Math.abs(A[piv][i])) piv = k;
      [A[i], A[piv]] = [A[piv], A[i]];
      for (let k = 0; k < N; k++) if (k !== i) { const f = A[k][i] / A[i][i]; for (let j = i; j <= N; j++) A[k][j] -= f * A[i][j]; }
    }
    coef = A.map((row, i) => row[N] / row[i]);
  }
  const at = (x, y) => basis(x / W - 0.5, y / H - 0.5).reduce((t, v, i) => t + v * coef[i], 0);
  at.worst = Math.max(...pts.map(p => Math.abs(p.s))); return at;
}

// ...then redraw the page with those rows pulled straight.
function straighten(canvas, slope, make) {
  const { width: W, height: H } = canvas, src = ctxOf(canvas).getImageData(0, 0, W, H).data;
  const out = make(W, H), octx = ctxOf(out), img = octx.createImageData(W, H), d = img.data;
  const mid = W >> 1, step = 8;
  for (let y = 0; y < H; y++) {
    for (const dir of [1, -1]) {
      let ys = y, s = slope(mid, y);
      for (let x = dir > 0 ? mid : mid - 1; x >= 0 && x < W; x += dir) {
        if ((x - mid) % step === 0) s = slope(x, ys);
        ys += dir * s;
        const y0 = Math.floor(ys), f = ys - y0, i = (y * W + x) * 4;
        let v = 255;
        if (y0 >= 0 && y0 + 1 < H) v = src[(y0 * W + x) * 4] * (1 - f) + src[((y0 + 1) * W + x) * 4] * f;
        d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
      }
    }
  }
  octx.putImageData(img, 0, 0);
  return out;
}

// Every item has a UPC printed in the same column. Look at the photo itself for rows of print in
// that column, and return the heights of any that have not been turned into an item.
function findSkipped(canvas, rows, lines, h) {
  const known = rows.filter(r => r.upc && r.ux0 !== undefined && r.ux1 - r.ux0 < h * 16);
  const sure = known.filter(r => upcValid(r.upc));
  if (sure.length < 4) return [];
  const { width: W, height: H } = canvas, px = ctxOf(canvas).getImageData(0, 0, W, H).data;
  // Carbon copies are faint, so use the darkness level at which the UPCs already read show up fully.
  const filledAt = level => median(sure.map(r => {
    let n = 0;
    for (let c = 0; c < 12; c++) {
      const a = Math.round(r.ux0 + (r.ux1 - r.ux0) * c / 12), b = Math.round(r.ux0 + (r.ux1 - r.ux0) * (c + 1) / 12);
      let dark = 0;
      for (let y = Math.max(0, Math.round(r.uy - h * 0.45)); y <= Math.min(H - 1, r.uy + h * 0.45); y++) for (let x = Math.max(0, a); x < Math.min(W, b); x++) if (px[(y * W + x) * 4] < level) dark++;
      if (dark >= h * 0.5) n++;
    }
    return n;
  }));
  const level = [120, 150, 180, 205, 225].find(v => filledAt(v) >= 12) || 235;
  const ys = known.map(r => r.uy).sort((a, b) => a - b);
  const pitch = median(ys.slice(1).map((y, i) => y - ys[i])) || h * 2;
  const from = Math.max(0, Math.round(ys[0] - pitch * 2.2 - h)), to = Math.min(H - 1, Math.round(ys[ys.length - 1] + pitch * 2.2 + h));
  const width = median(sure.map(r => r.ux1 - r.ux0)), CELLS = 12;
  const columnAt = y => { const near = sure.slice().sort((a, b) => Math.abs(a.uy - y) - Math.abs(b.uy - y)).slice(0, 5); return median(near.map(r => r.ux1)) - width; };
  // ink per cell per pixel row
  const ink = [];
  let x0 = 0;
  for (let y = from; y <= to; y++) {
    if ((y - from) % 10 === 0) x0 = columnAt(y);
    const cells = new Array(CELLS).fill(0);
    for (let c = 0; c < CELLS; c++) {
      const a = Math.max(0, Math.round(x0 + width * c / CELLS)), b = Math.min(W, Math.round(x0 + width * (c + 1) / CELLS));
      for (let x = a; x < b; x++) if (px[(y * W + x) * 4] < level) cells[c]++;
    }
    ink.push(cells);
  }
  const found = [], half = Math.max(3, Math.round(h * 0.45));
  // A row of print puts ink in nearly every digit position within one text height.
  const strength = ink.map((_, i) => {
    let filled = 0, total = 0;
    for (let c = 0; c < CELLS; c++) { let n = 0; for (let k = Math.max(0, i - half); k <= Math.min(ink.length - 1, i + half); k++) if (ink[k][c] > 0) n += ink[k][c]; total += n; if (n >= h * 0.5) filled++; }
    return { filled, total };
  });
  const usual = median(sure.map(r => (strength[Math.round(r.uy) - from] || { total: 0 }).total));
  for (let i = 0; i < strength.length; i++) {
    const s = strength[i];
    if (s.filled < 10 || s.total < usual * 0.5) continue;
    let peak = true;
    for (let k = Math.max(0, i - half); k <= Math.min(strength.length - 1, i + half); k++) if (strength[k].total > s.total || (strength[k].total === s.total && k < i)) { peak = false; break; }
    if (!peak) continue;
    const y = i + from;
    if (rows.some(r => Math.abs((r.uy ?? r.y) - y) < h * 0.85) || found.some(f => Math.abs(f - y) < h * 0.85)) continue;
    // Words such as column titles and "NO RETURNS" notes are not items.
    const cx = columnAt(y);
    // They read clearly and hold no long number; a smudged UPC does neither.
    const over = lines.filter(l => Math.abs(l.y - y) < h * 0.6).flatMap(l => l.words).filter(w => w.x1 > cx + width * 0.05 && w.x0 < cx + width * 0.95);
    const longNumber = over.some(w => (w.text.match(/\d/g) || []).length >= 7);
    const clear = over.filter(w => w.conf > 60 && w.text.length > 1).reduce((s, w) => s + w.x1 - w.x0, 0) > width * 0.5;
    if (!longNumber && clear && over.some(w => letters(w.text) >= 2)) continue;
    found.push(y);
  }
  return found;
}

// Group words into rows by height on the page.
function toLines(words) {
  const ws = words.filter(w => w.text.trim() && w.y1 - w.y0 > 4);
  if (!ws.length) return [];
  const h = median(ws.filter(w => w.text.length > 2).map(w => w.y1 - w.y0)) || 20;
  const usable = ws.filter(w => w.y1 - w.y0 < h * 2.2).map(w => ({ ...w, cy: (w.y0 + w.y1) / 2 })).sort((a, b) => a.cy - b.cy);
  const lines = [];
  for (const w of usable) {
    let best = null;
    for (let i = lines.length - 1; i >= 0 && i >= lines.length - 4; i--) {
      const d = Math.abs(lines[i].y - w.cy);
      if (d < h * 0.55 && (!best || d < Math.abs(best.y - w.cy))) best = lines[i];
    }
    if (best) { best.words.push(w); best.y = median(best.words.map(q => q.cy)); }
    else lines.push({ y: w.cy, h, words: [w] });
  }
  lines.forEach(l => l.words.sort((a, b) => a.x0 - b.x0));
  return lines.sort((a, b) => a.y - b.y);
}

/* ---------- engine ---------- */

const stopped = signal => !!(signal && signal.aborted);

const loading = {};
function loadScript(src) {
  // Two pages are read at once; the second must wait for the first's copy.
  return loading[src] ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.onload = resolve;
    s.onerror = () => { delete loading[src]; s.remove(); reject(new Error('The invoice reader did not load. Check the connection and try again.')); };
    document.head.appendChild(s);
  });
}

/* What a file is, by how it begins. A phone will hand over a HEIC called
   photo.jpeg, a JPEG called .HEIC, or a picture with no type at all. */
function pictureKind(head) {
  const is = (at, ...bytes) => bytes.every((b, i) => head[at + i] === b);
  const text = (from, to) => String.fromCharCode(...head.slice(from, to));
  if (is(0, 0xff, 0xd8, 0xff)) return 'jpeg';
  if (is(0, 0x89, 0x50, 0x4e, 0x47)) return 'png';
  if (is(0, 0x49, 0x49, 0x2a, 0) || is(0, 0x4d, 0x4d, 0, 0x2a)) return 'tiff';
  if (text(0, 4) === 'GIF8') return 'gif';
  if (text(0, 4) === '%PDF') return 'pdf';
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'webp';
  // BMP has only two letters to know it by, and an invoice in a text file may begin with them.
  if (text(0, 2) === 'BM' && is(6, 0, 0, 0, 0)) return 'bmp';
  if (text(4, 8) === 'ftyp') {
    const brands = text(8, 64);
    if (/avif|avis/.test(brands)) return 'avif';
    if (/hei[cxms]|hev[cxms]|mif1|msf1/.test(brands)) return 'heif';
  }
  return null;
}

const kindOf = async file => pictureKind(new Uint8Array(await file.slice(0, 64).arrayBuffer()));

/** Something to be read off a picture, and not a file of text. */
async function isPicture(file) {
  return (await kindOf(file)) !== null || /^image\/|pdf/.test(file.type) || /\.(pdf|jpe?g|jfif|png|webp|hei[cf]|hif|avif|gif|bmp|tiff?)$/i.test(file.name);
}

/* HEIC and TIFF, for the browsers that cannot open them. The worker is let go
   straight after: a phone photo opened out is up to 200 MB. */
async function decode(kind, file) {
  const buffer = await file.arrayBuffer(), w = new Worker(HOME + 'picture-worker.js');
  try {
    return await new Promise((resolve, reject) => {
      const fail = why => reject(new Error(why === 'load'
        ? 'The invoice reader did not load. Check the connection and try again.'
        : 'This picture could not be opened. It may be damaged. Save it as JPEG or PNG and try again.'));
      w.onmessage = ({ data }) => data.error ? fail(data.error) : resolve(data.pages);
      w.onerror = () => fail('load');
      w.postMessage({ kind, buffer }, [buffer]);
    });
  } finally { w.terminate(); }
}

function create(options = {}) {
  const make = options.createCanvas || ((w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; });
  const encode = options.encodeImage || (c => c);
  let workerPromise = null;

  function worker() {
    if (!workerPromise) {
      workerPromise = (async () => {
        let T = options.Tesseract;
        if (!T) { if (!self.Tesseract) await loadScript(HOME + 'tesseract.min.js'); T = self.Tesseract; }
        // Every piece named, or the library fetches it from somebody else's
        // server — which the content policy refuses, quite rightly.
        return T.createWorker('eng', 1, options.createCanvas ? {} : {
          workerPath: HOME + 'worker.min.js', corePath: engine(), langPath: HOME.slice(0, -1), workerBlobURL: false,
        });
      })();
      workerPromise.catch(() => { workerPromise = null; });
    }
    return workerPromise;
  }

  async function read(canvas, mode) {
    const w = await worker();
    await w.setParameters({ tessedit_pageseg_mode: mode, preserve_interword_spaces: '1' });
    const { data } = await w.recognize(encode(canvas));
    const words = [];
    (data.lines || []).forEach((l, line) => l.words.forEach(q => words.push({ text: q.text, conf: q.confidence, line, x0: q.bbox.x0, x1: q.bbox.x1, y0: q.bbox.y0, y1: q.bbox.y1 })));
    return words;
  }

  // Photos are often sideways: read the middle of the page each way up and keep the one that makes sense.
  async function findRotation(src) {
    const crop = { x: src.width * 0.22, y: src.height * 0.25, w: src.width * 0.56, h: src.height * 0.4 };
    const scale = Math.min(2, 1500 / Math.max(crop.w, crop.h));
    let best = { score: -1, deg: 0 };
    for (const deg of [0, 270, 90, 180]) {
      const words = await read(flatten(rotated(src, deg, scale, make, crop)), '6');
      const score = words.filter(w => w.conf > 70 && w.text.length >= 3).reduce((s, w) => s + w.text.length, 0);
      if (score > best.score) best = { score, deg };
      if (score > 500) break;
    }
    return best.deg;
  }

  async function scanCanvas(src, progress) {
    progress('Finding which way up the page is');
    const deg = await findRotation(src);
    const longSide = Math.max(src.width, src.height);
    const scale = Math.min(2.2, 3000 / longSide);
    let page = flatten(rotated(src, deg, scale, make));
    progress('Reading the page');
    let words = await read(page, '6');

    // Keep the paper and drop the countertop, then enlarge by the size of the PRINT.
    // Enlarging by the size of the photo left the letters on a long or wide page half
    // the height the engine needs, and it read them as noise.
    const sure = words.filter(w => w.conf > 70 && w.text.length >= 4 && /[A-Za-z\d]{3}/.test(w.text));
    let tall = median(sure.map(w => w.y1 - w.y0)) || 24, edge = [0, 0];
    if (sure.length > 12) {
      const q = (list, f) => list.sort((m, n) => m - n)[Math.floor((list.length - 1) * f)];
      const pad = Math.max(page.width * 0.12, tall * 5);
      const x0 = Math.max(0, q(sure.map(w => w.x0), 0.01) - pad), x1 = Math.min(page.width, q(sure.map(w => w.x1), 0.99) + pad);
      const y0 = Math.max(0, q(sure.map(w => w.y0), 0.01) - tall * 8), y1 = Math.min(page.height, q(sure.map(w => w.y1), 0.99) + tall * 14);
      const box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      // Phones refuse a canvas much over 16 million dots.
      const grow = Math.max(0.6, Math.min(PRINT / tall, 3, Math.sqrt(15e6 / (box.w * box.h))));
      const inner = [q(sure.map(w => w.x0), 0.01) - x0, q(sure.map(w => w.x1), 0.99) - x0];
      if (grow > 1.12 || box.w < page.width * 0.85) {
        page = flatten(rotated(src, deg, scale * grow, make, boxInPhoto(src, deg, scale, box)), tall * grow * 1.4);
        tall *= grow;
        edge = [Math.max(0, Math.round(inner[0] * grow - tall * 9)), Math.min(page.width, Math.round(inner[1] * grow + tall * 13))];
      }
    }

    const said = lines => lines.map(l => l.words.map(w => w.text).join(' ')).join('\n');
    const headers = [said(toLines(words))];
    let flat = page;
    progress('Straightening the page');
    for (const limit of [0.14, 0.05, 0.02]) {
      const slope = (edge[1] - edge[0] < flat.width * 0.8 ? fitSlope(flat, limit, edge[0], edge[1]) : fitSlope(flat, limit));
      if (slope && slope.worst > 0.003) flat = straighten(flat, slope, make);
    }
    const rowH = Math.max(12, tall), clean = make(flat.width, flat.height);
    ctxOf(clean).drawImage(flat, 0, 0);
    unrule(clean, rowH);

    // The page is level now, so it is read a row at a time. Given a whole ruled form at once the engine
    // splits it into boxes and hands back prices against the wrong names.
    const bands = findRows(clean, edge[0], edge[1] || flat.width, rowH);
    const readBand = async (r, kx, ky, blur) => {
      const w = (edge[1] || flat.width) - edge[0], strip = make(Math.round(w * kx), Math.round((r.b - r.a) * ky) + 16), sc = ctxOf(strip);
      sc.fillStyle = '#fff'; sc.fillRect(0, 0, strip.width, strip.height);
      sc.imageSmoothingQuality = 'high';
      if (blur) sc.filter = `blur(${blur}px)`;
      sc.drawImage(clean, edge[0], r.a, w, r.b - r.a, 0, 8, strip.width, strip.height - 16);
      const found = (await read(strip, '7')).filter(q => q.text.trim());
      return { y: r.y, h: rowH, words: splitAtRules(found.map(q => ({ ...q, line: 0, x0: q.x0 / kx + edge[0], x1: q.x1 / kx + edge[0], y0: (q.y0 - 8) / ky + r.a, y1: (q.y1 - 8) / ky + r.a })).sort((a, b) => a.x0 - b.x0)) };
    };
    const sheets = [], print = l => l.words.reduce((n, w) => n + (w.text.match(/[A-Za-z\d]/g) || []).length, 0);
    // The second look is wider and softer: different mistakes, so agreement means something. Receipt
    // printers use a narrow letter the engine half-loses, and dotted forms a broken one.
    for (const [kx, ky, blur, what] of [[1, 1, 0, 'Reading'], [1.3, 1, 0.8, 'Double-checking']]) {
      const lines = [];
      for (let i = 0; i < bands.length; i++) {
        if (i % 4 === 0) progress(`${what} line ${i + 1} of ${bands.length}`);
        lines.push(sheets[0] && print(sheets[0][i]) < 4 ? sheets[0][i] : await readBand(bands[i], kx, ky, blur));
      }
      sheets.push(lines); headers.push(said(lines));
    }
    // The page as a whole, once: it sees each word among its neighbours, so its mistakes are others again.
    progress('Checking against the whole page');
    const whole = bands.map(b => ({ y: b.y, h: rowH, words: [] }));
    for (const q of await read(clean, '6')) {
      const y = (q.y0 + q.y1) / 2, near = whole.reduce((a, b) => (Math.abs(b.y - y) < Math.abs(a.y - y) ? b : a), { y: -1e9 });
      if (near.words && Math.abs(near.y - y) < rowH * 0.6 && q.text.trim()) near.words.push({ ...q, line: 0 });
    }
    for (const l of whole) l.words = splitAtRules(l.words.sort((a, b) => a.x0 - b.x0));
    sheets.push(whole); headers.push(said(whole));
    let rows = assemble(sheets, rowH);

    // Rows still in doubt are read twice more, in two other shapes.
    const doubt = r => !r.math || r.conflict || (r.upc && (!barcodeValid(r.upc) || !r.upcAgreed)) || !r.name;
    if (rows.length) for (const [kx, ky, blur] of [[1.3, 1, 0], [1.6, 1.4, 1]]) {
      const unsure = rows.filter(doubt);
      if (!unsure.length) break;
      const close = y => unsure.some(r => Math.abs(r.y - y) < rowH * 0.7 || Math.abs((r.uy ?? r.y) - y) < rowH * 0.7), count = bands.filter(b => close(b.y)).length, lines = [];
      let n = 0;
      for (const b of bands) {
        if (!close(b.y)) { lines.push(null); continue; }
        progress(`Re-reading unclear lines (${++n} of ${count})`);
        lines.push(await readBand(b, kx, ky, blur));
      }
      sheets.push(lines);
      rows = assemble(sheets, rowH);
    }
    // Whatever is still missing is reported as an empty line rather than left out.
    for (const y of findSkipped(clean, rows, sheets[1], rowH)) rows.push(blankRow(y));
    rows.sort((a, b) => a.y - b.y);
    for (const r of rows) r.picture = () => {
      const a = Math.max(0, Math.min(r.y, r.uy ?? r.y) - rowH * 1.1), b = Math.min(flat.height, Math.max(r.y, r.uy ?? r.y) + rowH * 1.3);
      const k = Math.min(1, 1100 / flat.width), c = make(Math.round(flat.width * k), Math.round((b - a) * k)), cc = ctxOf(c);
      cc.imageSmoothingQuality = 'high';
      cc.drawImage(flat, 0, a, flat.width, b - a, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.7);
    };
    return { rows, headers, photo: flat };
  }

  async function loadPdf(file, progress) {
    if (!self.pdfjsLib) await loadScript(HOME + 'pdf.min.js');
    const lib = self.pdfjsLib;
    lib.GlobalWorkerOptions.workerSrc = HOME + 'pdf.worker.min.js';
    // isEvalSupported off: this version can otherwise be made to run code
    // hidden in a font (CVE-2024-4367). The policy blocks it as well.
    const pdf = await lib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;
    const pages = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      progress(`Opening page ${n} of ${pdf.numPages}`);
      const page = await pdf.getPage(n), view = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const words = [];
      for (const it of content.items) {
        const x = it.transform[4], y = view.height - it.transform[5], h = Math.hypot(it.transform[2], it.transform[3]) || 8;
        // split runs into words, sharing the run's width by character count
        const re = /\S+/g, per = it.width / Math.max(1, it.str.length);
        for (let m; (m = re.exec(it.str));) words.push({ text: m[0], conf: 100, line: 0, x0: x + m.index * per, x1: x + (m.index + m[0].length) * per, y0: y - h, y1: y });
      }
      const digital = words.length > 15; // digital PDF: exact text, no OCR needed
      if (digital) { pages.push({ words }); continue; }
      const vp = page.getViewport({ scale: 2.5 }), c = make(Math.round(vp.width), Math.round(vp.height));
      // 'print' keeps drawing when the user looks at another tab; the default waits until they come back.
      await page.render({ canvasContext: ctxOf(c), viewport: vp, intent: 'print' }).promise;
      pages.push({ canvas: c });
    }
    return pages;
  }

  /* One picture, or the several pages of a TIFF. */
  async function loadImages(file, kind) {
    // Safari opens a TIFF itself, and gives only its first page.
    if (kind !== 'tiff') {
      try { return [toCanvas(await createImageBitmap(file, { imageOrientation: 'from-image' }))]; }
      catch { if (kind !== 'heif') throw new Error(kind ? 'This picture could not be opened. It may be damaged. Save it as JPEG or PNG and try again.' : 'This kind of picture cannot be opened. Save it as JPEG or PNG and try again.'); }
    }
    const canvases = [];
    // By way of a bitmap: iPhones refuse a canvas the size of their own photos.
    for (const p of await decode(kind, file)) canvases.push(toCanvas(await createImageBitmap(new ImageData(p.data, p.width, p.height))));
    return canvases;
  }

  function toCanvas(bmp) {
    const scale = Math.min(1, 3000 / Math.max(bmp.width, bmp.height));
    const c = make(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
    ctxOf(c).drawImage(bmp, 0, 0, c.width, c.height);
    if (bmp.close) bmp.close();
    return c;
  }

  const photoOf = c => { const k = Math.min(1, 1500 / c.width), o = make(Math.round(c.width * k), Math.round(c.height * k)); ctxOf(o).drawImage(c, 0, 0, o.width, o.height); return o.toDataURL('image/jpeg', 0.75); };

  async function scan(file, { onProgress, signal } = {}) {
    // Reading takes a minute a page, so Stop is honoured between the steps of it.
    const progress = m => { if (stopped(signal)) throw new Error('Stopped'); if (onProgress) onProgress(m); };
    const kind = await kindOf(file);
    const isPdf = kind === 'pdf' || (!kind && (file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '')));
    if (!isPdf) progress('Opening the picture');
    const pages = isPdf ? await loadPdf(file, progress) : (await loadImages(file, kind)).map(canvas => ({ canvas }));
    const allRows = [], allHeaders = [], results = [], failed = [];
    for (const [at, p] of pages.entries()) {
     const rows = [], headers = [], photos = [];
     try {
      if (p.words) {
        const lines = toLines(p.words);
        headers.push(lines.map(l => l.words.map(w => w.text).join(' ')).join('\n'));
        rows.push(...assemble([lines], lines.length ? lines[0].h : 8));
      } else {
        const r = await scanCanvas(p.canvas, progress);
        rows.push(...r.rows); headers.push(...r.headers); photos.push(photoOf(r.photo));
      }
     } catch (e) {
      // Keep the pages that were read.
      if (pages.length === 1 || stopped(signal)) throw e;
      failed.push({ page: at + 1, message: e.message });
      continue;
     }
     const one = { ...buildResult(rows, headers), photos }, before = results[results.length - 1];
     // A PDF can hold several invoices. A page without a number continues the one before it.
     if (before && !one.invoiceNumber) { one.invoiceNumber = before.invoiceNumber; one.vendor = one.vendor || before.vendor; one.invoiceDate = one.invoiceDate || before.invoiceDate; }
     results.push(one); allRows.push(...rows); allHeaders.push(...headers);
    }
    if (!results.length) throw new Error(failed[0] ? failed[0].message : 'This file has no pages.');
    return { ...buildResult(allRows, allHeaders), photos: results.flatMap(r => r.photos), pages: results, failedPages: failed };
  }

  return {
    scan,
    async scanCanvas(canvas, onProgress) { const r = await scanCanvas(canvas, onProgress || (() => {})); return buildResult(r.rows, r.headers); },
    async close() { if (workerPromise) { const w = await workerPromise; workerPromise = null; await w.terminate(); } },
  };
}

export { create, isPicture, pictureKind, upcValid, caseUnits, assemble, buildResult };
