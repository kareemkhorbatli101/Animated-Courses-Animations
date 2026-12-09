/* The Ask page's own script (was inline; moved to a file so the page's policy can drop 'unsafe-inline' - package
 * svgseq_ask_iterate IT-D19). Its build-time values come from <script type="application/json" id="svq-config">.
 *
 * Modes (02 §1): New (SVQAsk.run), Change (SVQAsk.change), Ask about (SVQAsk.about). Open a file (SVQAsk.importText,
 * the ONE entrance for outside files). Versions (02 §7), Improve (02 §10), Script (02 §11), history + send (09).
 * Every text from a model, a file or a reader is written with textContent, never as markup.
 */
(function () {
  'use strict';
  var A = window.SVQAsk, K = A.keys, $ = function (id) { return document.getElementById(id); };
  var CFG = {};
  try { CFG = JSON.parse(($('svq-config') || {}).textContent || '{}'); } catch (e) { CFG = {}; }
  var BADGE = CFG.badge || null, GALLERY = CFG.gallery || [], MP4 = CFG.mp4 || null;
  if (CFG.sendUrl) A.SEND_URL = CFG.sendUrl;
  A.BUNDLE_SHA = CFG.bundle || '';
  var detach = null, busy = false;
  // the session: the animation on screen and its versions (in this tab only)
  var sess = null;   // {versions:[V], vi, question, chain, histIndex, importedXml}
  function cur() { return sess ? sess.versions[sess.vi] : null; }

  function text(el, s) { el.textContent = s == null ? '' : String(s); }
  function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = String(txt); return e; }
  function btn(label, fn, cls) { var b = el('button', cls || '', label); b.type = 'button'; b.onclick = fn; return b; }
  function download(name, data, type) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: type || 'text/plain;charset=utf-8' }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
  }
  function slug(t) { return String(t || 'animation').toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'animation'; }

  // ---------------------------------------------------------------- keys (unchanged)
  function keyUi() {
    var p = K.active();
    if (!p) { text($('keychip'), 'none yet'); text($('keybtn'), 'Add a key'); return; }
    text($('keychip'), K.label(p) + ' (' + (K.tier(p) === 'paid' ? 'paid' : 'free') + ') ' + K.hint(p));
    text($('keybtn'), 'Change key');
  }
  function tierNote() {
    text($('ktiernote'), $('kplat').value === 'openrouter'
      ? ($('ktier').value === 'free' ? 'Free: every request uses only OpenRouter models whose names end in :free. It cannot spend credit.' : 'Paid: models that cost money are allowed, up to $1 per million input tokens. Set a credit limit on your key at OpenRouter.')
      : 'Google has no free/paid switch per request: the tier belongs to your key\'s Google project. Free prefers the Flash models; Paid allows Pro.');
  }
  function keyList() {
    var ul = $('klist'); ul.textContent = '';
    K.platforms().forEach(function (p) {
      if (!K.get(p)) return;
      var li = el('li', '', K.label(p) + ' ' + K.hint(p) + ' (' + K.tier(p) + ')' + (K.active() === p ? ' - in use ' : ' '));
      if (K.active() !== p) li.appendChild(btn('Use this one', function () { K.setActive(p); keyList(); keyUi(); }));
      li.appendChild(btn('Forget', function () { K.forget(p); keyList(); keyUi(); }));
      ul.appendChild(li);
    });
    if (!ul.children.length) ul.appendChild(el('li', 'muted', 'none'));
  }
  function openKeys() {
    $('kval').value = ''; $('kerr').hidden = true; text($('kdetect'), '');
    var p = K.active() || 'openrouter'; $('kplat').value = p; $('ktier').value = K.tier(p); tierNote(); keyList();
    $('keydlg').showModal(); $('kval').focus();
  }
  $('keybtn').onclick = openKeys;
  $('kval').oninput = function () { var d = K.detect($('kval').value); if (d) { $('kplat').value = d; $('ktier').value = K.tier(d); tierNote(); } text($('kdetect'), d ? '(recognised: ' + K.label(d) + ')' : ''); };
  $('kplat').onchange = function () { $('ktier').value = K.tier($('kplat').value); tierNote(); };
  $('ktier').onchange = tierNote;
  $('ksave').onclick = function () {
    var p = $('kplat').value, v = $('kval').value.trim();
    if (v) {
      if (!K.set(p, v, $('kremember').checked)) {
        $('kerr').hidden = false;
        text($('kerr'), K.detect(v) && K.detect(v) !== p ? 'This looks like a ' + K.label(K.detect(v)) + ' key, not ' + K.label(p) + '.' : 'That does not look like a key: one long line with no spaces.');
        return;
      }
    } else if (!K.get(p)) { $('kerr').hidden = false; text($('kerr'), 'Paste a key first.'); return; }
    K.setTier(p, $('ktier').value); K.setActive(p);
    $('keydlg').close(); keyUi();
  };

  // ---------------------------------------------------------------- modes, hint, counter
  function mode() { return document.querySelector('input[name=mode]:checked').value; }
  function setMode(m) { var r = document.querySelector('input[name=mode][value=' + m + ']'); if (r && !r.disabled) { r.checked = true; modeUi(); } }
  function modeUi() {
    var c = cur(), m = mode();
    ['change', 'about'].forEach(function (k) {
      var r = document.querySelector('input[name=mode][value=' + k + ']');
      var can = !!c && (k === 'about' || c.canChange !== false);
      r.disabled = !can; $('mode' + k + 'lab').className = can ? '' : 'off';
      if (!can && r.checked) document.querySelector('input[name=mode][value=new]').checked = true;
    });
    m = mode();
    text($('modeon'), c ? '"' + (c.meta && c.meta.title || c.title || 'animation') + '" - version ' + (sess.vi + 1) : '');
    text($('qlabel'), m === 'new' ? 'Your question' : m === 'change' ? 'What should change?' : 'Your question about the animation');
    text($('ask'), m === 'new' ? 'Ask' : m === 'change' ? (c && !c.ask ? 'Remake and change' : 'Change') : 'Ask about it');
    $('shape').hidden = m !== 'new'; $('shapelab').hidden = m !== 'new';
    $('improve').hidden = m === 'about';
    text($('improve'), m === 'change' ? 'Improve my instruction' : 'Improve my question');
    hintUi();
  }
  document.querySelectorAll('input[name=mode]').forEach(function (r) { r.onchange = modeUi; });
  function hintUi() { $('hint').hidden = !(cur() && mode() === 'new' && A.looksLikeChange($('q').value)); }
  $('hintgo').onclick = function () { setMode('change'); };
  $('q').oninput = function () { text($('count'), $('q').value.length + ' / 600'); hintUi(); };

  var STAGES = ['understanding', 'choosing pictures', 'drawing', 'checking', 'repairing', 'reviewing', 'voices'];
  var ALIAS = { 'planning the change': 'understanding', 'reading the animation': 'understanding', changing: 'drawing', answering: 'drawing', 'checking the quotes': 'checking' };
  function stageUi(name, detail) {
    var ol = $('stages'); ol.hidden = false;
    name = ALIAS[name] || name;
    var idx = name === 'done' ? STAGES.length : STAGES.indexOf(name === 'repairing' ? 'checking' : name);
    Array.prototype.forEach.call(ol.children, function (li) {
      var j = STAGES.indexOf(li.getAttribute('data-s'));
      li.className = j < idx ? 'done' : j === idx ? 'now' : '';
      if (li.getAttribute('data-s') === 'checking') li.textContent = 'Checking' + (name === 'checking' || name === 'repairing' ? ' (' + (name === 'repairing' ? 'fixing, ' : '') + detail + ')' : '');
    });
  }
  function ending(kind, msg, cls) {
    var d = $('ending'); d.textContent = '';
    d.appendChild(el('div', 'msg ' + (cls || ''), msg));
    if (kind === 'CLARIFY') {
      var row = el('div', 'row'), inp = el('input');
      inp.type = 'text'; inp.style.cssText = 'flex:1;padding:8px;border-radius:8px;border:1px solid #30363d;background:#0b0f14;color:#e6edf3'; inp.placeholder = 'Your answer';
      row.appendChild(inp);
      row.appendChild(btn('Answer and ask again', function () { if (inp.value.trim()) { $('q').value = ($('q').value + ' (' + inp.value.trim() + ')').slice(0, 600); go(); } }, 'go'));
      d.appendChild(row);
    }
  }

  // ---------------------------------------------------------------- versions
  function versionOf(res, kind, instruction) {
    var ask = res.ask ? String(res.ask).slice(String(res.ask).indexOf('<ask'), String(res.ask).lastIndexOf('</ask>') + 6) : '';
    return { kind: kind, ask: ask, xml: res.xml, meta: res.meta, download: ask ? A.embedSource(res.xml, ask) : res.xml, title: res.meta && res.meta.title,
             instruction: instruction || '', changes: res.changes || [], note: res.note || '', outcome: res.outcome, log: res.log, canChange: true,
             res: res, scenes: null, speechMs: null };
  }
  function versionsUi() {
    var box = $('versions'); box.textContent = '';
    box.hidden = !sess || sess.versions.length < 2;
    if (!sess) return;
    sess.versions.forEach(function (v, i) {
      var b = btn('v' + (i + 1), function () { showVersion(i); });
      if (i === sess.vi) b.className = 'on';
      b.title = v.instruction || 'the first version';
      box.appendChild(b);
    });
    if (sess.vi > 0) box.appendChild(btn('Back to v1', function () { showVersion(0); }));
    var c = cur();
    $('changed').hidden = !(c && c.changes && c.changes.length);
    text($('changed'), c && c.changes && c.changes.length ? 'What changed: ' + c.changes.join('; ') + '.' : '');
    box.appendChild(el('span', 'muted', 'Versions are kept until you close this tab. Download a version to keep it.'));
  }
  function showVersion(i) {
    sess.vi = i; closePanels();
    var v = cur();
    ending('PLAY', v.note ? 'Note: ' + v.note : (v.kind === 'C' ? 'Opened: ' + (v.fileName || 'your file') + '.' : 'Here is your animation. Press play.'), 'good');
    return playVersion(v).then(function () { versionsUi(); modeUi(); });
  }
  function pushVersion(v) {
    if (sess.versions.length >= 10) sess.versions.splice(1, 1);      // keep v1, drop the oldest after it
    sess.versions.push(v); sess.vi = sess.versions.length - 1;
  }

  // ---------------------------------------------------------------- playing
  function closePanels() {
    if (mp4.abort) mp4.abort.abort();
    ['mp4panel', 'scriptpanel', 'sendpanel', 'answer'].forEach(function (id) { $(id).hidden = true; });
    $('mp4bar').hidden = true; text($('mp4state'), '');
  }
  function playVersion(v) {
    var S = window.SVGSEQ, seq = S.parse(v.xml), tl = S.timeline(seq, A.estSpeech(seq));
    $('result').hidden = false;
    return A.musicTrack(seq, tl).catch(function () { return null; }).then(function (audio) {
      var player = $('player');
      if (detach) detach();
      var W = seq.output.width, H = seq.output.height;
      player.style.maxWidth = H > W ? 'min(100%, calc(70vh * ' + (W / H).toFixed(4) + '))' : (H === W ? 'min(100%, 75vh)' : '');
      player.style.margin = '8px auto';
      var note = v.kind === 'C' ? 'Imported file' : A.AI_NOTE;
      player.loadComposed({ xml: v.xml, timeline: tl, audioUrl: audio, badge: BADGE, note: note });
      text($('madeby'), v.kind === 'C' ? 'An imported file. This page checked that it is safe to show and plays.' : 'Made by AI from your question. It may contain mistakes.');
      var voices = window.speechSynthesis ? speechSynthesis.getVoices() : [];
      var cast = A.cast((v.meta && v.meta.speakers) || [], voices), sum = A.castSummary(cast);
      detach = A.attachVoice(player, cast, function (name) { text($('speaking'), name ? name + ':' : ''); });
      text($('voicenote'), !window.speechSynthesis ? 'This browser has no voices: read the subtitles.'
        : sum.missing.length ? 'This device has no voice for some speakers (' + sum.missing.join(', ') + '): their lines are shown as subtitles.'
        : 'Voices: this device\'s own' + (sum.voices < sum.speakers ? ' (fewer voices than speakers, so some share a voice at a different pitch).' : '.'));
      var r = v.res || {};
      text($('prov'), JSON.stringify({ kind: v.kind, outcome: v.outcome, models: r.log && r.log.models, calls: r.calls, seconds: r.ms ? Math.round(r.ms / 1000) : undefined,
        rounds: r.log && r.log.rounds, judge: r.log && r.log.judge, criteria: r.criteria, changes: v.changes, checked: v.checked, notes: v.notes,
        library: r.library, guide: r.guide, voices: sum }, null, 1));
      text($('xmlview'), v.download);
      $('mp4btn').hidden = !mp4ok || v.kind === 'C';          // kind C: the MP4 maker is not gated on outside files (02 §6)
      $('mp4where').hidden = !MP4 || mp4ok;
      $('playwrap').hidden = false;
      stageUi('done');
    });
  }

  // ---------------------------------------------------------------- history (09 §2)
  function histUi() {
    var ul = $('hist'), list = A.history.list(); ul.textContent = '';
    if (!list.length) { ul.appendChild(el('li', 'muted', 'Nothing yet. Your questions are listed here until you close this tab' + (A.history.keep() ? ' (kept on this device)' : '') + '.')); return; }
    list.forEach(function (h) {
      var li = el('li', '', '[' + h.mode + '] ' + h.question + ' - ' + h.outcome + (h.versions && h.versions.length > 1 ? ' (' + h.versions.length + ' versions)' : ''));
      li.appendChild(document.createTextNode(' '));
      li.appendChild(btn('Use again', function () { $('q').value = h.question; text($('count'), h.question.length + ' / 600'); setMode('new'); }, 'link'));
      if (h.versions && h.versions.length) li.appendChild(btn('Reopen', function () { reopen(h); }, 'link'));
      ul.appendChild(li);
    });
  }
  function reopen(h) {
    var last = h.versions[h.versions.length - 1], c = A.compile(last.ask);
    if (c.errors.length) { ending('APOLOGY', 'This version could not be rebuilt.', 'bad'); $('result').hidden = false; return; }
    sess = { versions: [], vi: 0, question: h.question, chain: h.chain || [] };
    h.versions.forEach(function (v) { var cc = A.compile(v.ask); if (!cc.errors.length) sess.versions.push(versionOf({ ask: v.ask, xml: cc.xml, meta: cc.meta, outcome: 'PLAY' }, v.kind || 'made', v.instruction)); });
    showVersion(sess.versions.length - 1);
  }
  function remember(res, chain) {
    var entry = { mode: res.mode || 'new', question: res.question || '', chain: chain || [], outcome: res.outcome,
                  versions: sess ? sess.versions.filter(function (v) { return v.ask; }).map(function (v) { return { v: 0, instruction: v.instruction, ask: v.ask, kind: v.kind }; }) : [] };
    A.history.add(entry); histUi();
    if (A.shareQuestions()) A.send(A.buildSend('question', Object.assign({}, res, { chain: entry.chain }))).catch(function () { /* best effort; never blocks */ });
  }
  $('keephist').checked = A.history.keep();
  $('keephist').onchange = function () { A.history.keep($('keephist').checked); if (!$('keephist').checked) $('share').checked = A.shareQuestions(false); histUi(); };
  $('histclear').onclick = function () { A.history.clear(); histUi(); };
  $('share').checked = A.shareQuestions();
  $('share').onchange = function () { A.shareQuestions($('share').checked); };

  // ---------------------------------------------------------------- Ask / Change / Ask about
  function go() {
    if (busy) return;
    var q = $('q').value.trim(), m = mode();
    if (!q) { $('q').focus(); return; }
    if (!K.active()) { openKeys(); return; }
    busy = true; $('ask').disabled = true; $('improve').disabled = true; stageUi('understanding');
    // the chain this text came from, only if the box still holds one of its steps (else the reader moved on)
    var chain = chainState.steps.some(function (s) { return s.text === q; }) ? chainState.steps.map(function (s) { return s.text; }) : [];
    var p;
    if (m === 'new') {
      $('result').hidden = true;
      p = A.run(q, { shape: $('shape').value, onStage: stageUi }).then(function (res) {
        res.mode = 'new';
        if (res.outcome === 'PLAY' || res.outcome === 'PLAY_WITH_NOTE') {
          sess = { versions: [], vi: 0, question: q, chain: chain };
          pushVersion(versionOf(res, 'made', ''));
          closePanels(); $('answer').hidden = true;
          ending(res.outcome, res.outcome === 'PLAY_WITH_NOTE' ? 'Note: ' + res.note : 'Here is your animation. Press play.', 'good');
          stageUi('voices');
          return playVersion(cur()).then(function () { versionsUi(); modeUi(); remember(res, chain); });
        }
        endingFor(res, !!sess); remember(res, chain);
      });
    } else if (m === 'change') {
      var c = cur();
      p = A.change(c, q, { onStage: stageUi }).then(function (res) {
        if (res.outcome === 'PLAY' || res.outcome === 'PLAY_WITH_NOTE') {
          var v = versionOf(res, 'made', q);
          if (res.mode === 'remake') v.changes = ['remade in this page\'s format from the file\'s words'];
          pushVersion(v); closePanels();
          ending(res.outcome, (res.outcome === 'PLAY_WITH_NOTE' ? 'Note: ' + res.note + ' ' : '') + 'Version ' + sess.versions.length + ' is ready.', 'good');
          stageUi('voices');
          return playVersion(cur()).then(function () { versionsUi(); modeUi(); remember(res, chain); });
        }
        endingFor(res, true); remember(res, chain);
      });
    } else {
      p = A.about(cur(), q, { onStage: stageUi }).then(function (res) {
        if (res.outcome === 'ANSWER') showAnswer(res); else endingFor(res, true);
        stageUi('done'); remember(res, []);
      });
    }
    p.catch(function (e) { endingFor({ outcome: 'APOLOGY', reason: String(e && e.message || e) }, true); })
      .then(function () { busy = false; $('ask').disabled = false; $('improve').disabled = false; resetChain(); });
  }
  function endingFor(res, keepPlayer) {
    var msgs = { CLARIFY: res.clarify, DECLINE_SCOPE: res.reason, DECLINE_SAFETY: res.reason,
                 APOLOGY: 'Sorry - I could not do this correctly. ' + (res.reason || '') + ' Try asking it more simply.' };
    $('result').hidden = false;
    if (!keepPlayer) $('playwrap').hidden = true;
    ending(res.outcome, msgs[res.outcome] || res.reason, res.outcome === 'APOLOGY' ? 'bad' : '');
  }
  function showAnswer(res) {
    var box = $('answer'); box.textContent = ''; box.hidden = false;
    var a = res.answer;
    box.appendChild(el('b', '', 'In the animation'));
    a.in_animation.forEach(function (p) {
      var d = el('p', '');
      d.appendChild(btn('Scene ' + p.n + ' (' + A.mmss(p.start) + ')', function () { var pl = $('player'); pl.seek(p.start); }, 'link'));
      d.appendChild(document.createTextNode(': ' + p.text));
      if (p.quotes.length) d.appendChild(el('span', 'muted', ' - "' + p.quotes.join('", "') + '"'));
      box.appendChild(d);
    });
    if (a.beyond) { box.appendChild(el('b', '', 'Beyond the animation')); box.appendChild(el('p', 'muted', 'The AI\'s own knowledge; it may contain mistakes.')); box.appendChild(el('p', '', a.beyond)); }
    if (res.shortened) box.appendChild(el('p', 'muted', 'This is a long file: the AI read a shortened version.'));
    if (a.suggest_change && cur() && cur().canChange !== false) {
      box.appendChild(btn('Change the animation this way', function () { $('q').value = a.suggest_change.slice(0, 600); text($('count'), $('q').value.length + ' / 600'); setMode('change'); $('q').focus(); }));
    }
    ending('ANSWER', 'Answered from the animation on screen.', 'good');
  }
  $('ask').onclick = go;
  $('again').onclick = function () { if (sess && sess.question) { $('q').value = sess.question; setMode('new'); go(); } };

  // ---------------------------------------------------------------- Improve my question (02 §10): never runs by itself
  // steps: [{kind:'yours'|'improved'|'edit', text, why, warnings}]. At most 3 improvement ROUNDS per question.
  // "Use this" only fills the box; nothing is asked until the reader presses Ask (gate G27p).
  var chainState = { steps: [], busy: false };
  function rounds() { return chainState.steps.filter(function (s) { return s.kind === 'improved'; }).length; }
  function resetChain() { chainState.steps = []; $('chain').hidden = true; $('chain').textContent = ''; }
  function setBox(t) { $('q').value = t; text($('count'), t.length + ' / 600'); hintUi(); }
  function chainUi(failed) {
    var box = $('chain'); box.textContent = ''; box.hidden = !chainState.steps.length;
    var n = 0;
    chainState.steps.forEach(function (s, i) {
      var d = el('div', 'step');
      if (s.kind === 'improved') n++;
      d.appendChild(el('div', 'lab', s.kind === 'yours' ? 'Yours' : s.kind === 'edit' ? 'Your edit' : 'Improved ' + n));
      d.appendChild(el('div', '', s.text));
      (s.warnings || []).forEach(function (w) { d.appendChild(el('div', 'msg', w.text)); });
      if (s.why && s.why.length) d.appendChild(el('div', 'muted', s.why.join(' · ')));
      if (s.kind === 'improved' && i === chainState.steps.length - 1) {
        var row = el('div', 'row');
        row.appendChild(btn('Use this', function () { setBox(s.text); }));
        if (rounds() < 3) row.appendChild(btn('Improve again', function () { setBox(s.text); improve(); }));
        row.appendChild(btn('Back to mine', function () { setBox(chainState.steps[0].text); }));
        d.appendChild(row);
      }
      box.appendChild(d);
    });
    if (failed) box.appendChild(el('div', 'msg', 'Could not improve this right now. Your own words are fine to use.'));
    if (rounds() >= 3) box.appendChild(el('div', 'muted', 'Three rounds is the most for one question.'));
  }
  function improve() {
    if (chainState.busy) return;
    var t = $('q').value.trim();
    if (!t) { $('q').focus(); return; }
    if (!K.active()) { openKeys(); return; }
    var last = chainState.steps[chainState.steps.length - 1];
    if (!last) chainState.steps = [{ kind: 'yours', text: t }];
    else if (last.text !== t) {
      if (chainState.steps.length === 1) chainState.steps = [{ kind: 'yours', text: t }];      // the reader rewrote before any round
      else chainState.steps.push({ kind: 'edit', text: t });
    }
    if (rounds() >= 3) { chainUi(); return; }
    chainState.busy = true; $('improve').disabled = true; text($('improve'), 'Improving...');
    A.improve(t, { mode: mode(), current: cur() }).then(function (r) {
      if (r.ok) chainState.steps.push({ kind: 'improved', text: r.improved, why: r.why, warnings: r.warnings });
      chainUi(!r.ok);
    }).then(function () { chainState.busy = false; $('improve').disabled = false; modeUi(); });
  }
  $('improve').onclick = improve;

  // ---------------------------------------------------------------- Open a file (the ONE entrance, 04 §3)
  $('open').onclick = function () { $('file').value = ''; $('file').click(); };
  $('file').onchange = function () {
    var f = $('file').files && $('file').files[0];
    if (!f) return;
    if (f.size > A.IMPORT_MAX_BYTES) { $('result').hidden = false; $('playwrap').hidden = true; ending('APOLOGY', 'This file is larger than this page accepts (200 KB).', 'bad'); return; }
    var rd = new FileReader();
    rd.onload = function () { openText(String(rd.result || ''), f.name); };
    rd.readAsText(f);
  };
  function openText(t, name) {
    var r = A.importText(t, name);
    $('result').hidden = false; closePanels();
    if (!r.ok) { $('playwrap').hidden = true; ending('APOLOGY', r.refused, 'bad'); return Promise.resolve(r); }
    sess = { versions: [], vi: 0, question: '', chain: [], importedXml: r.kind === 'C' ? t : '' };
    var v = { kind: r.kind, ask: r.ask, xml: r.xml, meta: r.meta, download: r.download, title: r.title, instruction: '', changes: [], note: '',
              outcome: 'OPENED', res: {}, canChange: r.canChange, checked: r.checked, notes: r.notes, fileName: name, scenes: null };
    pushVersion(v);
    ending('PLAY', 'Opened: ' + (name || 'your file') + '. Checked: ' + r.checked.join(', ') + '.' + (r.notes.length ? ' ' + r.notes.join(' ') : ''), 'good');
    return playVersion(v).then(function () { versionsUi(); modeUi(); return r; });
  }
  A.page = { openText: openText, go: go, improve: improve, cur: cur, sess: function () { return sess; }, setMode: setMode };

  // ---------------------------------------------------------------- text file, script
  $('show').onclick = function () { $('xmlview').hidden = !$('xmlview').hidden; };
  $('dl').onclick = function () { var v = cur(); if (v) download(slug(v.title) + (sess.versions.length > 1 ? '.v' + (sess.vi + 1) : '') + '.xml', v.download, 'application/xml'); };
  var lastScript = null;
  $('script').onclick = function () {
    var p = $('scriptpanel');
    if (!p.hidden) { p.hidden = true; return; }
    var v = cur(); if (!v) return;
    lastScript = A.extractScript(v.xml, { ask: v.ask, speechMs: v.speechMs || undefined });
    renderScript(lastScript); p.hidden = false;
  };
  function renderScript(s) {
    var box = $('scriptbody'); box.textContent = '';
    text($('scripttimes'), s.timesFrom === 'mp4' ? 'Times match your MP4.' : 'Times are this page\'s. Select a time to jump there.');
    box.appendChild(el('h2', '', s.title));
    if (s.kind === 'conversation') box.appendChild(el('p', 'muted', 'Cast: ' + s.cast.map(function (c) { return c.name; }).join(', ')));
    s.scenes.forEach(function (sc) {
      var D = s.directions.byScene[sc.id] || { pictures: [], directions: [] }, d = el('div', 'scene');
      var h = el('div', '');
      h.appendChild(btn(A.mmss(sc.start), function () { $('player').seek(sc.start); }, 'link'));
      h.appendChild(el('b', '', ' Scene ' + sc.n + ' - ' + sc.title));
      d.appendChild(h);
      if (sc.onScreen.length) d.appendChild(el('div', 'os', 'On screen: ' + sc.onScreen.join(' | ')));
      if (D.pictures.length) d.appendChild(el('div', 'dir', '[pictures: ' + D.pictures.join(', ') + ']'));
      if (s.directions.music && s.directions.music.scene === sc.id) d.appendChild(el('div', 'dir', '[' + s.directions.music.text + ']'));
      D.directions.filter(function (x) { return x.line < 0; }).forEach(function (x) { d.appendChild(el('div', 'dir', '[' + x.text + ']')); });
      sc.lines.forEach(function (l, li) {
        var ln = el('div', 'line' + (l.rtl ? ' rtl' : ''));
        ln.appendChild(btn(A.mmss(l.t0), function () { $('player').seek(l.t0); }, 'link'));
        ln.appendChild(document.createTextNode(' ' + (s.kind === 'conversation' ? l.name + ': ' : '') + l.text));
        d.appendChild(ln);
        if (l.tr) d.appendChild(el('div', 'tr' + (/[؀-ۿ]/.test(l.tr) ? ' rtl' : ''), l.tr));
        D.directions.filter(function (x) { return x.line === li; }).forEach(function (x) { d.appendChild(el('div', 'dir', '[' + x.text + ']')); });
      });
      box.appendChild(d);
    });
    var st = s.stats;
    box.appendChild(el('p', 'muted', 'Length ' + A.mmss(st.totalMs) + ' · ' + st.lines + ' lines · ' + st.words + ' words · ' + st.wordsPerMinute + ' words a minute'));
    st.perSpeaker.forEach(function (p) { box.appendChild(el('div', 'muted', p.name + ': ' + p.lines + ' lines, ' + p.words + ' words, ' + p.seconds + ' s')); });
  }
  function scriptName(ext) { var v = cur(); return slug(v && v.title) + '.script' + ext; }
  $('dltxt').onclick = function () { if (lastScript) download(scriptName('.txt'), lastScript.text); };
  $('dlvtt').onclick = function () { if (lastScript) download(slug(cur().title) + '.vtt', lastScript.vtt, 'text/vtt;charset=utf-8'); };
  $('dlsrt').onclick = function () { if (lastScript) download(slug(cur().title) + '.srt', lastScript.srt, 'application/x-subrip;charset=utf-8'); };
  $('dljson').onclick = function () { if (lastScript) download(scriptName('.json'), lastScript.json, 'application/json'); };

  // ---------------------------------------------------------------- Send this animation to the author (09 §4)
  var built = null;
  function sendRecord() {
    var v = cur(), r = v.res || {};
    return { mode: r.mode || (v.kind === 'C' ? 'open' : 'new'), question: (sess && sess.question) || r.question || '', chain: (sess && sess.chain) || [], outcome: v.outcome,
             ms: r.ms, calls: r.calls, log: r.log, criteria: r.criteria, meta: v.meta, title: v.title,
             versions: sess.versions.filter(function (x) { return x.ask; }).map(function (x) { return { instruction: x.instruction, ask: x.ask }; }),
             importedXml: sess.importedXml || '' };
  }
  function sendForm() {
    var rt = document.querySelector('input[name=rating]:checked');
    return { rating: rt ? rt.value : '', problems: Array.prototype.map.call(document.querySelectorAll('#problems input:checked'), function (x) { return x.value; }),
             comment: $('comment').value, includeFile: $('includefile').checked };
  }
  function previewUi() {
    built = A.buildSend('animation', sendRecord(), sendForm());
    text($('sendpreview'), built.preview.join('\n'));
    $('sendgo').disabled = built.tooBig;
    if (built.tooBig) text($('sendstate'), 'This is too large to send (400 KB at most).');
  }
  $('sendbtn').onclick = function () {
    var p = $('sendpanel');
    if (!p.hidden) { p.hidden = true; return; }
    if (!cur()) return;
    $('inclab').hidden = !(sess && sess.importedXml);
    text($('sendstate'), ''); $('sendgo').disabled = false; p.hidden = false; previewUi();
  };
  ['comment'].forEach(function (id) { $(id).oninput = previewUi; });
  document.querySelectorAll('#rating input, #problems input, #includefile').forEach(function (x) { x.onchange = previewUi; });
  $('sendclose').onclick = function () { $('sendpanel').hidden = true; };
  $('sendgo').onclick = function () {
    previewUi();                                   // the bytes sent are the bytes just shown (L2)
    $('sendgo').disabled = true; text($('sendstate'), 'Sending...');
    A.send(built).then(function (j) { text($('sendstate'), 'Sent. Your code: ' + j.code + '. Keep this code if you ever want this deleted.'); },
                       function (e) { $('sendgo').disabled = false; text($('sendstate'), String(e && e.message || e)); });
  };

  // ---------------------------------------------------------------- Download as MP4 (route B; unchanged except: the version on screen, its times for the script)
  var mp4 = { mod: null, lim: null, abort: null, busy: false };
  var mp4ok = !!MP4 && /Chrome\/|Edg\//.test(navigator.userAgent) && !/Android|Mobile|iPhone|iPad|OPR\/|SamsungBrowser/.test(navigator.userAgent) && typeof VideoEncoder !== 'undefined';
  $('mp4btn').hidden = true; $('mp4where').hidden = !MP4 || mp4ok;
  if (MP4) $('mp4notices').href = MP4.assets.lib + 'NOTICES.txt';
  function mp4Src() { return document.querySelector('input[name=mp4src]:checked').value; }
  function mp4Load() {
    if (A.mp4) return Promise.resolve(A.mp4);
    return new Promise(function (res, rej) {
      var s = document.createElement('script'); s.src = MP4.src;
      s.onload = function () { Object.assign(A.mp4.assets, MP4.assets || {}); res(A.mp4); };
      s.onerror = function () { rej(new Error('The video maker could not be loaded. Check your connection and try again.')); };
      document.head.appendChild(s);
    });
  }
  function mp4Say(sentence, cls) { var p = $('mp4lim'); p.hidden = !sentence; p.className = 'msg ' + (cls || ''); text(p, sentence); }
  function mp4Check() {
    var v = cur();
    if (!v || !v.xml) return Promise.resolve();
    mp4Say(''); $('mp4switch').hidden = true; $('mp4go').disabled = true; text($('mp4est'), 'Checking this browser...');
    return mp4Load().then(function (M) { mp4.mod = M; text($('mp4mb'), 'about ' + M.downloadMb(v.xml) + ' MB'); return M.limits(v.xml, { source: mp4Src() }); }).then(function (lim) {
      mp4.lim = lim;
      var block = lim.limits.filter(function (x) { return x.blocking; })[0], ask = lim.limits.filter(function (x) { return x.ask; })[0];
      var notes = lim.limits.filter(function (x) { return !x.blocking && !x.ask; }).map(function (x) { return x.sentence; });
      if (block) {
        mp4Say(block.sentence, 'bad');
        if (block.switchTo) { $('mp4switch').hidden = false; $('mp4switch').setAttribute('data-to', block.switchTo); }
        text($('mp4est'), ''); return;
      }
      if (ask) mp4Say(ask.sentence + (notes.length ? ' ' + notes.join(' ') : ''));
      else if (notes.length) mp4Say(notes.join(' '));
      $('mp4go').disabled = false; text($('mp4go'), ask ? 'Continue' : 'Make the video');
      var min = Math.max(1, Math.round(mp4.mod.estimate(v.xml, mp4Src()) / 60));
      text($('mp4est'), 'Estimated time: about ' + min + ' minute' + (min > 1 ? 's' : ''));
    }).catch(function (e) { mp4Say(String(e && e.message || e), 'bad'); text($('mp4est'), ''); });
  }
  function mp4Progress(p) {
    var bar = $('mp4bar'), st = $('mp4state'), pct = p.total ? Math.round(100 * p.done / p.total) : 0;
    bar.hidden = false;
    var say = { voices: 'Downloading the voices' + (p.total ? ' (' + Math.round(p.done / 1e6) + ' of ' + Math.round(p.total / 1e6) + ' MB)' : '') + '...',
                recording: 'Recording the voices: line ' + (p.done + 1) + ' of ' + p.total + '. Keep this tab open and the computer quiet.',
                speech: 'Speech: line ' + (p.done + 1) + ' of ' + p.total, music: 'Music', pictures: 'Pictures (' + pct + '%)', packing: 'Packing the file', done: 'Done' }[p.stage];
    bar.value = { voices: 5, recording: 5 + pct * 0.3, speech: 10 + pct * 0.2, music: 32, pictures: 35 + pct * 0.6, packing: 97, done: 100 }[p.stage] || bar.value;
    if (say) text(st, say);
  }
  function mp4End() { mp4.busy = false; mp4.abort = null; $('mp4cancel').hidden = true; $('mp4go').disabled = false; document.querySelectorAll('input[name=mp4src]').forEach(function (r) { r.disabled = false; }); }
  $('mp4btn').onclick = function () { var p = $('mp4panel'); p.hidden = !p.hidden; if (!p.hidden) mp4Check(); };
  document.querySelectorAll('input[name=mp4src]').forEach(function (r) { r.onchange = mp4Check; });
  $('mp4switch').onclick = function () { var to = $('mp4switch').getAttribute('data-to'); document.querySelector('input[name=mp4src][value=' + to + ']').checked = true; mp4Check(); };
  $('mp4cancel').onclick = function () { if (mp4.abort) mp4.abort.abort(); };
  $('mp4go').onclick = function () {
    var M = mp4.mod, lim = mp4.lim, v = cur();
    if (mp4.busy || !M || !lim || !lim.ok || !v) return;
    mp4.busy = true; mp4.abort = new AbortController(); mp4Say(''); text($('mp4state'), '');
    $('mp4go').disabled = true; $('mp4cancel').hidden = false; $('mp4bar').value = 0;
    document.querySelectorAll('input[name=mp4src]').forEach(function (r) { r.disabled = true; });
    var xml = v.xml, sig = mp4.abort.signal, opts = { badge: BADGE, note: v.kind === 'C' ? 'Imported file' : A.AI_NOTE, scale: lim.scale, audioCodec: lim.audioCodec, signal: sig, onProgress: mp4Progress,
      credits: lim.source === 'library' ? 'Voices: Kokoro-7M-Distill, Kokoro-82M and Nabra-7M-Distill (Apache-2.0)' : 'Voices: this computer\'s',
      onEstimate: function (e) { if (e.seconds > 120) text($('mp4est'), M.SAY.slow(Math.round(e.seconds / 60))); } };
    var speech = lim.source === 'computer'
      ? M.recordComputerVoices(xml, { speakers: (v.meta && v.meta.speakers && v.meta.speakers.length) ? v.meta.speakers : null, signal: sig, onProgress: mp4Progress, onWarn: function (s) { mp4Say(s); } })
        .then(function (r) { var quiet = r.lines.filter(function (x) { return !x.ok; }); if (quiet.length) mp4Say(quiet.length + ' line(s) were recorded quietly; the video is made anyway.'); return r.speech; })
      : Promise.resolve(null);
    speech.then(function (sp) { if (sp) opts.speech = sp; return M.make(xml, opts); }).then(function (res) {
      M.save(res);
      v.speechMs = res.speechMs || null;              // the script's times now follow this MP4 (G29)
      if (!$('scriptpanel').hidden) { lastScript = A.extractScript(v.xml, { ask: v.ask, speechMs: v.speechMs }); renderScript(lastScript); }
      text($('mp4state'), 'Saved: ' + res.filename + ' (' + (res.bytes.length / 1e6).toFixed(1) + ' MB, ' + Math.round(res.durationMs / 1000) + ' s).');
      mp4Say(lim.limits.filter(function (x) { return x.code === 'aac'; }).length ? M.SAY.aac : '', 'good');
    }).catch(function (e) {
      $('mp4bar').hidden = true;
      if (e && e.name === 'AbortError') text($('mp4state'), 'Cancelled.');
      else if (e && e.name === 'NotAllowedError') { text($('mp4state'), ''); mp4Say('Sharing was not allowed, so the voices could not be recorded. Press "Make the video" to try again, or use the downloaded voices.'); }
      else if (e && e.sentence) { text($('mp4state'), ''); mp4Say(e.sentence, 'bad'); }
      else { text($('mp4state'), ''); mp4Say('Sorry - the video could not be made: ' + String(e && e.message || e), 'bad'); }
    }).then(mp4End);
  };

  if (window.speechSynthesis) speechSynthesis.onvoiceschanged = function () {};
  keyUi(); modeUi(); histUi();
  if (GALLERY && GALLERY.length) { $('gallerycard').hidden = false; }
  // kept for the live checks and the old harnesses (A.page.present / playAnswer)
  A.page.present = function (res) { sess = { versions: [], vi: 0, question: res.question || '', chain: [] }; pushVersion(versionOf(res, 'made', '')); return showVersion(0); };
  A.page.playAnswer = function (res) { return playVersion(versionOf(res, 'made', '')); };
})();
