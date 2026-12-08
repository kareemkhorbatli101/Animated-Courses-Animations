/* ask-mp4.js - "Download as MP4" on the Ask page: the READER'S BROWSER makes the MP4 (route B of the package
 * svgseq_mp4_download_20261208_1330, 03 §3). It follows the server recorder's own method, step for step, so a browser
 * MP4 and a server MP4 are built the same way:
 *   1. limits first (03 §5): nothing starts that cannot finish
 *   2. every line spoken into samples; its REAL length measured            (record.py: voices.speak)
 *   3. the timeline from those lengths, by the core's own S.timeline         (record.py:131)
 *   4. music by the core's own S.renderMusicOffline                          (record.py:138)
 *   5. the mix: speech 0.9 at each cue's exact start, music 0.55, scaled under 0.977   (record.py:28, 137-161)
 *   6. each frame drawn as record_host.html draws it (scene SVG -> image -> canvas, captions, badge) PLUS the
 *      "Made by AI" note exactly where the player draws it (player-element.js loadComposed)
 *   7. H.264 + AAC (Opus where AAC is missing) by WebCodecs, packed into an MP4 by Mediabunny (MPL-2.0)
 * Voices ("downloaded voices", all commercial-use licences, package 03 §6):
 *   English  the misaki port (Apache-2.0 data) + compromise tags (MIT) + misaki's fallback in ONNX -> Kokoro-7M-Distill af_msa
 *   Arabic   Nabra-7M-Distill, only for lines that carry tashkeel (an unmarked line is a LIMIT, never a guess)
 * Heavy code loads only when a video is made; M.assets says from where (the page sets the g2p URLs).
 * Classic script: attaches SVQAsk.mp4. Needs window.SVGSEQ (the player bundle). */
(function (root) {
  'use strict';
  var A = root.SVQAsk = root.SVQAsk || {};
  var M = A.mp4 = {};
  M.VERSION = 'ask-mp4-2';   // 2: extra English speakers (Kokoro-82M), casting after the voice list loads, M15 recalibrated
  // the recorder's numbers (record.py:28, 157-161; voices.py SR_OUT, _trim; engine/piper_voice GAP_SENT)
  var SR = 48000, SPEECH_GAIN = 0.9, MUSIC_GAIN = 0.55, PEAK = 0.977, GAP_SENT = 0.34, TRIM_FLOOR = 300 / 32768, TRIM_KEEP = 0.012;
  M.SR = SR; M.SPEECH_GAIN = SPEECH_GAIN; M.MUSIC_GAIN = MUSIC_GAIN; M.PEAK = PEAK;
  M.MAX_IDS = 500;               // Kokoro takes 510 phoneme ids; a longer line is spoken sentence by sentence
  // first-time download, MEASURED (grounding/download_inventory.json): code + dictionaries + fallback + runtime ~16 MB;
  // Kokoro-7M 30.7 MB; Nabra-7M 30.6 MB; Kokoro-82M int8 92.4 MB (+0.5 MB a voice). Kept in this browser afterwards.
  M.MB = { base: 16, kokoro7m: 31, nabra7m: 31, kokoro82m: 93 };
  /* EXTRA SPEAKERS (S16, grounding/extra_voices.json): Kokoro-7M and Nabra-7M IGNORE other voice packs (pitch stays
   * 190 / 305 Hz with a man's pack) - each learned one voice. Kokoro-82M (Apache-2.0) really changes speaker (men
   * 110-141 Hz) and takes the SAME phonemes. On the processor it makes a 5.8 s line in about 11 s (S16c), so it speaks
   * only the speakers af_msa cannot: men, and every woman after the first. Packs in casting order: */
  M.EN_PACKS = { female: ['af_heart', 'bf_emma', 'af_bella', 'bf_isabella', 'af_nicole', 'bf_alice'],
                 male: ['am_michael', 'bm_george', 'am_fenrir', 'bm_lewis', 'am_eric', 'bm_daniel'] };
  /* WHERE EVERYTHING COMES FROM (MP4-D18..D20). All CODE is served by our own site from `lib` (the folder mp4lib/:
   * vendor/ = third-party builds at exact versions, g2p/ = the English pronunciation; LOCK.json has every sha256), so no
   * other origin's JavaScript runs in the Ask page. The voice MODELS come from Hugging Face, each pinned to one commit
   * (a local copy is kept on the owner's machine). The runtime's WebAssembly comes from its immutable npm version on
   * jsDelivr and is checked against its sha256 BEFORE use. */
  M.assets = {
    lib: null,   // set by the page: the address of mp4lib/, ending in '/'
    models: {
      kokoro7m: { repo: 'oddadmix/Kokoro-7M-Distill-ONNX', rev: '65ef33317a30d5b803a9d8f1a0378475b330d1a1' },
      nabra7m: { repo: 'oddadmix/Nabra-7M-Distill-ONNX', rev: 'bbac0f1e6b001bfae89871be366a4b000180deb2' },
      // int8 + fp32. NOT model_q8f16 (86 MB): its half-precision output was NaN (silence) on 2 of 17 trial lines (S16d)
      kokoro82m: { repo: 'onnx-community/Kokoro-82M-v1.0-ONNX', rev: '1939ad2a8e416c0acfeecc08a694d14ef25f2231', model: 'onnx/model_quantized.onnx' },
    },
    wasm: { url: 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort-wasm-simd-threaded.jsep.wasm',
            sha256: 'b45970d0632383a057c27ca5b660b216f8e00c17cf8db9f6207b5e4abc839368' },
    cache: true,
  };
  function lib(rel) { if (!M.assets.lib) throw new Error('ask-mp4: SVQAsk.mp4.assets.lib is not set'); return M.assets.lib + rel; }
  function hf(m, path) { return 'https://huggingface.co/' + m.repo + '/resolve/' + m.rev + '/' + path; }
  var L = {   // the files under mp4lib/
    mediabunny: 'vendor/mediabunny.mjs', compromise: 'vendor/compromise.mjs', nabra: 'vendor/nabra-engine.mjs',
    ort: 'vendor/ort/ort.min.mjs', ortGlue: 'vendor/ort/', ortEngine: 'vendor/m/onnxruntime-web@1.22.0_es2022_onnxruntime-web.mjs',
    port: 'g2p/misaki_port.js', tagger: 'g2p/tagger.js', fallback: 'g2p/fallback.js', gold: 'g2p/us_gold.json', silver: 'g2p/us_silver.json',
    fbEncoder: 'g2p/fallback_encoder.onnx', fbDecoder: 'g2p/fallback_decoder.onnx',
  };
  // the runtime's WebAssembly, fetched once and checked against its sha256 before ANY runtime may use it
  var WASM = null;
  function wasmBinary() {
    if (!WASM) {
      WASM = fetch(M.assets.wasm.url).then(function (r) { if (!r.ok) throw new Error('ask-mp4: speech runtime ' + r.status); return r.arrayBuffer(); })
        .then(function (b) {
          return crypto.subtle.digest('SHA-256', b).then(function (d) {
            var hex = Array.prototype.map.call(new Uint8Array(d), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
            if (hex !== M.assets.wasm.sha256) throw new Error('ask-mp4: the speech runtime file failed its check (sha256 ' + hex.slice(0, 12) + ')');
            return b;
          });
        });
      WASM.catch(function () { WASM = null; });
    }
    return WASM;
  }
  M.wasmBinary = wasmBinary;
  async function setupOrt(ort) {   // each runtime instance gets its own copy of the CHECKED bytes; only the glue comes from wasmPaths
    ort.env.wasm.wasmPaths = lib(L.ortGlue);
    ort.env.wasm.wasmBinary = (await wasmBinary()).slice(0);
    ort.env.wasm.numThreads = 1;
    return ort;
  }

  // ------------------------------------------------------------------ the reader's sentences (03 §5, verbatim)
  var SAY = {
    arabic: 'The downloaded voices cannot speak Arabic yet. Switch to your computer\'s voices to make this video.',
    language: function (l) { return 'The downloaded voices cannot speak this language (' + l + ') yet. Switch to your computer\'s voices to make this video.'; },
    storage: function (mb) { return 'This browser has no room to keep the voices (needs about ' + mb + ' MB). Free some space or use your computer\'s voices.'; },
    download: function (mb) { return 'The first time downloads about ' + mb + ' MB. Continue?'; },
    arabicMan: function (names) { return 'The downloaded voices have only a woman\'s voice for Arabic, so ' + names + ' would speak in it. Continue, or switch to your computer\'s voices.'; },
    video: 'This browser cannot make video files. Chrome, Edge or Safari 26 can.',
    aac: 'Plays in browsers; some TVs may not play its sound.',
    share: 'This browser cannot record your computer\'s voices. Use the downloaded voices (English) instead.',
    silent: 'No sound was recorded. Share again: choose this browser window and switch on its sound.',
    slow: function (min) { return 'This will take about ' + min + ' minute' + (min === 1 ? '' : 's') + ' on this device.'; },
    memory: 'This device has little memory: the video will be made at 720p instead of 1080p.',
    hidden: 'Keep this tab open until the voices are recorded.',
  };
  M.SAY = SAY;

  // Arabic needs its vowel marks (tashkeel) for Nabra; counted, never guessed (gate M14)
  var AR_LETTER = /[ء-غف-ي]/g, AR_MARK = /[ً-ْ]/g;
  M.arabicMarks = function (text) {
    var l = (String(text).match(AR_LETTER) || []).length, m = (String(text).match(AR_MARK) || []).length;
    return { letters: l, marks: m, marked: l === 0 || m / l >= 0.5 };
  };
  function langOf(it) { return ((it.voice && it.voice.lang) || 'en').slice(0, 2).toLowerCase(); }

  // ------------------------------------------------------------------ 1. limits, before anything starts
  var MB = null;
  function loadMB() { return MB ? Promise.resolve(MB) : import(lib(L.mediabunny)).then(function (m) { MB = m; return m; }); }
  M.size = function (seq, scale) { return { w: even(seq.output.width * scale), h: even(seq.output.height * scale) }; };
  function even(x) { return Math.max(2, Math.round(x / 2) * 2); }

  /* -> { ok, source, scale, audioCodec, limits: [{code, blocking, ask, sentence, switchTo}] }  (opts.source: 'library'|'computer') */
  M.limits = async function (xml, opts) {
    opts = opts || {};
    var S = root.SVGSEQ, seq = S.parse(xml), plan = S.speechPlan(seq), source = opts.source || 'library', out = [];
    function lim(code, blocking, sentence, switchTo, ask) { out.push({ code: code, blocking: blocking, ask: !!ask, sentence: sentence, switchTo: switchTo || null }); }
    var nav = root.navigator || {}, scale = 1;
    if (nav.deviceMemory && nav.deviceMemory < 4) { scale = 720 / Math.min(seq.output.width, seq.output.height); if (scale < 1) lim('memory', false, SAY.memory); else scale = 1; }
    // video encoder
    var audioCodec = null;
    if (typeof root.VideoEncoder === 'undefined') lim('video', true, SAY.video);
    else {
      try {
        var mb = await loadMB(), sz = M.size(seq, scale);
        var okV = await mb.canEncodeVideo('avc', { width: sz.w, height: sz.h, frameRate: seq.output.fps || 30, quality: new mb.Quality({ bitrate: videoBitrate(sz) }) });
        if (!okV) lim('video', true, SAY.video);
        if (await mb.canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: SR, quality: new mb.Quality({ bitrate: 160e3 }) })) audioCodec = 'aac';
        else if (await mb.canEncodeAudio('opus', { numberOfChannels: 2, sampleRate: SR, quality: new mb.Quality({ bitrate: 128e3 }) })) { audioCodec = 'opus'; lim('aac', false, SAY.aac); }
        else lim('video', true, SAY.video);
      } catch (e) { lim('video', true, SAY.video); }
    }
    if (source === 'library') {
      var lc = M.libraryCast(xml), needMb = M.downloadMb(xml);
      var arMen = lc.list.filter(function (s) { return s.lang === 'ar' && s.gender === 'male'; }).map(function (s) { return s.name; });
      if (arMen.length) lim('arabic_man', false, SAY.arabicMan(arMen.join(', ')), 'computer', true);
      var langs = {};
      plan.forEach(function (it) {
        if (!it.text || it.speechAudio) return;
        var l = langOf(it);
        if (l === 'ar') { if (!M.arabicMarks(it.text).marked) langs.ar = 'arabic'; }
        else if (l !== 'en') langs[l] = 'language';
      });
      Object.keys(langs).forEach(function (l) { lim(l === 'ar' ? 'arabic' : 'language', true, l === 'ar' ? SAY.arabic : SAY.language(l), 'computer'); });
      if (nav.storage && nav.storage.estimate) {
        try { var est = await nav.storage.estimate(); if (est.quota != null && (est.quota - (est.usage || 0)) < needMb * 1.5e6) lim('storage', true, SAY.storage(needMb), 'computer'); } catch (e) { /* no estimate: no claim */ }
      }
      var c = nav.connection;
      if (c && (c.saveData || /(^|-)(2g|3g)$/.test(c.effectiveType || '')) && !(await M.voicesCached())) lim('download', false, SAY.download(needMb), 'computer', true);
    } else {
      if (!M.canShareSound()) lim('share', true, SAY.share, 'library');
    }
    return { ok: !out.some(function (x) { return x.blocking; }), source: source, scale: scale, audioCodec: audioCodec, limits: out,
             cast: lc ? lc.list : null, downloadMb: needMb || 0 };
  };
  /* who speaks with which downloaded voice. English: the narrator (lines with no speaker) or else the first woman keeps
   * Kokoro-7M af_msa (the voice the owner approved); men and every later woman get their own Kokoro-82M pack, in
   * order; a speaker of unknown gender takes the side with fewer voices so far, so voices stay distinct. Arabic: Nabra's
   * one (female) voice. -> { map: {speakerId|'': {engine, pack}}, list: [{id,name,lang,gender,voice}], needs82 } */
  M.libraryCast = function (xml) {
    var S = root.SVGSEQ, seq = S.parse(xml), sp = M.speakersOf(xml), used = { female: 0, male: 0 }, k7 = false, map = {}, list = [], needs82 = false;
    var narrated = S.speechPlan(seq).some(function (it) { return it.text && !speakerOf(seq, it); });
    if (narrated) { k7 = true; map[''] = { engine: 'k7', pack: 'af_msa' }; }
    sp.forEach(function (s) {
      var lang = String(s.lang || 'en').slice(0, 2).toLowerCase(), g = s.gender === 'male' || s.gender === 'female' ? s.gender : '', v;
      if (lang === 'ar') v = { engine: 'nabra', pack: 'af_msa' };
      else if (lang !== 'en') v = null;
      else if (g !== 'male' && !k7) { k7 = true; v = { engine: 'k7', pack: 'af_msa' }; }
      else {
        var side = g || (used.male <= used.female ? 'male' : 'female');
        v = { engine: 'k82', pack: M.EN_PACKS[side][used[side]++ % M.EN_PACKS[side].length] }; needs82 = true;
      }
      map[s.id] = v; list.push({ id: s.id, name: s.name, lang: lang, gender: g, voice: v });
    });
    return { map: map, list: list, needs82: needs82 };
  };
  /* MB this answer downloads the first time with the downloaded voices (only the models its speakers need) */
  M.downloadMb = function (xml) {
    var S = root.SVGSEQ, seq = S.parse(xml), lc = M.libraryCast(xml), use = {};
    S.speechPlan(seq).forEach(function (it) { if (it.text) use[voiceFor(lc, seq, it).engine] = true; });
    return M.MB.base + (use.k7 ? M.MB.kokoro7m : 0) + (use.nabra ? M.MB.nabra7m : 0) + (use.k82 ? M.MB.kokoro82m : 0);
  };
  /* where this was tested: desktop Chrome and Edge (MP4-D23). Phones, Safari and Firefox wait for spike S5. */
  M.supported = function () {
    var ua = (root.navigator && root.navigator.userAgent) || '';
    return /Chrome\/|Edg\//.test(ua) && !/Android|Mobile|iPhone|iPad|OPR\/|SamsungBrowser/.test(ua) && typeof root.VideoEncoder !== 'undefined';
  };
  /* seconds to make the video, from the measurements: first voice load ~30 s (+~60 s for Kokoro-82M), Kokoro-7M and
   * Nabra ~1.2 s a line, Kokoro-82M ~2 s per second of speech (S16c), pictures ~40 ms a frame; computer voices speak in
   * real time. Line length is the page's own estimate (72 ms a character). */
  M.estimate = function (xml, source) {
    var S = root.SVGSEQ, seq = S.parse(xml), plan = S.speechPlan(seq).filter(function (it) { return it.text; });
    var speechS = plan.reduce(function (s, it) { return s + Math.max(0.7, it.text.length * 0.072); }, 0), secs;
    var frames = S.timeline(seq, Object.fromEntries(plan.map(function (it) { return [it.key, Math.max(700, it.text.length * 72)]; }))).totalMs / 1000 * (seq.output.fps || 30);
    if (source === 'computer') secs = speechS + plan.length * 0.6;
    else {
      var lc = M.libraryCast(xml); secs = 30 + (lc.needs82 ? 60 : 0);
      plan.forEach(function (it) { var v = voiceFor(lc, seq, it); secs += v.engine === 'k82' ? 2 * Math.max(0.7, it.text.length * 0.072) : 1.2; });
    }
    return Math.round(secs + frames * 0.04);
  };
  function speakerOf(seq, it) {
    var f = seq.frames[it.frame], c = f && f.cues.filter(function (x) { return x.key === it.key; })[0];
    return c ? (c.speaker || '') : '';
  }
  function voiceFor(lc, seq, it) {
    if (langOf(it) === 'ar') return { engine: 'nabra', pack: 'af_msa' };
    return lc.map[speakerOf(seq, it)] || lc.map[''] || { engine: 'k7', pack: 'af_msa' };
  }
  // where a page can capture a window's sound: desktop Chromium (Chrome, Edge) only (S8; 03 §5)
  M.canShareSound = function () {
    var nav = root.navigator || {}, ua = nav.userAgent || '';
    if (!nav.mediaDevices || !nav.mediaDevices.getDisplayMedia) return false;
    if (/Android|iPhone|iPad|Mobile/i.test(ua) || /Firefox\//.test(ua)) return false;
    if (/Macintosh/.test(ua)) return false;   // macOS gives tab audio only; the voices are not in a tab (S7)
    return /Chrome\/|Edg\//.test(ua);
  };
  M.voicesCached = async function () {
    try { var c = await caches.open('nabra-tts'); return (await c.keys()).length >= 2; } catch (e) { return false; }
  };
  function videoBitrate(sz) { return Math.round(Math.min(8e6, Math.max(2e6, sz.w * sz.h * 2))); }

  // ------------------------------------------------------------------ 2. the downloaded voices
  var VOICES = null;
  /* need: { en: bool (Kokoro-7M af_msa), k82: [pack names] (Kokoro-82M), ar: bool (Nabra) }. English G2P loads with either. */
  // the speech runtime (nabra-tts), with ITS onnxruntime instance given the checked WebAssembly first
  var ENGINE = null;
  function engineClass() {
    if (!ENGINE) {
      ENGINE = import(lib(L.ortEngine)).then(setupOrt).then(function () { return import(lib(L.nabra)); }).then(function (m) { return m.Engine; });
      ENGINE.catch(function () { ENGINE = null; });
    }
    return ENGINE;
  }
  function makeEngine(model, voicePath, report) {
    var mm = M.assets.models[model];
    return engineClass().then(function (Engine) {
      return Engine.create({ repo: mm.repo, revision: mm.rev, dtype: 'fp32', device: 'wasm', cache: !!M.assets.cache, normalize: false, numThreads: 1,
                             wasmPaths: lib(L.ortGlue), modelUrl: hf(mm, mm.model || 'onnx/model.onnx'), voiceUrl: hf(mm, voicePath) }, report);
    });
  }
  M.loadVoices = function (need, onProgress) {
    VOICES = VOICES || {};
    var jobs = [], k82 = need.k82 || [], k = M.assets.models.kokoro82m;
    function report(voice) { return function (p) { if (onProgress) onProgress({ voice: voice, file: p.file, loaded: p.loaded, total: p.total }); }; }
    if ((need.en || k82.length) && !VOICES.g2p) {
      VOICES.g2p = (async function () {
        var mods = await Promise.all([import(lib(L.ort)).then(setupOrt), import(lib(L.compromise)), import(lib(L.port)), import(lib(L.tagger)), import(lib(L.fallback)),
          fetch(lib(L.gold)).then(json), fetch(lib(L.silver)).then(json), fetch(hf(M.assets.models.kokoro7m, 'config.json')).then(json)]);
        var ort = mods[0], nlp = mods[1].default, port = mods[2], tagger = mods[3].makeTagger(nlp);
        var fb = await mods[4].loadFallback(ort, lib(L.fbEncoder), lib(L.fbDecoder));
        // Kokoro-7M's vocabulary; Kokoro-82M's is the same for every phoneme (S16: only its pad '$' differs)
        return { lex: new port.Lexicon(mods[5], mods[6]), g2p: port.g2p, tagger: tagger, fb: fb, fbMap: new Map(), vocab: mods[7].vocab };
      })();
      jobs.push(VOICES.g2p);
    }
    if (need.en && !VOICES.en) {
      VOICES.en = makeEngine('kokoro7m', 'voices/af_msa.bin', report('en')).then(function (eng) { return { eng: eng }; });
      jobs.push(VOICES.en);
    }
    if (k82.length) {
      if (!VOICES.k82) VOICES.k82 = makeEngine('kokoro82m', 'voices/' + k82[0] + '.bin', report('en2')).then(function (eng) { return { eng: eng, packs: {} }; });
      // the runtime holds ONE voice pack (its `voice` field); the others are fetched here and swapped in per line
      jobs.push(VOICES.k82.then(function (v) {
        return Promise.all(k82.map(function (p) {
          if (v.packs[p]) return null;
          return fetch(hf(k, 'voices/' + p + '.bin')).then(function (r) { if (!r.ok) throw new Error('voice ' + p + ' ' + r.status); return r.arrayBuffer(); })
            .then(function (b) { v.packs[p] = new Float32Array(b); });
        }));
      }));
    }
    if (need.ar && !VOICES.ar) {
      VOICES.ar = makeEngine('nabra7m', 'voices/af_msa.bin', report('ar')).then(function (eng) { return { eng: eng }; });
      jobs.push(VOICES.ar);
    }
    return Promise.all(jobs).catch(function (e) { VOICES = null; throw e; });
  };
  function json(r) { if (!r.ok) throw new Error('fetch ' + r.url + ' ' + r.status); return r.json(); }

  // English text -> phonemes (port + tags + fallback for words in no dictionary)
  async function phonemesEn(v, text) {
    var res = v.g2p(v.lex, text, v.tagger(text));
    if (res.unknown.length) {
      for (var i = 0; i < res.unknown.length; i++) { var u = res.unknown[i]; if (!v.fbMap.has(u)) v.fbMap.set(u, await v.fb.word(u)); }
      res = v.g2p(v.lex, text, v.tagger(text), v.fbMap);
    }
    return res.phonemes;
  }
  function idsOf(v, ps) { var ids = []; for (var c of ps) { var x = v.vocab[c]; if (x !== undefined) ids.push(x); } return ids; }
  // a long line: sentence by sentence (then at commas, then by words) until each piece fits Kokoro's 510 ids
  async function piecesEn(v, text) {
    var ps = await phonemesEn(v, text), ids = idsOf(v, ps);
    if (ids.length <= M.MAX_IDS) return [ids];
    var parts = text.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) || [text];
    if (parts.length < 2) parts = text.match(/[^,;:]+[,;:]\s*|[^,;:]+$/g) || [text];
    if (parts.length < 2) { var w = text.split(/\s+/), h = Math.ceil(w.length / 2); parts = [w.slice(0, h).join(' '), w.slice(h).join(' ')]; }
    var out = [];
    for (var i = 0; i < parts.length; i++) if (parts[i].trim()) out = out.concat(await piecesEn(v, parts[i].trim()));
    return out;
  }
  function trim24(a, sr) {   // voices.py _trim: drop silence under 300/32768 at both ends, keep 12 ms
    var lo = 0, hi = a.length - 1;
    while (lo < hi && Math.abs(a[lo]) < TRIM_FLOOR) lo++;
    while (hi > lo && Math.abs(a[hi]) < TRIM_FLOOR) hi--;
    var keep = Math.round(TRIM_KEEP * sr);
    return a.subarray(Math.max(0, lo - keep), Math.min(a.length - 1, hi + keep) + 1);
  }
  function join(parts, sr, gapSec) {
    var gap = Math.round(gapSec * sr), n = 0, i;
    for (i = 0; i < parts.length; i++) n += parts[i].length + (i ? gap : 0);
    var out = new Float32Array(n), o = 0;
    for (i = 0; i < parts.length; i++) { if (i) o += gap; out.set(parts[i], o); o += parts[i].length; }
    return out;
  }
  async function to48(a24) {   // the browser's own resampler, 24 kHz -> 48 kHz: exactly twice the samples
    var n = a24.length * 2, ctx = new OfflineAudioContext(1, Math.max(1, n), SR), b = ctx.createBuffer(1, Math.max(1, a24.length), 24000);
    b.copyToChannel(a24, 0);
    var s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); s.start(0);
    return (await ctx.startRendering()).getChannelData(0).slice(0, n);
  }
  /* one line -> Float32Array at 48 kHz (mono), its length IS the line's length */
  /* voice: {engine: 'k7'|'k82'|'nabra', pack} from M.libraryCast (default: Kokoro-7M, or Nabra for Arabic) */
  M.speakLine = async function (it, voice) {
    var lang = langOf(it), rate = Math.max(0.5, Math.min(2, Number(it.voice && it.voice.rate) || 1)), parts = [];
    voice = voice || (lang === 'ar' ? { engine: 'nabra' } : { engine: 'k7' });
    if (voice.engine === 'nabra') {
      if (!M.arabicMarks(it.text).marked) throw new Error('ask-mp4: an Arabic line without its vowel marks reached the voice');
      var ar = (await VOICES.ar).eng;
      for await (var c of ar.stream(it.text, rate)) parts.push(trim24(c.audio, 24000));
    } else {
      var g = await VOICES.g2p, pieces = await piecesEn(g, it.text), eng;
      if (voice.engine === 'k82') {
        var k = await VOICES.k82; eng = k.eng;
        if (!k.packs[voice.pack]) throw new Error('ask-mp4: voice pack ' + voice.pack + ' was not loaded');
        eng.voice = k.packs[voice.pack];   // Engine keeps its pack in `voice` (nabra-tts src/engine.ts); one engine, many speakers
      } else eng = (await VOICES.en).eng;
      for (var i = 0; i < pieces.length; i++) parts.push(trim24(await eng.synthesize({ inputIds: [0].concat(pieces[i], [0]), styleIndex: pieces[i].length - 1 }, rate), 24000));
    }
    if (!parts.length) throw new Error('ask-mp4: no sound for line ' + it.key);
    // a voice can return a line of the right length that is NaN or silence (S16d): never put it in a video
    var peak = 0, bad = 0;
    parts.forEach(function (p) { for (var j = 0; j < p.length; j++) { var x = p[j]; if (x !== x) bad++; else if (Math.abs(x) > peak) peak = Math.abs(x); } });
    if (bad || peak < 0.01) throw new Error('ask-mp4: the voice returned no sound for "' + it.text.slice(0, 60) + '" (' + (voice.engine + ' ' + (voice.pack || '')) + ')');
    return to48(join(parts, 24000, GAP_SENT));
  };

  // ------------------------------------------------------------------ 2b. the computer's voices (S8: share the window with its sound)
  /* MUST be called from the reader's click (the browser asks them to share). Speaks every line aloud with the page's
   * own cast (SVQAsk.cast), records the shared sound on the AudioContext's clock, and cuts each line out between its
   * start and end marks, then by its silence. Returns { speech: {key: Float32Array48k}, lines: [...report] }.
   * opts: { speakers: [{id, name, lang, gender}] (cast HERE, after the voice list has loaded - casting at the click found
   *         an empty list on the owner's first try, 2026-12-08, and every speaker fell to the default voice),
   *         signal, onProgress({stage:'recording', done, total}), onWarn(sentence) }.
   * A first line that comes back silent stops everything with SAY.silent (03 §5); each line's sound share is reported (M15):
   * sound seconds / spoken seconds, spoken timed from the voice's own 'start' event (not from the request: the engine's
   * start-up is not speech). LINE_OK is calibrated on the owner's 13 accepted lines (cv_*.json, 2026-12-08): measured
   * from the request their shares were 0.48-0.76, so a line under 0.35 is reported; a capture without sound scores 0. */
  var SOUND_RMS = 0.01, WIN = 0.05, PRE = 0.25, POST = 0.45, BETWEEN_MS = 500, LINE_OK = 0.35, FIRST_SILENT = 0.3;
  M.LINE_OK = LINE_OK;
  /* the speakers of an answer, in order of first line, with their language and gender (as the Ask AI's meta lists them) */
  M.speakersOf = function (xml) {
    var seq = root.SVGSEQ.parse(xml), seen = {}, out = [];
    seq.frames.forEach(function (f) { f.cues.forEach(function (c) {
      if (!c.text || !c.speaker || seen[c.speaker]) return; seen[c.speaker] = 1;
      var prof = seq.voices.get(String(c.speaker).trim().toLowerCase()) || {};
      out.push({ id: c.speaker, name: prof.name || (c.speakerLabel !== c.speaker && c.speakerLabel) || c.speaker, lang: (c.voice && c.voice.lang) || 'en', gender: prof.gender || c.gender || '' });
    }); });
    return out;
  };
  M.soundSeconds = function (x, sr) {   // seconds of sound, judged in 50 ms windows of the DECODED samples (never a live meter)
    var n = Math.round(sr * WIN), on = 0;
    for (var i = 0; i + n <= x.length; i += n) { var s = 0; for (var j = i; j < i + n; j++) s += x[j] * x[j]; if (Math.sqrt(s / n) > SOUND_RMS) on++; }
    return on * WIN;
  };
  function cutBySilence(x, sr) {
    var n = Math.round(sr * WIN), first = -1, last = -1;
    for (var i = 0; i + n <= x.length; i += n) { var s = 0; for (var j = i; j < i + n; j++) s += x[j] * x[j]; if (Math.sqrt(s / n) > SOUND_RMS) { if (first < 0) first = i; last = i + n; } }
    if (first < 0) return new Float32Array(0);
    var keep = Math.round(0.03 * sr);
    return x.slice(Math.max(0, first - keep), Math.min(x.length, last + keep));
  }
  function sentencesOf(text) {
    var s = String(text || '').match(/[^.!?؟۔]+[.!?؟۔]*\s*/g) || [String(text || '')];
    return s.map(function (x) { return x.trim(); }).filter(Boolean);
  }
  function voicesReady() {
    var synth = root.speechSynthesis;
    if (synth.getVoices().length) return Promise.resolve(synth.getVoices());
    return new Promise(function (res) { var done = false; function f() { if (!done) { done = true; res(synth.getVoices()); } }
      synth.addEventListener('voiceschanged', f, { once: true }); setTimeout(f, 2500); });
  }
  M.recordComputerVoices = async function (xml, opts) {
    opts = opts || {};
    var S = root.SVGSEQ, seq = S.parse(xml), plan = S.speechPlan(seq).filter(function (it) { return it.text && !it.speechAudio; });
    var synth = root.speechSynthesis, sig = opts.signal, warn = opts.onWarn || function () {}, prog = opts.onProgress || function () {};
    if (!synth || !M.canShareSound()) throw sayError('share', SAY.share);
    if (typeof A.cast !== 'function') throw new Error('ask-mp4: the Ask page code (svq-ask.js) must be loaded before the MP4 maker');
    var cast = A.cast(opts.speakers || M.speakersOf(xml), await voicesReady());
    var stream = await root.navigator.mediaDevices.getDisplayMedia({ video: true, systemAudio: 'include', selfBrowserSurface: 'include', surfaceSwitching: 'exclude',
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    var ctx = null, hid = function () { if (root.document.hidden) warn(SAY.hidden); };
    root.document.addEventListener('visibilitychange', hid);
    try {
      var tracks = stream.getAudioTracks();
      if (!tracks.length) throw sayError('silent', SAY.silent);
      ctx = new AudioContext({ sampleRate: SR });
      await ctx.resume();
      var src = ctx.createMediaStreamSource(new MediaStream(tracks)), sp = ctx.createScriptProcessor(4096, 2, 1), mute = ctx.createGain();
      mute.gain.value = 0;
      var blocks = [], total = 0, t0 = null;
      sp.onaudioprocess = function (e) {
        var b = e.inputBuffer, a = b.getChannelData(0), c = b.numberOfChannels > 1 ? b.getChannelData(1) : a, m = new Float32Array(b.length);
        for (var i = 0; i < m.length; i++) m[i] = (a[i] + c[i]) / 2;
        if (t0 === null) t0 = ctx.currentTime - b.length / SR;   // the clock time of this block's first sample
        blocks.push(m); total += m.length;
      };
      src.connect(sp); sp.connect(mute); mute.connect(ctx.destination);
      await wait(400);
      var marks = [];
      function who(it) { var f = seq.frames[it.frame], c = f && f.cues.filter(function (x) { return x.key === it.key; })[0]; return c ? cast[c.speaker] : null; }
      for (var i = 0; i < plan.length; i++) {
        check(sig);
        prog({ stage: 'recording', done: i, total: plan.length });
        var it = plan[i], cv = who(it), parts = sentencesOf(it.text);
        var asked = ctx.currentTime, began = null;
        await new Promise(function (res) {
          parts.forEach(function (p, k) {
            var u = new root.SpeechSynthesisUtterance(p);
            if (cv) { if (cv.voice) u.voice = cv.voice; u.lang = cv.voice ? cv.voice.lang : cv.lang; u.pitch = cv.pitch; }
            u.rate = Math.max(0.5, Math.min(2, Number(it.voice && it.voice.rate) || 1));
            if (k === 0) u.onstart = function () { if (began === null) began = ctx.currentTime; };
            if (k === parts.length - 1) u.onend = u.onerror = function () { res(); };
            synth.speak(u);
          });
        });
        var end = ctx.currentTime, start = began === null ? asked : began;
        marks.push({ key: it.key, asked: asked, start: start, end: end, voice: cv ? cv.voiceName : '' });
        await wait(BETWEEN_MS);
        if (i === 0) {   // the first line decides: if it is silent, the share has no sound
          var x0 = slice(blocks, total, t0, asked - PRE, end + POST);
          // at least 0.2 s of sound as well: a voice that "finishes" at once would otherwise pass 30% of nothing
          if (M.soundSeconds(x0, SR) < Math.max(0.2, FIRST_SILENT * (end - start))) throw sayError('silent', SAY.silent);
        }
      }
      check(sig);
      var speech = {}, lines = [];
      marks.forEach(function (mk, k) {
        var lo = Math.max(mk.asked - PRE, k ? (marks[k - 1].end + mk.asked) / 2 : 0), hi = Math.min(mk.end + POST, k + 1 < marks.length ? (mk.end + marks[k + 1].asked) / 2 : Infinity);
        var raw = slice(blocks, total, t0, lo, hi), cut = cutBySilence(raw, SR), spoken = mk.end - mk.start, snd = M.soundSeconds(cut, SR);
        speech[mk.key] = cut.length ? cut : new Float32Array(Math.round(0.3 * SR));
        lines.push({ key: mk.key, voice: mk.voice, startup_s: +(mk.start - mk.asked).toFixed(2), spoken_s: +spoken.toFixed(2), sound_s: +snd.toFixed(2),
                     kept_s: +(cut.length / SR).toFixed(2), share: spoken > 0 ? +(snd / spoken).toFixed(2) : 0, ok: spoken > 0 && snd / spoken >= LINE_OK });
      });
      return { speech: speech, lines: lines, cast: A.castSummary(cast) };
    } finally {
      root.document.removeEventListener('visibilitychange', hid);
      try { synth.cancel(); } catch (e) { /* none */ }
      stream.getTracks().forEach(function (t) { t.stop(); });
      if (ctx) ctx.close();
    }
  };
  function slice(blocks, total, t0, a, b) {   // the recorded samples between clock times a and b
    var s0 = Math.max(0, Math.round((a - t0) * SR)), s1 = Math.min(total, Math.round((b - t0) * SR));
    var out = new Float32Array(Math.max(0, s1 - s0)), pos = 0, o = 0;
    for (var i = 0; i < blocks.length && pos < s1; i++) {
      var bl = blocks[i], b0 = pos, b1 = pos + bl.length;
      if (b1 > s0) { var from = Math.max(0, s0 - b0), to = Math.min(bl.length, s1 - b0); out.set(bl.subarray(from, to), o); o += to - from; }
      pos = b1;
    }
    return out;
  }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function sayError(code, sentence) { var e = new Error(sentence); e.name = 'Mp4Limit'; e.code = code; e.sentence = sentence; return e; }
  M.sayError = sayError;

  // ------------------------------------------------------------------ 6. one frame, as record_host.html draws it
  function drawSvg(cx, markup, x, y, w, h) {
    var url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }));
    var img = new Image(); img.src = url;
    return img.decode().then(function () { cx.imageSmoothingQuality = 'high'; cx.drawImage(img, x, y, w, h); })
      .finally(function () { URL.revokeObjectURL(url); });
  }
  // the player's note (player-element.js loadComposed): a white box under the badge with the line in it
  M.noteSvg = function (W, H, bb, note) {
    var fs = Math.round(Math.max(16, bb.w * 0.05)), tw = note.length * fs * 0.52 + fs, esc = note.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '">' +
      '<rect x="' + bb.x + '" y="' + (bb.y + bb.h + 6) + '" width="' + tw + '" height="' + (fs * 1.5) + '" rx="' + (fs * 0.3) + '" fill="#ffffff" fill-opacity="0.85"/>' +
      '<text x="' + (bb.x + fs * 0.5) + '" y="' + (bb.y + bb.h + 6 + fs * 1.05) + '" font-family="Arial, sans-serif" font-size="' + fs + '" fill="#16213a">' + esc + '</text></svg>';
  };
  async function drawFrame(st, t) {
    var S = root.SVGSEQ, loc = S.locate(st.tl, t);
    if (!st.scene || st.scene.index !== loc.i) st.scene = new S.FrameScene(st.seq, st.tl, loc.i, 'raster');
    st.scene.applyAt(loc.local);
    st.scene.videos.forEach(function (v) { v.el.setAttribute('href', ''); v.el.setAttribute('visibility', 'hidden'); });
    var o = st.seq.output, W = o.width, H = o.height, k = st.k, cx = st.cx;
    cx.fillStyle = o.background; cx.fillRect(0, 0, st.cv.width, st.cv.height);
    var vb = st.scene.viewBox(), box = S.fitBox(vb.w, vb.h, W, H, o.fit);
    await drawSvg(cx, st.scene.markup(), box.x * k, box.y * k, box.w * k, box.h * k);
    var cap = S.captionsSvg(st.seq, st.tl, t, W, H);
    if (cap.length > 200) await drawSvg(cx, cap, 0, 0, W * k, H * k);
    cx.imageSmoothingQuality = 'high';
    cx.drawImage(st.badge, st.bb.x * k, st.bb.y * k, st.bb.w * k, st.bb.h * k);
    if (st.note) cx.drawImage(st.note, 0, 0, W * k, H * k);
  }

  // ------------------------------------------------------------------ the whole video
  function check(sig) { if (sig && sig.aborted) { var e = new Error('cancelled'); e.name = 'AbortError'; throw e; } }
  function stamp(t) { return Math.round(performance.now() - t); }
  /* opts: { badge: {href,w,h}|HTMLImageElement, note, source:'library', scale, audioCodec, signal,
   *         onProgress({stage, done, total, detail}), onEstimate({seconds}), speech: {key: Float32Array48k} (computer voices) }
   * -> { bytes: Uint8Array, filename, mime, durationMs, frames, fps, width, height, audioCodec, speechMs, peak, mixScale, ms } */
  M.make = async function (xml, opts) {
    opts = opts || {};
    var S = root.SVGSEQ, T0 = performance.now(), times = {}, prog = opts.onProgress || function () {}, sig = opts.signal;
    var seq = S.parse(xml), plan = S.speechPlan(seq), mb = await loadMB();
    // 2. speech, line by line, at its real length
    var speech = {}, speechMs = {}, lines = plan.filter(function (it) { return it.text && !it.speechAudio; });
    if (opts.speech) speech = opts.speech;
    else {
      var lc = M.libraryCast(xml), need = { en: false, ar: false, k82: [] }, voiceOf = {};
      lines.forEach(function (it) {
        var v = voiceFor(lc, seq, it); voiceOf[it.key] = v;
        if (v.engine === 'nabra') need.ar = true; else if (v.engine === 'k82') { if (need.k82.indexOf(v.pack) < 0) need.k82.push(v.pack); } else need.en = true;
      });
      prog({ stage: 'voices', done: 0, total: 1 });
      var t1 = performance.now();
      await M.loadVoices(need, function (p) { prog({ stage: 'voices', done: p.loaded, total: p.total, detail: p.voice + ' ' + p.file }); });
      times.voicesLoad = stamp(t1);
      var t2 = performance.now(), memo = {};
      for (var i = 0; i < lines.length; i++) {
        check(sig);
        prog({ stage: 'speech', done: i, total: lines.length });
        var it = lines[i], vv = voiceOf[it.key], mk = vv.engine + '|' + (vv.pack || '') + '|' + ((it.voice && it.voice.rate) || 1) + '|' + it.text;
        speech[it.key] = memo[mk] || (memo[mk] = await M.speakLine(it, vv));
      }
      times.speech = stamp(t2);
    }
    Object.keys(speech).forEach(function (k) { speechMs[k] = speech[k].length * 1000 / SR; });
    // 3. timeline from the real lengths (the recorder's own rule)
    var tl = S.timeline(seq, speechMs), fps = tl.fps;
    var nFrames = Math.ceil(tl.totalMs * fps / 1000 - 1e-9), nSamples = Math.round(nFrames * SR / fps);
    // 4. music
    check(sig); prog({ stage: 'music', done: 0, total: 1 });
    var t3 = performance.now(), L = new Float32Array(nSamples), R = new Float32Array(nSamples), music = null;
    if (seq.music && S.renderMusicOffline) music = await S.renderMusicOffline(seq, tl, SR);
    if (music) {
      var mL = music.channels[0], mR = music.channels[1] || mL, km = Math.min(nSamples, mL.length);
      for (var s = 0; s < km; s++) { L[s] += MUSIC_GAIN * mL[s]; R[s] += MUSIC_GAIN * mR[s]; }
    }
    times.music = stamp(t3);
    // 5. speech into the mix, sample-exact (record.py:148-155)
    var cues = [];
    tl.frames.forEach(function (fr) {
      fr.cues.forEach(function (c) {
        var a = speech[c.key]; if (!a) return;
        var g = SPEECH_GAIN * Number((c.voice && c.voice.volume) || 1), s0 = Math.round((fr.start + c.start) * SR / 1000), e0 = Math.min(nSamples, s0 + a.length);
        cues.push({ key: c.key, sample: s0, samples: a.length });
        for (var j = s0; j < e0; j++) { L[j] += a[j - s0] * g; R[j] += a[j - s0] * g; }
      });
    });
    var peak = 0, j2;
    for (j2 = 0; j2 < nSamples; j2++) { var p = Math.abs(L[j2]), q = Math.abs(R[j2]); if (p > peak) peak = p; if (q > peak) peak = q; }
    var mixScale = 1;
    if (peak > PEAK) { mixScale = PEAK / peak; var f = Math.fround(mixScale); for (j2 = 0; j2 < nSamples; j2++) { L[j2] *= f; R[j2] *= f; } }
    // 6-7. pictures + packing
    var k = opts.scale || 1, sz = M.size(seq, k), cv = document.createElement('canvas');
    cv.width = sz.w; cv.height = sz.h;
    var st = { seq: seq, tl: tl, cv: cv, cx: cv.getContext('2d'), k: sz.w / seq.output.width, scene: null };
    st.badge = await loadBadge(opts.badge);
    st.bb = S.badgeBox(seq.output.width, st.badge.naturalWidth, st.badge.naturalHeight);
    if (opts.note) st.note = await svgImage(M.noteSvg(seq.output.width, seq.output.height, S.badgeBox(seq.output.width, (opts.badge && opts.badge.w) || st.badge.naturalWidth, (opts.badge && opts.badge.h) || st.badge.naturalHeight), opts.note));
    var audioCodec = opts.audioCodec || ((await mb.canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: SR })) ? 'aac' : 'opus');
    var output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() });
    var vsrc = new mb.CanvasSource(cv, { codec: 'avc', quality: new mb.Quality({ bitrate: videoBitrate(sz) }), keyFrameInterval: 2 });
    var asrc = new mb.AudioBufferSource({ codec: audioCodec, quality: new mb.Quality({ bitrate: audioCodec === 'aac' ? 160e3 : 128e3 }) });
    output.addVideoTrack(vsrc, { frameRate: fps });
    output.addAudioTrack(asrc);
    try { output.setMetadataTags({ title: seq.title, comment: (opts.note || '') + (opts.credits ? ' | ' + opts.credits : '') }); } catch (e) { /* tags are optional */ }
    try {
      await output.start();
      var ab = new AudioBuffer({ length: Math.max(1, nSamples), numberOfChannels: 2, sampleRate: SR });
      ab.copyToChannel(L, 0); ab.copyToChannel(R, 1);
      await asrc.add(ab); asrc.close();
      var t4 = performance.now(), told = false;
      for (var fk = 0; fk < nFrames; fk++) {
        check(sig);
        await drawFrame(st, fk * 1000 / fps);
        if (opts.onFrame) await opts.onFrame(fk, cv, nFrames);   // gates only: the picture before encoding
        await vsrc.add(fk / fps, 1 / fps);
        if (fk % 15 === 0) prog({ stage: 'pictures', done: fk, total: nFrames });
        if (fk === 29 && !told && opts.onEstimate) { told = true; opts.onEstimate({ seconds: Math.round((performance.now() - t4) / 30 * (nFrames - 30) / 1000) }); }
      }
      times.pictures = stamp(t4);
      vsrc.close();
      prog({ stage: 'packing', done: 0, total: 1 });
      var t5 = performance.now();
      await output.finalize();
      times.packing = stamp(t5);
    } catch (e) { try { await output.cancel(); } catch (e2) { /* already closed */ } throw e; }
    var bytes = new Uint8Array(output.target.buffer);
    prog({ stage: 'done', done: 1, total: 1 });
    return { bytes: bytes, filename: M.filename(seq.title), mime: 'video/mp4', durationMs: nFrames * 1000 / fps, timelineMs: tl.totalMs, frames: nFrames, fps: fps,
             width: sz.w, height: sz.h, audioCodec: audioCodec, speechMs: speechMs, lines: lines.length, peak: peak, mixScale: mixScale,
             music: !!music, cues: cues, voices: voiceOf || null, times: times, ms: stamp(T0), version: M.VERSION };
  };
  function loadBadge(b) {
    if (!b) throw new Error('ask-mp4: no badge - every video carries the owner badge (standing rule)');
    if (b instanceof HTMLImageElement) return b.decode().then(function () { return b; });
    // crossOrigin: the badge lives on the content host, another origin than the page; drawn without CORS it TAINTS the
    // canvas and WebCodecs refuses every frame ("VideoFrames can't be created from tainted sources" - the first live run)
    var im = new Image(); im.crossOrigin = 'anonymous'; im.src = b.href || b; return im.decode().then(function () { return im; });
  }
  function svgImage(markup) {
    var im = new Image(); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup);
    return im.decode().then(function () { return im; });
  }
  M.filename = function (title) {
    var t = String(title || 'animation').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    return (t || 'animation') + '.mp4';
  };
  M.save = function (res) {
    var a = document.createElement('a'), url = URL.createObjectURL(new Blob([res.bytes], { type: res.mime }));
    a.href = url; a.download = res.filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  };
})(typeof window !== 'undefined' ? window : this);
