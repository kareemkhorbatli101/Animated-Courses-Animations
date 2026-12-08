/* fallback.js - misaki's neural fallback (PeterReid/graphemes_to_phonemes_en_us, Apache-2.0) in the page, SPIKE S13f.
 * The ONNX encoder + decoder were exported on the runner and proven equal to misaki's own model.generate() call
 * (grounding/runner_spike7_artifact/fallback_check.json). This is the same greedy loop: decoder starts at 1, stops at
 * EOS 2, and - like transformers' default max_length 20 with forced_eos_token_id - forces EOS at the 20th token. */
const GRAPHEMES = "____AIOWYbdfhijklmnpstuvwz'-.BCDEFGHJKLMNPQRSTUVXZacegoqrxy";
const PHONEMES = "____AIOWYbdfhijklmnpstuvwzæðŋɑɔəɛɜɡɪɹɾʃʊʌʒʔʤʧˈˌθᵊᵻ";
const G2T = {}; [...GRAPHEMES].forEach((g, i) => { G2T[g] = i; });       // later duplicates win, as in misaki's dict comprehension

export async function loadFallback(ort, encoderUrl, decoderUrl) {
  const [enc, dec] = await Promise.all([ort.InferenceSession.create(encoderUrl), ort.InferenceSession.create(decoderUrl)]);
  async function word(text, maxLength = 20) {
    const ids = [1, ...[...text].map((g) => (g in G2T ? G2T[g] : 3)), 2];
    const x = new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]);
    const am = new ort.Tensor('int64', BigInt64Array.from(ids.map(() => 1n)), [1, ids.length]);
    const hidden = (await enc.run({ input_ids: x, attention_mask: am })).hidden;
    const out = [1];
    while (out.length < maxLength) {
      const d = new ort.Tensor('int64', BigInt64Array.from(out, BigInt), [1, out.length]);
      const lg = (await dec.run({ decoder_input_ids: d, encoder_hidden_states: hidden, encoder_attention_mask: am })).logits;
      const V = lg.dims[2], off = (out.length - 1) * V;
      let best = 0, bv = -Infinity;
      for (let i = 0; i < V; i++) { const v = lg.data[off + i]; if (v > bv) { bv = v; best = i; } }
      const next = out.length === maxLength - 1 ? 2 : best;
      out.push(next);
      if (next === 2) break;
    }
    return out.filter((t) => t > 3).map((t) => PHONEMES[t] || '').join('');
  }
  return { word };
}
