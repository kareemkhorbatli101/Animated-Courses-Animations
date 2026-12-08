/* tagger.js - part-of-speech tags for the misaki port, from compromise (MIT), SPIKE S13g.
 * misaki only reads coarse classes: NOUN/VERB/ADJ/ADV (heteronym keys) and DT, IN, TO, PRP, NNP, VBD, CD (special
 * cases). compromise's tags are mapped to the Penn tags misaki's code checks. */
function penn(tags, text) {
  const has = (t) => tags.includes(t);
  const l = text.toLowerCase();
  if (l === 'to' && (has('Preposition') || has('Infinitive') || has('Conjunction'))) return 'TO';
  if (has('Determiner') || has('Article')) return 'DT';
  if (has('Preposition')) return 'IN';
  if (has('Pronoun')) return 'PRP';
  if (has('Value') || has('Cardinal') || has('NumericValue')) return 'CD';
  if (has('ProperNoun') && /^\p{Lu}/u.test(text)) return 'NNP';
  if (has('Modal')) return 'MD';
  if (has('PastTense')) return 'VBD';
  if (has('Participle') || has('PerfectTense')) return 'VBN';
  if (has('Gerund')) return 'VBG';
  if (has('Verb') || has('Copula') || has('Auxiliary')) return 'VB';
  if (has('Adjective')) return 'JJ';
  if (has('Adverb')) return 'RB';
  if (has('Conjunction')) return 'CC';
  if (has('Noun')) return has('Plural') ? 'NNS' : 'NN';
  return null;
}
/* makeTagger(nlp) -> (text) -> (tokens) => fills tok.tag. compromise's terms are aligned to the port's tokens by text. */
export function makeTagger(nlp) {
  return (text) => (toks) => {
    const terms = nlp(text).json({ terms: { normal: true } }).flatMap((s) => s.terms);
    let ti = 0;
    for (const t of toks) {
      if (t.punct) { t.tag = '.'; continue; }
      const want = t.text.toLowerCase().replace(/[’']/g, "'");
      let found = null;
      for (let k = ti; k < Math.min(terms.length, ti + 4); k++) {
        const tt = (terms[k].text || '').toLowerCase().replace(/[’']/g, "'");
        if (tt === want || tt.startsWith(want) || want.startsWith(tt)) { found = k; break; }
      }
      if (found == null) { t.tag = null; continue; }
      t.tag = penn(terms[found].tags || [], t.text);
      ti = found + 1;
    }
  };
}
