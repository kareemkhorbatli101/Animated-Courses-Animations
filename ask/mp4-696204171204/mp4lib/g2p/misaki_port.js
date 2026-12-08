/* misaki_port.js - a browser port of misaki's English G2P (hexgrad/misaki, misaki/en.py, Apache-2.0), US English only.
 * SPIKE S13e. Translated function by function from en.py (saved as grounding/spikes/browser/misaki_en_py.txt).
 *
 * What is NOT ported, and is measured instead of assumed (check_port.html):
 *  - spaCy tokenization and tagging: replaced by a small tokenizer and a TAG FUNCTION supplied by the caller
 *    (oracle tags from the reference run, or simple guesses), so tag errors and port errors can be told apart;
 *  - the FallbackNetwork (a BART model) for words in no dictionary: such words come back empty and are COUNTED;
 *  - links/features markup ([word](/phonemes/)), which the Ask page never produces.
 */
const PRIMARY = 'ˈ', SECONDARY = 'ˌ', STRESSES = 'ˌˈ';
const VOWELS = new Set('AIOQWYaiuæɑɒɔəɛɜɪʊʌᵻ');
const CONSONANTS = new Set('bdfhjklmnpstvwzðŋɡɹɾʃʒʤʧθ');
const DIPHTHONGS = new Set('AIOQWYʤʧ');
const US_TAUS = new Set('AIOWYiuæɑəɛɪɹʊʌ');
const PUNCTS = new Set(';:,.!?—…"“”');
const NON_QUOTE_PUNCTS = new Set(';:,.!?—…');
const SUBTOKEN_JUNKS = new Set("',-._‘’/");
const LEXICON_ORDS = new Set([39, 45, ...Array.from({ length: 26 }, (_, i) => 65 + i), ...Array.from({ length: 26 }, (_, i) => 97 + i)]);
const SYMBOLS = { '%': 'percent', '&': 'and', '+': 'plus', '@': 'at' };
const ORDINALS = new Set(['st', 'nd', 'rd', 'th']);
const CURRENCIES = { '$': ['dollar', 'cent'], '£': ['pound', 'pence'], '€': ['euro', 'cent'] };

const isAlpha = (s) => s.length > 0 && /^\p{L}+$/u.test(s);
const isDigit = (s) => /^[0-9]+$/.test(s);
const capitalize = (s) => (s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : s);
const hasAny = (s, chars) => [...chars].some((c) => s.includes(c));
const hasVowel = (s) => [...s].some((c) => VOWELS.has(c));

export function applyStress(ps, stress) {
  const restress = (p) => {
    const ips = [...p].map((c, i) => [i, c]);
    const moves = {};
    ips.forEach(([i, c]) => {
      if (STRESSES.includes(c)) { const v = ips.slice(i).find(([, x]) => VOWELS.has(x)); if (v) moves[i] = v[0]; }
    });
    for (const i in moves) ips[i] = [moves[i] - 0.5, ips[i][1]];
    return ips.sort((a, b) => a[0] - b[0]).map((x) => x[1]).join('');
  };
  if (ps == null || stress == null) return ps;
  if (stress < -1) return ps.replaceAll(PRIMARY, '').replaceAll(SECONDARY, '');
  if (stress === -1 || ((stress === 0 || stress === -0.5) && ps.includes(PRIMARY))) return ps.replaceAll(SECONDARY, '').replaceAll(PRIMARY, SECONDARY);
  if ((stress === 0 || stress === 0.5 || stress === 1) && !hasAny(ps, STRESSES)) return hasVowel(ps) ? restress(SECONDARY + ps) : ps;
  if (stress >= 1 && !ps.includes(PRIMARY) && ps.includes(SECONDARY)) return ps.replaceAll(SECONDARY, PRIMARY);
  if (stress > 1 && !hasAny(ps, STRESSES)) return hasVowel(ps) ? restress(PRIMARY + ps) : ps;
  return ps;
}
const stressWeight = (ps) => (ps ? [...ps].reduce((n, c) => n + (DIPHTHONGS.has(c) ? 2 : 1), 0) : 0);

// ------------------------------------------------------------------ numbers (num2words, English, the parts misaki uses)
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen',
  'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function cardinal(n) {
  if (n < 0) return 'minus ' + cardinal(-n);
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '');
  if (n < 1000) return ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' and ' + cardinal(n % 100) : '');
  for (const [v, w] of [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']]) {
    if (n >= v) { const r = n % v; return cardinal(Math.floor(n / v)) + ' ' + w + (r ? (r < 100 ? ' and ' : ', ') + cardinal(r) : ''); }
  }
  return String(n);
}
function ordinal(n) {
  const c = cardinal(n), irregular = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
  const m = c.match(/(\w+)$/); const last = m[1];
  const o = irregular[last] || (last.endsWith('y') ? last.slice(0, -1) + 'ieth' : last + 'th');
  return c.slice(0, -last.length) + o;
}
function year(n) {
  if (n >= 2000 && n < 2010) return cardinal(n);
  const hi = Math.floor(n / 100), lo = n % 100;
  if (lo === 0) return cardinal(hi) + ' hundred';
  return cardinal(hi) + ' ' + (lo < 10 ? 'oh-' + cardinal(lo) : cardinal(lo));
}

// ------------------------------------------------------------------ the lexicon (class Lexicon)
export class Lexicon {
  static grow(d) {
    const e = {};
    for (const [k, v] of Object.entries(d)) {
      if (k.length < 2) continue;
      if (k === k.toLowerCase()) { if (k !== capitalize(k)) e[capitalize(k)] = v; }
      else if (k === capitalize(k.toLowerCase())) e[k.toLowerCase()] = v;
    }
    return { ...e, ...d };
  }
  constructor(gold, silver) { this.golds = Lexicon.grow(gold); this.silvers = Lexicon.grow(silver); this.capStresses = [0.5, 2]; }
  has(d, k) { return Object.prototype.hasOwnProperty.call(d, k); }

  getNNP(word) {
    const ps = [...word].filter((c) => isAlpha(c)).map((c) => this.golds[c.toUpperCase()]);
    if (ps.some((p) => p == null)) return [null, null];
    let s = applyStress(ps.join(''), 0);
    const i = s.lastIndexOf(SECONDARY);
    if (i >= 0) s = s.slice(0, i) + PRIMARY + s.slice(i + 1);
    return [s, 3];
  }
  static parentTag(tag) {
    if (tag == null) return tag;
    if (tag.startsWith('VB')) return 'VERB';
    if (tag.startsWith('NN')) return 'NOUN';
    if (tag.startsWith('ADV') || tag.startsWith('RB')) return 'ADV';
    if (tag.startsWith('ADJ') || tag.startsWith('JJ')) return 'ADJ';
    return tag;
  }
  getSpecialCase(word, tag, stress, ctx) {
    if (this.has(SYMBOLS, word)) return this.lookup(SYMBOLS[word], null, null, ctx);
    const stripped = word.replace(/^\.+|\.+$/g, '');
    if (stripped.includes('.') && isAlpha(word.replaceAll('.', '')) && Math.max(...word.split('.').map((x) => x.length)) < 3) return this.getNNP(word);
    if (word === 'a' || word === 'A') return [tag === 'DT' ? 'ɐ' : 'ˈA', 4];
    if (word === 'am' || word === 'Am' || word === 'AM') {
      if (tag && tag.startsWith('NN')) return this.getNNP(word);
      if (ctx.futureVowel == null || word !== 'am' || (stress && stress > 0)) return [this.golds['am'], 4];
      return ['ɐm', 4];
    }
    if (word === 'an' || word === 'An' || word === 'AN') {
      if (word === 'AN' && tag && tag.startsWith('NN')) return this.getNNP(word);
      return ['ɐn', 4];
    }
    if (word === 'I' && tag === 'PRP') return [SECONDARY + 'I', 4];
    if ((word === 'by' || word === 'By' || word === 'BY') && Lexicon.parentTag(tag) === 'ADV') return ['bˈI', 4];
    if (word === 'to' || word === 'To' || (word === 'TO' && (tag === 'TO' || tag === 'IN'))) {
      return [ctx.futureVowel == null ? this.golds['to'] : ctx.futureVowel ? 'tʊ' : 'tə', 4];
    }
    if (word === 'in' || word === 'In' || (word === 'IN' && tag !== 'NNP')) {
      return [(ctx.futureVowel == null || tag !== 'IN' ? PRIMARY : '') + 'ɪn', 4];
    }
    if (word === 'the' || word === 'The' || (word === 'THE' && tag === 'DT')) return [ctx.futureVowel === true ? 'ði' : 'ðə', 4];
    if (tag === 'IN' && /^vs\.?$/i.test(word)) return this.lookup('versus', null, null, ctx);
    if (word === 'used' || word === 'Used' || word === 'USED') {
      if ((tag === 'VBD' || tag === 'JJ') && ctx.futureTo) return [this.golds['used']['VBD'], 4];
      return [this.golds['used']['DEFAULT'], 4];
    }
    return [null, null];
  }
  isKnown(word, tag) {
    if (this.has(this.golds, word) || this.has(SYMBOLS, word) || this.has(this.silvers, word)) return true;
    if (!isAlpha(word) || ![...word].every((c) => LEXICON_ORDS.has(c.charCodeAt(0)))) return false;
    if (word.length === 1) return true;
    if (word === word.toUpperCase() && this.has(this.golds, word.toLowerCase())) return true;
    return word.slice(1) === word.slice(1).toUpperCase();
  }
  lookup(word, tag, stress, ctx) {
    let isNNP = null;
    if (word === word.toUpperCase() && !this.has(this.golds, word)) { word = word.toLowerCase(); isNNP = tag === 'NNP'; }
    let ps = this.golds[word], rating = 4;
    if (ps === undefined) ps = null;
    if (ps == null && !isNNP) { ps = this.has(this.silvers, word) ? this.silvers[word] : null; rating = 3; }
    if (ps && typeof ps === 'object') {
      let t = tag;
      if (ctx && ctx.futureVowel == null && this.has(ps, 'None')) t = 'None';
      else if (!this.has(ps, t)) t = Lexicon.parentTag(t);
      ps = this.has(ps, t) ? ps[t] : ps.DEFAULT;
    }
    if (ps == null || (isNNP && !ps.includes(PRIMARY))) {
      const [p, r] = this.getNNP(word);
      if (p != null) return [p, r];
    }
    return [applyStress(ps, stress), rating];
  }
  _s(stem) {
    if (!stem) return null;
    if ('ptkfθ'.includes(stem.slice(-1))) return stem + 's';
    if ('szʃʒʧʤ'.includes(stem.slice(-1))) return stem + 'ᵻz';
    return stem + 'z';
  }
  stemS(word, tag, stress, ctx) {
    if (word.length < 3 || !word.endsWith('s')) return [null, null];
    let stem;
    if (!word.endsWith('ss') && this.isKnown(word.slice(0, -1), tag)) stem = word.slice(0, -1);
    else if ((word.endsWith("'s") || (word.length > 4 && word.endsWith('es') && !word.endsWith('ies'))) && this.isKnown(word.slice(0, -2), tag)) stem = word.slice(0, -2);
    else if (word.length > 4 && word.endsWith('ies') && this.isKnown(word.slice(0, -3) + 'y', tag)) stem = word.slice(0, -3) + 'y';
    else return [null, null];
    const [ps, rating] = this.lookup(stem, tag, stress, ctx);
    return [this._s(ps), rating];
  }
  _ed(stem) {
    if (!stem) return null;
    const last = stem.slice(-1);
    if ('pkfθʃsʧ'.includes(last)) return stem + 't';
    if (last === 'd') return stem + 'ᵻd';
    if (last !== 't') return stem + 'd';
    if (stem.length < 2) return stem + 'ɪd';
    if (US_TAUS.has(stem.slice(-2, -1))) return stem.slice(0, -1) + 'ɾᵻd';
    return stem + 'ᵻd';
  }
  stemEd(word, tag, stress, ctx) {
    if (word.length < 4 || !word.endsWith('d')) return [null, null];
    let stem;
    if (!word.endsWith('dd') && this.isKnown(word.slice(0, -1), tag)) stem = word.slice(0, -1);
    else if (word.length > 4 && word.endsWith('ed') && !word.endsWith('eed') && this.isKnown(word.slice(0, -2), tag)) stem = word.slice(0, -2);
    else return [null, null];
    const [ps, rating] = this.lookup(stem, tag, stress, ctx);
    return [this._ed(ps), rating];
  }
  _ing(stem) {
    if (!stem) return null;
    if (stem.length > 1 && stem.slice(-1) === 't' && US_TAUS.has(stem.slice(-2, -1))) return stem.slice(0, -1) + 'ɾɪŋ';
    return stem + 'ɪŋ';
  }
  stemIng(word, tag, stress, ctx) {
    if (word.length < 5 || !word.endsWith('ing')) return [null, null];
    let stem;
    if (word.length > 5 && this.isKnown(word.slice(0, -3), tag)) stem = word.slice(0, -3);
    else if (this.isKnown(word.slice(0, -3) + 'e', tag)) stem = word.slice(0, -3) + 'e';
    else if (word.length > 5 && /([bcdgklmnprstvxz])\1ing$|cking$/.test(word) && this.isKnown(word.slice(0, -4), tag)) stem = word.slice(0, -4);
    else return [null, null];
    const [ps, rating] = this.lookup(stem, tag, stress, ctx);
    return [this._ing(ps), rating];
  }
  getWord(word, tag, stress, ctx) {
    const sc = this.getSpecialCase(word, tag, stress, ctx);
    if (sc[0] != null) return sc;
    const wl = word.toLowerCase();
    if (word.length > 1 && isAlpha(word.replaceAll("'", '')) && word !== wl && (tag !== 'NNP' || word.length > 7) &&
        !this.has(this.golds, word) && !this.has(this.silvers, word) && (word === word.toUpperCase() || word.slice(1) === word.slice(1).toLowerCase()) &&
        (this.has(this.golds, wl) || this.has(this.silvers, wl) || [this.stemS, this.stemEd, this.stemIng].some((fn) => fn.call(this, wl, tag, stress, ctx)[0]))) {
      word = wl;
    }
    if (this.isKnown(word, tag)) return this.lookup(word, tag, stress, ctx);
    if (word.endsWith("s'") && this.isKnown(word.slice(0, -2) + "'s", tag)) return this.lookup(word.slice(0, -2) + "'s", tag, stress, ctx);
    if (word.endsWith("'") && this.isKnown(word.slice(0, -1), tag)) return this.lookup(word.slice(0, -1), tag, stress, ctx);
    let r = this.stemS(word, tag, stress, ctx); if (r[0] != null) return r;
    r = this.stemEd(word, tag, stress, ctx); if (r[0] != null) return r;
    r = this.stemIng(word, tag, stress == null ? 0.5 : stress, ctx); if (r[0] != null) return r;
    return [null, null];
  }
  static isNumber(word, isHead) {
    if (![...word].some((c) => isDigit(c))) return false;
    for (const s of ['ing', "'d", 'ed', "'s", ...ORDINALS, 's']) { if (word.endsWith(s)) { word = word.slice(0, -s.length); break; } }
    return [...word].every((c, i) => isDigit(c) || ',.'.includes(c) || (isHead && i === 0 && c === '-'));
  }
  getNumber(word, currency, isHead) {
    const sm = word.match(/[a-z']+$/); const suffix = sm ? sm[0] : null;
    if (suffix) word = word.slice(0, -suffix.length);
    const result = [];
    if (word.startsWith('-')) { result.push(this.lookup('minus', null, null, null)); word = word.slice(1); }
    const extend = (text) => { for (const w of text.split(/[^a-z]+/)) { if (w && w !== 'and') result.push(this.lookup(w, null, w === 'point' ? -2 : null, null)); } };
    const plain = word.replaceAll(',', '');
    if (isDigit(plain) && ORDINALS.has(suffix)) extend(ordinal(+plain));
    else if (plain.length === 4 && !(currency in CURRENCIES) && isDigit(plain)) extend(year(+plain));
    else if (currency in CURRENCIES && !plain.includes('.')) { const n = +plain; extend(cardinal(n)); result.push(n === 1 ? this.lookup(CURRENCIES[currency][0], null, null, null) : this.stemS(CURRENCIES[currency][0] + 's', null, null, null)); }
    else if (plain.includes('.')) { const [a, b] = plain.split('.'); extend((a ? cardinal(+a) : '') + ' point ' + [...b].map((d) => ONES[+d]).join(' ')); }
    else extend(cardinal(+plain));
    if (!result.length || result.some((r) => r[0] == null)) return [null, null];
    let ps = result.map((r) => r[0]).join(' ');
    const rating = Math.min(...result.map((r) => r[1]));
    if (suffix === 's' || suffix === "'s") ps = this._s(ps);
    else if (suffix === 'ed' || suffix === "'d") ps = this._ed(ps);
    else if (suffix === 'ing') ps = this._ing(ps);
    return [ps, rating];
  }
  call(tk, ctx) {
    let word = tk.text.replaceAll('‘', "'").replaceAll('’', "'").normalize('NFKC');
    const stress = word === word.toLowerCase() ? null : this.capStresses[word === word.toUpperCase() ? 1 : 0];
    const [ps, rating] = this.getWord(word, tk.tag, stress, ctx);
    if (ps != null) return [this.appendCurrency(ps, tk.currency), rating];
    if (Lexicon.isNumber(word, tk.isHead !== false)) return this.getNumber(word, tk.currency, tk.isHead !== false);
    return [null, null];
  }
  appendCurrency(ps, currency) {
    if (!currency || !CURRENCIES[currency]) return ps;
    const c = this.stemS(CURRENCIES[currency][0] + 's', null, null, null)[0];
    return c ? `${ps} ${c}` : ps;
  }
}

// ------------------------------------------------------------------ tokenizing (a stand-in for spaCy) and the G2P loop
const LEAD = /^([("“‘'\[{«]+)/, TRAIL = /([)"”’'\]}».,!?;:…]+)$/;
const CONTRACTIONS = /^(.+?)(n't|'s|'re|'ve|'ll|'m|'d|’s|’re|’ve|’ll|’m|’d|n’t)$/i;
export function tokenize(text, lex) {
  const out = [];
  // non-breaking and other Unicode hyphens behave as '-' (the trial's "follow‑up", "check‑ups" use U+2011)
  const parts = text.replace(/[‐‑]/g, '-').replace(/\s+/g, ' ').trim().match(/\S+\s*/g) || [];
  for (const part of parts) {
    const ws = part.endsWith(' ') ? ' ' : '';
    let w = part.trim(), lead = '', trail = '';
    // a free-standing dash or other punctuation-only word is punctuation (S13e: "—" between spaces, 17 times)
    if (!/[\p{L}\p{N}]/u.test(w)) { const t = { text: w === '...' ? '…' : w, punct: true, ws }; out.push(t); continue; }
    const lm = w.match(LEAD); if (lm && lm[1].length < w.length) { lead = lm[1]; w = w.slice(lead.length); }
    const tm = w.match(TRAIL);
    if (tm && tm[1].length < w.length) {
      trail = tm[1];
      const stem = w.slice(0, -trail.length);
      // spaCy keeps an abbreviation's dot on the word: "U.S.", a known "Mr."/"Dr.", or a single letter ("vitamin C.").
      // misaki then reads the word with no pause for that dot.
      if (trail.startsWith('.') && (/^(\p{L}\.)+\p{L}$/u.test(stem) || (lex && lex.has(lex.golds, stem + '.')))) { w = stem + '.'; trail = trail.slice(1); }
      else if (trail.startsWith('.') && /^\p{Lu}$/u.test(stem) && trail === '.') { w = stem; trail = ''; }
      else w = stem;
    }
    const toks = [];
    for (const c of lead) toks.push({ text: c, punct: true });
    // "$100": spaCy gives "$" then "100"; misaki silences the sign and reads the number with its currency ("one hundred dollars")
    const cur = w.match(/^([$£€])(\d[\d,]*(?:\.\d+)?)$/);
    if (cur) {
      toks.push({ text: cur[2], currency: cur[1] });
      for (const c of trail) toks.push({ text: c, punct: true });
      toks.forEach((t, i) => { t.ws = i === toks.length - 1 ? ws : ''; });
      out.push(...toks);
      continue;
    }
    // spaCy splits hyphens and contractions; misaki then looks the whole group up first
    const cm = w.match(CONTRACTIONS);
    const core = cm && !/^\d/.test(w) ? [cm[1], cm[2]] : [w];
    for (const c of core) for (const p of c.split(/(-+)/).filter(Boolean)) toks.push({ text: p });
    if (trail === '...' ) toks.push({ text: '…', punct: true });
    else for (const c of trail) toks.push({ text: c, punct: true });
    toks.forEach((t, i) => { t.ws = i === toks.length - 1 ? ws : ''; });
    out.push(...toks);
  }
  // quotes: an opening " becomes “ and a closing one ” (spaCy tags `` and '')
  let open = true;
  for (const t of out) if (t.punct && t.text === '"') { t.text = open ? '“' : '”'; open = !open; }
  return out;
}

function tokenContext(ctx, ps, token) {
  let vowel = ctx.futureVowel;
  if (ps) {
    for (const c of ps) {
      if (VOWELS.has(c) || CONSONANTS.has(c) || NON_QUOTE_PUNCTS.has(c)) { vowel = NON_QUOTE_PUNCTS.has(c) ? null : VOWELS.has(c); break; }
    }
  }
  return { futureVowel: vowel, futureTo: ['to', 'To'].includes(token.text) || (token.text === 'TO' && ['TO', 'IN'].includes(token.tag)) };
}
function mergeTokens(tks) {
  return { text: tks.slice(0, -1).map((t) => t.text + t.ws).join('') + tks[tks.length - 1].text, ws: tks[tks.length - 1].ws,
           tag: tks.reduce((best, t) => ([...t.text].reduce((n, c) => n + (c === c.toLowerCase() ? 1 : 2), 0) >
                                         [...best.text].reduce((n, c) => n + (c === c.toLowerCase() ? 1 : 2), 0) ? t : best)).tag };
}
function resolveTokens(tokens) {
  const text = tokens.slice(0, -1).map((t) => t.text + t.ws).join('') + tokens[tokens.length - 1].text;
  const classes = new Set([...text].filter((c) => !SUBTOKEN_JUNKS.has(c)).map((c) => (/\p{L}/u.test(c) ? 0 : isDigit(c) ? 1 : 2)));
  const prespace = text.includes(' ') || text.includes('/') || classes.size > 1;
  tokens.forEach((tk, i) => {
    if (tk.ps == null) {
      if (i === tokens.length - 1 && NON_QUOTE_PUNCTS.has(tk.text)) tk.ps = tk.text;
      else if ([...tk.text].every((c) => SUBTOKEN_JUNKS.has(c))) tk.ps = '';
    } else if (i > 0) tk.prespace = prespace;
  });
  if (prespace) return;
  let idx = tokens.map((tk, i) => [tk.ps && tk.ps.includes(PRIMARY) ? 1 : 0, stressWeight(tk.ps), i]).filter(([, , i]) => tokens[i].ps);
  if (idx.length === 2 && tokens[idx[0][2]].text.length === 1) { const i = idx[1][2]; tokens[i].ps = applyStress(tokens[i].ps, -0.5); return; }
  if (idx.length < 2 || idx.reduce((n, x) => n + x[0], 0) <= Math.floor((idx.length + 1) / 2)) return;
  idx = idx.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]).slice(0, Math.floor(idx.length / 2));
  for (const [, , i] of idx) tokens[i].ps = applyStress(tokens[i].ps, -0.5);
}

/* g2p(lex, text, tagFn, fb) -> { phonemes, unknown: [words with no pronunciation] }
 * tagFn(tokens) fills tok.tag for each token (oracle tags, a tagger, or guesses).
 * fb: an optional Map word -> phonemes from misaki's neural fallback (run asynchronously beforehand on the words a
 * first pass reported unknown), used exactly where misaki calls its FallbackNetwork. */
export function g2p(lex, text, tagFn, fb) {
  const toks = tokenize(text, lex);
  if (tagFn) tagFn(toks); else guessTags(toks);
  // retokenize: punctuation stands alone; tokens with no space between them form one word group
  const words = [];
  for (const tk of toks) {
    if (tk.punct) { tk.ps = [...tk.text].filter((c) => PUNCTS.has(c) || c === '“' || c === '”').join(''); words.push(tk); continue; }
    const last = words[words.length - 1];
    if (last && Array.isArray(last) && !last[last.length - 1].ws) last.push(tk);
    else words.push(tk.ws ? tk : [tk]);
  }
  const groups = words.map((w) => (Array.isArray(w) && w.length === 1 ? w[0] : w));
  const unknown = [];
  let ctx = { futureVowel: null, futureTo: false };
  for (let gi = groups.length - 1; gi >= 0; gi--) {
    const w = groups[gi];
    if (!Array.isArray(w)) {
      if (w.ps == null) {
        let [p] = lex.call(w, ctx);
        if (p == null && fb && fb.has(w.text)) p = fb.get(w.text);
        w.ps = p;
        if (p == null) unknown.push(w.text);
      }
      ctx = tokenContext(ctx, w.ps, w);
      continue;
    }
    let left = 0, right = w.length, fallback = false;
    while (left < right) {
      const tk = w.slice(left, right).some((t) => t.ps != null) ? null : mergeTokens(w.slice(left, right));
      const [ps] = tk == null ? [null] : lex.call(tk, ctx);
      if (ps != null) {
        w[left].ps = ps;
        for (const x of w.slice(left + 1, right)) x.ps = '';
        ctx = tokenContext(ctx, ps, tk);
        right = left; left = 0;
      } else if (left + 1 < right) left += 1;
      else {
        right -= 1;
        const t = w[right];
        if (t.ps == null) {
          if ([...t.text].every((c) => SUBTOKEN_JUNKS.has(c))) t.ps = '';
          else { fallback = true; break; }
        }
        left = 0;
      }
    }
    if (fallback) {
      const whole = mergeTokens(w).text;
      const p = fb && fb.has(whole) ? fb.get(whole) : null;
      if (p == null) unknown.push(whole);
      w[0].ps = p; for (const x of w.slice(1)) x.ps = '';
    }
    else resolveTokens(w);
  }
  // merge groups back and join: phonemes + whitespace, like misaki's final ''.join(...)
  let out = '';
  for (const w of groups) {
    if (Array.isArray(w)) {
      let ps = '';
      for (const t of w) { if (t.prespace && ps && !/\s$/.test(ps) && t.ps) ps += ' '; ps += t.ps == null ? '' : t.ps; }
      out += ps + w[w.length - 1].ws;
    } else out += (w.ps == null ? '' : w.ps) + w.ws;
  }
  out = out.replaceAll('ɾ', 'T').replaceAll('ʔ', 't');
  return { phonemes: out.replace(/\s+$/, ''), unknown };
}

/* Tag guesses without spaCy: only the tags misaki's special cases and heteronyms look at. */
const DET = new Set(['the', 'a', 'an', 'this', 'that', 'these', 'those', 'my', 'your', 'his', 'her', 'its', 'our', 'their', 'every', 'each', 'some', 'any', 'no']);
const MODAL = new Set(['to', 'will', 'would', 'can', 'could', 'should', 'must', 'may', 'might', 'do', 'does', 'did', "'ll", 'please', "n't"]);
export function guessTags(toks) {
  let prev = null;
  toks.forEach((t, i) => {
    const l = t.text.toLowerCase();
    if (t.punct) t.tag = '.';
    else if (l === 'a' || l === 'an' || l === 'the') t.tag = 'DT';
    else if (t.text === 'I') t.tag = 'PRP';
    else if (l === 'to') t.tag = 'TO';
    else if (l === 'in' || l === 'by' || l === 'of' || l === 'on' || l === 'at' || l === 'for' || l === 'with') t.tag = 'IN';
    else if (/^\d/.test(t.text)) t.tag = 'CD';
    else if (prev && MODAL.has(prev)) t.tag = 'VB';
    else if (prev && DET.has(prev)) t.tag = 'NN';
    else t.tag = null;
    if (!t.punct) prev = l;
  });
}
