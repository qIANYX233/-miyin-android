/* ═══════════════════════════════════════════════════════════
   ASMR300 客户端  ·  前端逻辑
   ═══════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const HAS_NATIVE = typeof Fish !== 'undefined' && !!Fish.request;
  const $$ESC = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const MIRRORS = [
    { name: 'asmr-300', api: 'https://api.asmr-300.com' },
    { name: 'asmr-200', api: 'https://api.asmr-200.com' },
    { name: 'asmr.one', api: 'https://api.asmr.one' }
  ];

  /* ────────── 存储 ────────── */
  function prefs(k, d) {
    try { return HAS_NATIVE ? Fish.prefsGet(k, d) : (localStorage.getItem(k) ?? d); } catch (e) { return d; }
  }
  function setPref(k, v) {
    try { HAS_NATIVE ? Fish.prefsSet(k, String(v)) : localStorage.setItem(k, String(v)); } catch (e) { }
  }
  function jparse(s, d) { try { return JSON.parse(s); } catch (e) { return d; } }

  let API = prefs('api', MIRRORS[0].api);
  let TOKEN = prefs('token', '');
  let USER = jparse(prefs('user', 'null'), null);
  let QUALITY = prefs('quality', 'high'); // high | low
  let SLEEP_EXIT = prefs('sleep_exit', '0') === '1';
  let sleepMinutes = 0;
  let SAFE_PLAY = prefs('safe_play', '1') === '1';
  let CACHE_ON = prefs('cache_on', '0') === '1';
  let PHONE_PAUSE = prefs('phone_pause', '1') === '1';
  const cachePending = new Set();

  function cacheExtOf(t) {
    const m = String(t && (t.raw || t.dlUrl || t.url) || '').match(/\.([a-z0-9]{2,5})(?:\?|$)/i);
    return m ? m[1].toLowerCase() : 'mp3';
  }
  /** 本地文件路径（下载目录里的同名文件） */
  function localPathOf(t) {
    if (!HAS_NATIVE || typeof Fish.localFile !== 'function') return '';
    if (!t || !t.workId || !t.workTitle) return '';
    try {
      const folder = workFolder(t.workTitle);
      const name = String(t.title || '').replace(/[\\/:*?"<>|]/g, '_') + '.' + cacheExtOf(t);
      return Fish.localFile(folder, name) || '';
    } catch (e) { return ''; }
  }
  function cacheLookup(t) {
    if (!CACHE_ON) return '';
    return localPathOf(t);
  }
  /** 播放即下载：直接落到下载目录，和手动下载合并 */
  function cacheTouch(t) {
    if (!CACHE_ON || !HAS_NATIVE || typeof Fish.download !== 'function') return;
    if (!t || !t.workId || !t.workTitle) return;
    if (localPathOf(t)) return;
    const key = String(t.hash || t.title || '');
    if (!key || cachePending.has(key)) return;
    cachePending.add(key);
    try {
      const folder = workFolder(t.workTitle);
      const name = String(t.title || '').replace(/[\\/:*?"<>|]/g, '_') + '.' + cacheExtOf(t);
      Fish.download('ac' + (++seq), t.dlUrl || t.url, folder + '/' + name);
    } catch (e) { }
  }
  let abA = 0, abB = 0;
  let sleepDeadline = 0;

  /* ────────── 主题 ────────── */
  let THEME = prefs('theme', 'auto'); // dark | light | pink | auto
  const THEME_NAMES = { auto: '跟随系统', dark: '黑色', light: '白色', pink: '粉色' };
  function resolveTheme() {
    if (THEME !== 'auto') return THEME;
    try {
      return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    } catch (e) { return 'dark'; }
  }
  function applyTheme() {
    const t = resolveTheme();
    const cls = document.body.className.replace(/\btheme-\w+/g, '').trim();
    document.body.className = (cls + ' theme-' + t).trim();
    const meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.content = t === 'light' ? '#f6f7fb' : (t === 'pink' ? '#160d13' : '#0e0f13');
    if (HAS_NATIVE && typeof Fish.setLightStatusBar === 'function') {
      try { Fish.setLightStatusBar(t === 'light'); } catch (e) { }
    }
  }
  try {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => { if (THEME === 'auto') applyTheme(); };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
  } catch (e) { }

  /* ────────── 播放进度记忆 ────────── */
  let PROGRESS_ON = prefs('progress_on', '1') === '1';
  const progressMap = jparse(prefs('progress_map', '{}'), {});
  let progressTimer = 0;
  let lastFlush = 0;

  function flushProgress() {
    try { setPref('progress_map', JSON.stringify(progressMap)); } catch (e) { }
    lastFlush = Date.now();
  }
  function rememberProgress() {
    if (!PROGRESS_ON) return;
    const t = queue[qi];
    if (!t || !t.workId) return;
    if (!audio.duration || audio.duration < 5) return;
    const key = String(t.workId);
    progressMap[key] = {
      hash: t.hash || '',
      title: t.title || '',
      pos: Math.max(0, audio.currentTime || 0),
      dur: audio.duration || 0,
      t: Date.now(),
      workTitle: t.workTitle || '',
      cover: t.cover || ''
    };
    // 至少每 3 秒落一次盘，播放间隙再补一次
    if (Date.now() - lastFlush > 3000) {
      clearTimeout(progressTimer);
      flushProgress();
    } else {
      clearTimeout(progressTimer);
      progressTimer = setTimeout(flushProgress, 800);
    }
  }
  function getProgress(workId) {
    if (!PROGRESS_ON) return null;
    return progressMap[String(workId)] || null;
  }
  function clearAllProgress() {
    Object.keys(progressMap).forEach(k => delete progressMap[k]);
    flushProgress();
  }
  function clearOneProgress(workId) {
    delete progressMap[String(workId)];
    flushProgress();
  }

  /* ────────── 字幕引擎 ────────── */
  let SUB_AUTO = prefs('sub_auto', '1') === '1';
  const SUB_EXT = ['.vtt', '.srt', '.lrc', '.ass', '.ssa', '.sbv', '.sub', '.ttml', '.dfxp', '.json', '.txt', '.csv'];
  const subState = {
    map: {},
    cur: null,
    cues: [],
    idx: -1,
    on: prefs('sub_on', '1') === '1',
    size: Number(prefs('sub_size', '16')) || 16,
    h: Number(prefs('sub_h', '0')) || 0,
    offset: Number(prefs('sub_offset', '0')) || 0,
    overlay: prefs('sub_overlay', '0') === '1',
    pos: jparse(prefs('sub_pos', 'null'), null)
  };

  function baseName(s) { return String(s || '').replace(/\.[^.]+$/, '').trim(); }

  /** 去掉所有连续的媒体/字幕扩展名，如 "xxx.wav.vtt" -> "xxx" */
  const MEDIA_EXT_RE = /\.(wav|mp3|m4a|flac|ogg|opus|aac|wma|vtt|srt|lrc|ass|ssa|sbv|sub|ttml|dfxp|json|txt|csv|mp4|mkv|mp3)$/i;
  function subKeyOf(s) {
    let x = String(s || '').trim();
    let guard = 0;
    while (guard++ < 5 && MEDIA_EXT_RE.test(x)) x = x.replace(MEDIA_EXT_RE, '');
    return x;
  }

  /** 语言/版本后缀，如 xxx.zh-CN / xxx.chs / xxx.ja */
  const LANG_SUFFIX_RE = /[._\-\s]*(zh[-_]?cn|zh[-_]?tw|zh|chs|cht|cn|ja|jp|en|sc|tc|简中|繁中|中文|日语|英语|简体|繁体)$/i;

  function normKey(s) {
    let x = subKeyOf(s);
    x = x.replace(LANG_SUFFIX_RE, '');
    x = x.toLowerCase()
      .replace(/[\s\u3000]+/g, '')
      .replace(/[：:·・,，.。、\-_—–~～!！?？'"“”‘’()（）\[\]【】<>《》]/g, '');
    return x;
  }

  /** 提取序号：track01 / 01 / 第1話 之类 */
  function numKey(s) {
    const x = subKeyOf(s).toLowerCase();
    const m = x.match(/(?:track|tr|chapter|ch|part|no|第)?[\s._\-]*0*(\d{1,3})(?![0-9])/);
    return m ? String(Number(m[1])) : '';
  }

  function subFilesFromTree(tree) {
    const out = [];
    const seen = new Set();
    (function walk(ns) {
      (ns || []).forEach(n => {
        if (n.type === 'folder') return walk(n.children);
        if (n.type !== 'text') return;
        const title = String(n.title || '');
        if (!SUB_EXT.some(e => title.toLowerCase().endsWith(e))) return;
        const ext = (title.match(/\.[^.]+$/) || [''])[0].toLowerCase();
        const key = subKeyOf(title).toLowerCase() + '|' + ext;
        if (seen.has(key)) return;
        seen.add(key);
        out.push({ title, url: n.mediaStreamUrl || n.mediaDownloadUrl, hash: n.hash });
      });
    })(tree);
    return out;
  }

  /** 有时间轴的格式优先于人肉台本 */
  const SUB_RANK = ['.vtt', '.srt', '.ass', '.ssa', '.ttml', '.dfxp', '.sbv', '.json', '.lrc', '.sub', '.csv', '.txt'];
  function subRank(s) {
    const t = String(s.title || '').toLowerCase();
    const i = SUB_RANK.findIndex(e => t.endsWith(e));
    return i < 0 ? 99 : i;
  }

  /** 多级匹配：时间轴格式优先 → 精确 → 规范化 → 包含 → 序号 → 唯一 */
  function matchSubtitle(list, track) {
    if (!list || !list.length) return null;
    const ranked = list.slice().sort((a, b) => subRank(a) - subRank(b));
    const tKey = subKeyOf(track.title).toLowerCase();
    const tNorm = normKey(track.title);
    const tNum = numKey(track.title);

    let hit = ranked.find(s => subKeyOf(s.title).toLowerCase() === tKey);
    if (hit) return hit;

    hit = ranked.find(s => normKey(s.title) === tNorm);
    if (hit) return hit;

    const cands = ranked.filter(s => {
      const k = normKey(s.title);
      return k && tNorm && (k.includes(tNorm) || tNorm.includes(k));
    });
    if (cands.length) {
      cands.sort((a, b) => (subRank(a) - subRank(b)) || (normKey(a.title).length - normKey(b.title).length));
      return cands[0];
    }

    if (tNum) {
      const byNum = ranked.filter(s => numKey(s.title) === tNum);
      if (byNum.length) return byNum[0];
    }

    if (ranked.length === 1) return ranked[0];
    return null;
  }

  async function loadSubList(workId) {
    if (subState.map[workId]) return subState.map[workId];
    try {
      const tree = await api('GET', `/api/tracks/${workId}`);
      subState.map[workId] = subFilesFromTree(tree);
    } catch (e) { subState.map[workId] = []; }
    return subState.map[workId];
  }

  function parseTimedText(t) {
    const cues = [];
    const blocks = t.split(/\n{2,}/);
    for (const b of blocks) {
      const lines = b.split('\n').filter(l => l.trim() && !/^WEBVTT/i.test(l));
      if (!lines.length) continue;
      const ti = lines.findIndex(l => l.includes('-->'));
      if (ti < 0) continue;
      const m = lines[ti].match(/(\d{1,2}):(\d{2}):(\d{2})[.,](\d{1,3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[.,](\d{1,3})/);
      if (!m) continue;
      const st = (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4]) / 1000;
      const en = (+m[5]) * 3600 + (+m[6]) * 60 + (+m[7]) + (+m[8]) / 1000;
      const txt = lines.slice(ti + 1).join('\n').trim();
      if (txt) cues.push({ st, en, text: txt });
    }
    cues.sort((a, b) => a.st - b.st);
    return cues;
  }

  function parseLrcText(t) {
    const arr = [];
    t.split(/\r?\n/).forEach(line => {
      const tags = line.match(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g);
      if (!tags) return;
      const txt = line.replace(/\[[^\]]*\]/g, '').trim();
      if (!txt) return;
      tags.forEach(tag => {
        const m = tag.match(/\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/);
        if (!m) return;
        const st = (+m[1]) * 60 + parseFloat(String(m[2]).replace(':', '.'));
        arr.push({ st, en: 0, text: txt });
      });
    });
    arr.sort((a, b) => a.st - b.st);
    arr.forEach((c, i) => { c.en = i + 1 < arr.length ? arr[i + 1].st : c.st + 6; });
    return arr;
  }

  function parseAssText(t) {
    const cues = [];
    const ts = s => {
      const m = String(s).trim().match(/(\d+):(\d{2}):(\d{2})[.:](\d{1,2})/);
      return m ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4]) / 100 : 0;
    };
    t.split('\n').forEach(line => {
      if (!/^Dialogue:/i.test(line)) return;
      const parts = line.split(',');
      if (parts.length < 10) return;
      const st = ts(parts[1]), en = ts(parts[2]);
      const txt = parts.slice(9).join(',').replace(/\{[^}]*\}/g, '').replace(/\\N/gi, '\n').trim();
      if (txt) cues.push({ st, en, text: txt });
    });
    return cues.sort((a, b) => a.st - b.st);
  }

  function parseSbvText(t) {
    const cues = [];
    t.split(/\n{2,}/).forEach(block => {
      const lines = block.split('\n').filter(l => l.trim());
      if (!lines.length) return;
      const m = lines[0].match(/(\d{1,2}):(\d{2}):(\d{2})[.,](\d{1,3})\s*,\s*(\d{1,2}):(\d{2}):(\d{2})[.,](\d{1,3})/);
      if (!m) return;
      const st = (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4]) / 1000;
      const en = (+m[5]) * 3600 + (+m[6]) * 60 + (+m[7]) + (+m[8]) / 1000;
      const txt = lines.slice(1).join('\n').trim();
      if (txt) cues.push({ st, en, text: txt });
    });
    return cues.sort((a, b) => a.st - b.st);
  }

  function ttmlTime(s) {
    const str = String(s).trim();
    const m = str.match(/(\d+):(\d{2}):(\d{2})(?:[.,](\d+))?/);
    if (m) return (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + (m[4] ? parseFloat('0.' + m[4]) : 0);
    const m2 = str.match(/^(\d+(?:\.\d+)?)(h|m|s|ms|f|t)?$/);
    if (m2) {
      const v = parseFloat(m2[1]);
      switch ((m2[2] || 's').toLowerCase()) {
        case 'h': return v * 3600;
        case 'm': return v * 60;
        case 'ms': return v / 1000;
        default: return v;
      }
    }
    return 0;
  }

  function parseTtmlText(t) {
    const cues = [];
    const re = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
    let m;
    while ((m = re.exec(t))) {
      const attrs = m[1];
      const bm = attrs.match(/\b(?:begin|start)\s*=\s*"([^"]*)"/i);
      const em = attrs.match(/\b(?:end|stop)\s*=\s*"([^"]*)"/i);
      const dm = attrs.match(/\bdur\s*=\s*"([^"]*)"/i);
      if (!bm) continue;
      const st = ttmlTime(bm[1]);
      let en = em ? ttmlTime(em[1]) : 0;
      if (!en && dm) en = st + ttmlTime(dm[1]);
      if (!en) en = st + 4;
      const txt = m[2].replace(/<[^>]*>/g, '')
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
        .replace(/&nbsp;/g, ' ').replace(/&#x?[0-9a-f]+;/gi, '')
        .trim();
      if (txt) cues.push({ st, en, text: txt });
    }
    return cues.sort((a, b) => a.st - b.st);
  }

  function parseJsonSub(t) {
    let j;
    try { j = JSON.parse(t); } catch (e) { return []; }
    let arr = j;
    if (!Array.isArray(arr)) {
      arr = j.cues || j.subtitles || j.segments || j.lines || j.body || j.data || [];
    }
    if (!Array.isArray(arr)) return [];
    const cues = [];
    arr.forEach(x => {
      if (!x || typeof x !== 'object') return;
      let st = Number(x.start ?? x.startTime ?? x.from ?? x.begin ?? x.t ?? x.time ?? x.s ?? NaN);
      let en = Number(x.end ?? x.endTime ?? x.to ?? x.finish ?? x.e ?? NaN);
      const text = x.text ?? x.content ?? x.caption ?? x.line ?? x.value ?? x.translation ?? '';
      if (!isFinite(st) || !text) return;
      if (st > 100000) st = st / 1000;      // 毫秒
      if (!isFinite(en)) en = st + 3;
      if (en > 100000) en = en / 1000;
      cues.push({ st, en, text: String(text) });
    });
    return cues.sort((a, b) => a.st - b.st);
  }

  /** 没有时间轴的纯文本：按固定节奏滚动，至少能看见 */
  function parsePlainLines(t) {
    const lines = t.split(/\n+/)
      .map(l => l.replace(/^[-*•\s]+/, '').trim())
      .filter(l => l && !/^[\d\s.:,\-]+$/.test(l));
    const per = 4;
    return lines.map((line, i) => ({ st: i * per, en: (i + 1) * per, text: line, rough: true }));
  }

  function parseSubtitle(text) {
    const t = String(text || '').replace(/\r/g, '').replace(/^\uFEFF/, '');
    if (!t.trim()) return [];
    let cues = [];

    // 1) WebVTT / SRT
    if (t.includes('-->')) return parseTimedText(t);
    // 2) TTML / DFXP
    if (/<tt[\s>]/i.test(t) || /<p\b[^>]*\b(begin|start)=/i.test(t)) {
      cues = parseTtmlText(t);
      if (cues.length) return cues;
    }
    // 3) ASS / SSA
    if (/^Dialogue:/im.test(t) || /\[Script Info\]/i.test(t)) {
      cues = parseAssText(t);
      if (cues.length) return cues;
    }
    // 4) JSON
    const trimmed = t.trim();
    if (/^[\[{]/.test(trimmed)) {
      cues = parseJsonSub(t);
      if (cues.length) return cues;
    }
    // 5) SBV（时间行用逗号分隔）
    if (/\d{1,2}:\d{2}:\d{2}[.,]\d{1,3}\s*,\s*\d{1,2}:\d{2}:\d{2}/.test(t)) {
      cues = parseSbvText(t);
      if (cues.length) return cues;
    }
    // 6) LRC
    if (/\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/.test(t)) {
      cues = parseLrcText(t);
      if (cues.length) return cues;
    }
    // 7) 兜底：当纯文本逐行滚动
    return parsePlainLines(t);
  }

  async function loadSubContent(sub) {
    const headers = {};
    if (TOKEN) headers['Authorization'] = 'Bearer ' + TOKEN;
    const r = await net('GET', sub.url, null, headers);
    if ((r.__status ?? 200) >= 400) throw new Error('HTTP ' + r.__status);
    const cues = parseSubtitle(r.body || '');
    subState.cur = sub;
    subState.cues = cues;
    subState.idx = -2;
    renderSub();
    return cues.length;
  }

  function renderSub() {
    const el = $('#subLayer');
    if (!el) return;
    const t = queue[qi];
    const usable = subState.on && subState.cur && subState.cues.length && t;
    if (!usable) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    el.style.fontSize = subState.size + 'px';
    el.style.minHeight = subState.h > 0 ? subState.h + 'px' : '';
    const now = (audio.currentTime || 0) - subState.offset;
    let idx = -1;
    for (let k = 0; k < subState.cues.length; k++) {
      const c = subState.cues[k];
      if (now >= c.st && now < c.en) { idx = k; break; }
      if (c.st > now) break;
    }
    if (idx === subState.idx) return;
    subState.idx = idx;
    if (idx >= 0) {
      el.textContent = subState.cues[idx].text;
      el.classList.remove('empty');
      setMiniSub(subState.cues[idx].text);
    } else {
      el.classList.add('empty');
      setMiniSub(null);
    }
    if (lyricOpen()) syncLyric(idx);
    pushOverlay(idx >= 0 ? subState.cues[idx].text : '');
  }

  function setMiniSub(text) {
    const el = $('#miniSub');
    if (!el) return;
    if (text) {
      el.textContent = String(text).replace(/\n/g, ' ');
      el.classList.add('sub-live');
    } else {
      const t = queue[qi];
      el.textContent = (t && t.workTitle) || '';
      el.classList.remove('sub-live');
    }
  }

  /* ── 歌词视图 ── */
  function lyricOpen() { return !$('#lyricView').classList.contains('hidden'); }
  function openLyric() {
    const t = queue[qi];
    if (!t) return toast('还没开始听呐 (´･_･`)');
    if (!subState.cues.length) return toast('这段没字幕 (´-ω-`)');
    $('#lyricView').classList.remove('hidden');
    document.body.classList.add('lyric-on');
    const bg = $('#lyricBg');
    if (bg) {
      bg.src = t.cover || (t.workId ? ('https://api.asmr-300.com/api/cover/' + t.workId + '.jpg?type=main') : '');
      bg.onerror = () => { bg.style.visibility = 'hidden'; };
    }
    const ti = $('#lyricTitle');
    if (ti) ti.textContent = t.title || '歌词';
    renderLyric();
    syncLyric(subState.idx, true);
    setTimeout(() => syncLyric(subState.idx, true), 80);
  }
  function renderLyric() {
    const box = $('#lyricList');
    if (!box) return;
    box.innerHTML = subState.cues.map((c, i) =>
      `<div class="lyric-line" data-i="${i}" data-text="${$$ESC(c.text)}">${$$ESC(c.text)}</div>`).join('');
    box.onclick = e => {
      const el = e.target.closest('[data-i]');
      if (!el) return;
      const c = subState.cues[Number(el.dataset.i)];
      if (!c) return;
      audio.currentTime = Math.max(0, c.st + subState.offset);
      audio.play().catch(() => { });
      subState.idx = -2;
      renderSub();
    };
  }
  /** 当前行按播放进度做渐变填充（卡拉OK效果） */
  function paintLyricProgress() {
    const box = $('#lyricList');
    if (!box) return;
    const cur = box.querySelector('.lyric-line.on');
    if (!cur) return;
    const i = Number(cur.dataset.i);
    const c = subState.cues[i];
    if (!c || !(c.en > c.st)) { cur.style.setProperty('--k', '100%'); return; }
    const p = Math.max(0, Math.min(1, (audio.currentTime - c.st) / (c.en - c.st)));
    cur.style.setProperty('--k', (p * 100).toFixed(1) + '%');
  }

  function syncLyric(idx, force) {
    const box = $('#lyricList');
    if (!box) return;
    const lines = box.querySelectorAll('.lyric-line');
    if (!lines.length) return;
    if (force || syncLyric._last !== idx) {
      syncLyric._last = idx;
      lines.forEach((el, i) => el.classList.toggle('on', i === idx));
    }
    if (idx >= 0 && lines[idx]) {
      if (!syncLyric._scrolling || force) {
        syncLyric._scrolling = true;
        lines[idx].scrollIntoView({ block: 'center', behavior: 'smooth' });
        setTimeout(() => { syncLyric._scrolling = false; }, 450);
      }
    }
  }
  function closeLyric() {
    $('#lyricView').classList.add('hidden');
    document.body.classList.remove('lyric-on');
  }

  function toggleSubLayer() {
    subState.on = !subState.on;
    setPref('sub_on', subState.on ? '1' : '0');
    if (!subState.on) { const el = $('#subLayer'); if (el) el.classList.add('hidden'); }
    else renderSub();
    toast(subState.on ? '字幕已开启' : '字幕已关闭');
  }

  /** 音量渐降到 0 再暂停，避免睡眠时被突然打断 */
  function fadeOutAndStop(sec) {
    clearInterval(window._fadeIv);
    const base = audio.volume;
    const t0 = Date.now();
    const total = Math.max(1, sec) * 1000;
    window._fadeIv = setInterval(() => {
      const p = Math.min(1, (Date.now() - t0) / total);
      try { audio.volume = Math.max(0, base * (1 - p)); } catch (e) { }
      if (p >= 1) {
        clearInterval(window._fadeIv);
        audio.pause();
        try { audio.volume = base; } catch (e) { }
        sleepMinutes = 0;
        toast('该睡觉啦 ( ˘ω˘ )');
        if (SLEEP_EXIT) setTimeout(() => { try { Fish.exitApp(); } catch (e) { } }, 1600);
      }
    }, 200);
  }

  function setSubSize(v) {
    subState.size = Math.max(11, Math.min(34, v));
    setPref('sub_size', subState.size);
    const el = $('#subLayer'); if (el) el.style.fontSize = subState.size + 'px';
    const f = $('#spFont'); if (f) f.textContent = subState.size;
    renderSub();
  }
  function setSubH(v) {
    subState.h = Math.max(0, Math.min(360, v));
    setPref('sub_h', subState.h);
    const el = $('#subLayer');
    if (el) el.style.minHeight = subState.h > 0 ? subState.h + 'px' : '';
    const s = $('#spH'); if (s) s.textContent = subState.h > 0 ? subState.h + 'px' : '自动';
    renderSub();
  }
  function pushOverlay(text) {
    if (!HAS_NATIVE || !subState.overlay) return;
    try { if (typeof Fish.overlayText === 'function') Fish.overlayText(text || ''); } catch (e) { }
  }
  async function toggleOverlay() {
    if (!HAS_NATIVE) return toast('只能在 App 里用哦 (´-ω-`)');
    if (subState.overlay) {
      subState.overlay = false;
      setPref('sub_overlay', '0');
      try { Fish.overlayHide(); } catch (e) { }
      toast('悬浮字幕关掉啦 (・ω・)');
      return;
    }
    let ok = false;
    try { ok = !!Fish.hasOverlayPerm(); } catch (e) { ok = false; }
    if (!ok) {
      toast('还差一个悬浮窗权限 (´･_･`)');
      try { Fish.requestOverlayPerm(); } catch (e) { }
      return;
    }
    subState.overlay = true;
    setPref('sub_overlay', '1');
    try { Fish.overlayShow(); } catch (e) { }
    pushOverlay(subState.idx >= 0 ? subState.cues[subState.idx].text : '');
    toast('悬浮字幕开好啦 (*´▽`*)');
  }
  function setSubOffset(v) {
    subState.offset = Math.round(v * 10) / 10;
    setPref('sub_offset', subState.offset);
    const o = $('#spOff'); if (o) o.textContent = (subState.offset > 0 ? '+' : '') + subState.offset.toFixed(1) + 's';
    subState.idx = -2;
    renderSub();
  }
  function setSubPos(x, y) {
    subState.pos = { x: Math.round(x), y: Math.round(y) };
    const el = $('#subLayer');
    if (el) { el.style.left = subState.pos.x + 'px'; el.style.bottom = subState.pos.y + 'px'; }
  }

  /* ────────── 桥 ────────── */
  const pend = new Map();
  let seq = 0;
  window.__fishCb = function (id, payload) {
    const p = pend.get(id); if (!p) return;
    pend.delete(id);
    const r = jparse(payload, null);
    if (!r) return p.reject(new Error('返回数据异常'));
    if (r.__error) return p.reject(new Error(r.__error));
    p.resolve(r);
  };
  const dlHandlers = new Map();
  window.__fishProgress = function (id, done, total) {
    const h = dlHandlers.get(id); if (h) h(done, total);
  };

  function net(method, url, body, hdrs) {
    if (HAS_NATIVE) {
      return new Promise((resolve, reject) => {
        const id = 'r' + (++seq);
        pend.set(id, { resolve, reject });
        try {
          Fish.request(id, method, url, body ? JSON.stringify(body) : '', JSON.stringify(hdrs || {}));
        } catch (e) { pend.delete(id); reject(e); }
        setTimeout(() => {
          if (pend.has(id)) { pend.delete(id); reject(new Error('请求超时')); }
        }, 45000);
      });
    }
    return fetch(url, {
      method, headers: Object.assign({}, hdrs, body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined
    }).then(async r => ({ __status: r.status, body: await r.text() }));
  }

  async function apiOnce(method, path, body) {
    const headers = {};
    if (TOKEN) headers['Authorization'] = 'Bearer ' + TOKEN;
    const url = /^https?:/.test(path) ? path : API + path;
    const r = await net(method, url, body, headers);
    const st = r.__status ?? r.status;
    const txt = r.body ?? '';
    if (st >= 400) {
      let msg = 'HTTP ' + st;
      const j = jparse(txt, null);
      if (j && j.error) msg = j.error;
      const err = new Error(msg); err.status = st; throw err;
    }
    return jparse(txt, txt);
  }

  /** 网络抖动自动重试 2 次，4xx 不重试 */
  async function api(method, path, body) {
    let lastErr = null;
    for (let i = 0; i < 3; i++) {
      try { return await apiOnce(method, path, body); }
      catch (e) {
        lastErr = e;
        if (e && e.status && e.status >= 400 && e.status < 500) throw e;
        if (i < 2) await new Promise(r => setTimeout(r, 350 * (i + 1)));
      }
    }
    throw lastErr;
  }

  /* ────────── 收藏夹 (playlist) ────────── */
  const markSet = new Set();
  const laterSet = new Set();
  let marksLoaded = false;

  async function loadMarks(force) {
    if (!TOKEN) { markSet.clear(); laterSet.clear(); marksLoaded = false; return; }
    if (marksLoaded && !force) return;
    try {
      const mid = await markPlaylistId();
      const d1 = await getPlaylistWorks(mid, 1, 100);
      markSet.clear();
      (d1.works || []).forEach(w => markSet.add(w.id));
    } catch (e) { }
    try {
      const lid = await laterPlaylistId();
      const d2 = await getPlaylistWorks(lid, 1, 100);
      laterSet.clear();
      (d2.works || []).forEach(w => laterSet.add(w.id));
    } catch (e) { }
    marksLoaded = true;
    console.log('marks loaded', markSet.size, laterSet.size);
    refreshAllCardActs();
  }

  const FAV_SVG = on => on
    ? '<svg viewBox="0 0 24 24" style="fill:currentColor;stroke:none"><path d="M12 20s-7.5-4.6-9.3-9A5.2 5.2 0 0 1 12 6.2 5.2 5.2 0 0 1 21.3 11c-1.8 4.4-9.3 9-9.3 9z"/></svg>'
    : '<svg viewBox="0 0 24 24"><path d="M12 20s-7.5-4.6-9.3-9A5.2 5.2 0 0 1 12 6.2 5.2 5.2 0 0 1 21.3 11c-1.8 4.4-9.3 9-9.3 9z"/></svg>';
  const LATER_SVG = on => on
    ? '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
    : '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>';

  function paintAct(btn, on, kind) {
    if (!btn) return;
    btn.classList.toggle('on', on);
    btn.innerHTML = kind === 'fav' ? FAV_SVG(on) : LATER_SVG(on);
  }
  function refreshCardActs(workId) {
    $$('[data-fav="' + workId + '"]').forEach(b => paintAct(b, markSet.has(workId), 'fav'));
    $$('[data-later="' + workId + '"]').forEach(b => paintAct(b, laterSet.has(workId), 'later'));
  }
  function refreshAllCardActs() {
    $$('[data-fav]').forEach(b => paintAct(b, markSet.has(Number(b.dataset.fav)), 'fav'));
    $$('[data-later]').forEach(b => paintAct(b, laterSet.has(Number(b.dataset.later)), 'later'));
  }

  const SYS_MARK = '__SYS_PLAYLIST_MARKED';
  const SYS_LIKE = '__SYS_PLAYLIST_LIKED';
  let plCache = null;
  let markIdCache = null;

  async function getPlaylists(force) {
    if (plCache && !force) return plCache;
    const d = await api('GET', '/api/playlist/get-playlists');
    const rank = n => n === SYS_MARK ? 0 : n === SYS_LIKE ? 1 : 2;
    plCache = (d.playlists || []).slice().sort((a, b) => rank(a.name) - rank(b.name));
    return plCache;
  }
  async function markPlaylistId() {
    if (markIdCache) return markIdCache;
    const pl = await api('GET', '/api/playlist/get-default-mark-target-playlist');
    markIdCache = pl.id;
    return markIdCache;
  }

  const LATER_NAME = '稍后再看';
  let laterIdCache = null;
  async function laterPlaylistId() {
    if (laterIdCache) return laterIdCache;
    const list = await getPlaylists(true);
    const found = list.find(p => p.name === LATER_NAME);
    if (found) { laterIdCache = found.id; return found.id; }
    const r = await api('POST', '/api/playlist/create-playlist',
      { name: LATER_NAME, privacy: 0, locale: '', description: '' });
    const id = r && (r.id || (r.playlist && r.playlist.id));
    if (!id) throw new Error('创建「' + LATER_NAME + '」失败');
    laterIdCache = id;
    plCache = null;
    return id;
  }
  function plName(pl) {
    if (pl.name === SYS_MARK) return '我的收藏';
    if (pl.name === SYS_LIKE) return '我喜欢的';
    return pl.name;
  }
  async function getPlaylistWorks(id, page, pageSize) {
    const d = await api('GET', `/api/playlist/get-playlist-works?id=${encodeURIComponent(id)}&page=${page || 1}&pageSize=${pageSize || 36}`);
    return { works: d.works || [], pagination: d.pagination || {} };
  }
  async function playlistStatus(workId) {
    if (!TOKEN) return { marked: false, list: [] };
    try {
      const arr = await api('GET', `/api/playlist/get-work-exist-status-in-my-playlists?workID=${workId}&pageSize=50`);
      const list = Array.isArray(arr) ? arr : (arr.playlists || []);
      const m = list.find(p => p.name === SYS_MARK);
      return { marked: !!(m && m.exist), list };
    } catch (e) { return { marked: false, list: [] }; }
  }
  async function setMarked(workId, on) {
    const id = await markPlaylistId();
    if (on) await api('POST', '/api/playlist/add-works-to-playlist', { id, works: [workId] });
    else await api('POST', '/api/playlist/remove-works-from-playlist', { id, works: [workId] });
    plCache = null;
  }

  /* ────────── 小工具 ────────── */
  function toast(msg, ms) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('show'), ms || 1900);
  }
  function fmtDur(s) {
    s = Math.max(0, Math.floor(s || 0));
    const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}`
      : `${m}:${String(x).padStart(2, '0')}`;
  }
  function fmtSize(b) {
    b = b || 0;
    if (b > 1073741824) return (b / 1073741824).toFixed(2) + 'G';
    if (b > 1048576) return (b / 1048576).toFixed(1) + 'M';
    if (b > 1024) return (b / 1024).toFixed(0) + 'K';
    return b + 'B';
  }
  function fmtNum(n) {
    n = n || 0;
    if (n >= 10000) return (n / 10000).toFixed(1) + '万';
    if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
    return String(n);
  }
  function coverOf(w) {
    if (!w) return '';
    return w.mainCoverUrl || w.samCoverUrl || w.thumbnailCoverUrl || '';
  }
  /** 列表用的中等尺寸封面（240x180），比 sam(100x100) 清楚一截 */
  function coverSmall(w) {
    const u = w && (w.mainCoverUrl || w.samCoverUrl || w.thumbnailCoverUrl);
    if (!u) return '';
    if (/[?&]type=/.test(u)) return u.replace(/([?&])type=[^&]*/, '$1type=240x240');
    return u;
  }
  function tagsOf(w, n) {
    const list = (w && w.tags) || [];
    const arr = (n && n > 0) ? list.slice(0, n) : list;
    return arr.map(t => `<span class="tg">${$$ESC(t.name)}</span>`).join('');
  }
  const PH = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="160"><rect width="120" height="160" fill="#20242f"/><circle cx="60" cy="72" r="20" fill="#2c3140"/><path d="M30 120c8-18 52-18 60 0" stroke="#2c3140" stroke-width="9" fill="none" stroke-linecap="round"/></svg>');

  function imgHTML(src, cls) {
    return `<img src="${$$ESC(src || PH)}" ${cls ? `class="${cls}"` : ''} loading="lazy" decoding="async"
      onload="this.classList.add('loaded')" onerror="this.onerror=null;this.src='${PH}';this.classList.add('loaded')">`;
  }

  /* ── 布局偏好：card2 / card3 / list ── */
  let LAYOUT = prefs('layout', 'card2');
  const LAYOUT_NAMES = { card2: '卡片 · 两列', card3: '卡片 · 三列', list: '单列列表' };

  function cardHTML(w, cols) {
    const cov = coverSmall(w);
    return `<article class="card" data-id="${w.id}">
      <div class="cov">${imgHTML(cov)}
        ${w.nsfw ? '<span class="badge">R18</span>' : ''}
        ${w.has_subtitle ? '<span class="submark">字幕</span>' : ''}
        ${w.duration ? `<span class="dur">${fmtDur(w.duration)}</span>` : ''}
        <div class="card-acts">
          <button class="card-act ${markSet.has(w.id) ? 'on' : ''}" data-fav="${w.id}" aria-label="收藏">${FAV_SVG(markSet.has(w.id))}</button>
          <button class="card-act ${laterSet.has(w.id) ? 'on' : ''}" data-later="${w.id}" aria-label="稍后再看">${LATER_SVG(laterSet.has(w.id))}</button>
        </div>
      </div>
      <div class="meta">
        <div class="t">${$$ESC(w.title)}</div>
        <div class="tags-mini">${tagsOf(w, 0)}</div>
      </div>
    </article>`;
  }

  function listRowHTML(w) {
    return `<div class="vrow" data-id="${w.id}">
      <div class="v-cover">${imgHTML(coverSmall(w))}
        ${w.has_subtitle ? '<span class="submark">字</span>' : ''}
      </div>
      <div class="v-body">
        <div class="v-title">${$$ESC(w.title)}</div>
        <div class="v-tags">${tagsOf(w, 0)}</div>
        <div class="v-meta">
          ${w.rate_average_2dp ? `<span class="rate">★${Number(w.rate_average_2dp).toFixed(1)}</span>` : ''}
          ${w.duration ? `<span>${fmtDur(w.duration)}</span>` : ''}
        </div>
      </div>
    </div>`;
  }

  function feedHTML(items) {
    if (LAYOUT === 'list') {
      return `<div class="vlist">${items.map(listRowHTML).join('')}</div>`;
    }
    const cols = LAYOUT === 'card3' ? 3 : 2;
    return `<div class="grid" data-cols="${cols}">${items.map(w => cardHTML(w, cols)).join('')}</div>`;
  }

  function bindFeedClicks(container) {
    if (!container) return;
    container.onclick = e => {
      const fav = e.target.closest('[data-fav]');
      if (fav) { e.stopPropagation(); quickAdd(Number(fav.dataset.fav), 'fav'); return; }
      const later = e.target.closest('[data-later]');
      if (later) { e.stopPropagation(); quickAdd(Number(later.dataset.later), 'later'); return; }
      const el = e.target.closest('[data-id]');
      if (el) openWork(Number(el.dataset.id));
    };
  }

  async function quickAdd(workId, kind) {
    if (!TOKEN) { openLogin(); return; }
    try {
      if (kind === 'fav') {
        const id = await markPlaylistId();
        await api('POST', '/api/playlist/add-works-to-playlist', { id, works: [workId] });
        plCache = null;
        markSet.add(workId);
        refreshCardActs(workId);
        toast('收藏好啦 (*´▽`*)');
      } else {
        const id = await laterPlaylistId();
        await api('POST', '/api/playlist/add-works-to-playlist', { id, works: [workId] });
        plCache = null;
        laterSet.add(workId);
        refreshCardActs(workId);
        toast('记小本本上啦 ٩(๑❛ᴗ❛๑)۶');
      }
    } catch (e) { toast('操作失败了 (｡•́︿•̀｡) ' + e.message); }
  }

  /* ────────── 导航栈 ────────── */
  const nav = {
    stack: [{ view: 'home' }],
    get cur() { return this.stack[this.stack.length - 1]; },
    push(v) { this.stack.push(v); render(); },
    replace(v) { this.stack[this.stack.length - 1] = v; render(); },
    back() {
      if (lyricOpen()) { closeLyric(); return true; }
      if (playerOpen()) { closePlayer(); return true; }
      if ($$('.sheet:not(.hidden)').length) { closeSheets(); return true; }
      if (this.stack.length > 1) { this.stack.pop(); render(); return true; }
      return false;
    }
  };
  window.__fishBack = function () { return nav.back() ? 'true' : 'false'; };

  /* ══════════════════════════════════════════════════════════
     渲染入口
     ══════════════════════════════════════════════════════════ */
  const view = $('#view');
  let renderToken = 0;

  function render() {
    const cur = nav.cur;
    renderToken++;
    view.scrollTop = 0;
    window.scrollTo(0, 0);
    updateTopbar(cur);
    updateFab();
    if (cur.view === 'home') viewHome(cur);
    else if (cur.view === 'search') viewSearch(cur);
    else if (cur.view === 'detail') viewDetail(cur);
    else if (cur.view === 'library') viewLibrary(cur);
    else if (cur.view === 'playlist') viewPlaylist(cur);
    else if (cur.view === 'downloads') viewDownloads(cur);
    else if (cur.view === 'history') viewHistory(cur);
    else if (cur.view === 'prefs') viewPrefs(cur);
    else if (cur.view === 'dlwork') viewDlWork(cur);
    else if (cur.view === 'settings') viewSettings(cur);
    else if (cur.view === 'daily') viewDaily(cur);

    view.classList.remove('view-enter');
    void view.offsetWidth;
    view.classList.add('view-enter');
  }

  function updateFab() {
    const fab = $('#subFab');
    if (!fab) return;
    const v = nav.cur.view;
    const show = (v === 'home' || v === 'search');
    fab.classList.toggle('hidden', !show);
    const on = v === 'home' ? homeState.subtitle : searchState.subtitle;
    fab.classList.toggle('on', !!on);
  }

  $('#subFab').onclick = () => {
    const v = nav.cur.view;
    if (v === 'home') {
      homeState.subtitle = homeState.subtitle ? 0 : 1;
      setPref('home_sub', homeState.subtitle);
      resetHome();
      const box = $('#feedBox'); if (box) box.innerHTML = '';
      const m = $('#feedMore'); if (m) m.textContent = '';
      window.scrollTo(0, 0);
      loadHome(true);
      toast(homeState.subtitle ? '只看有字幕的作品' : '显示全部作品');
    } else if (v === 'search') {
      searchState.subtitle = searchState.subtitle ? 0 : 1;
      if (searchState.kw) {
        searchState.page = 1; searchState.items = []; searchState.hasMore = true;
        doSearch(true);
      }
      toast(searchState.subtitle ? '只看有字幕的作品' : '显示全部作品');
    }
    updateFab();
  };

  function updateTopbar(cur) {
    const back = $('#btnBack');
    const isRootTab = ['home', 'search', 'library', 'downloads', 'settings'].includes(cur.view);
    back.classList.toggle('hidden', isRootTab && nav.stack.length === 1);
    const titles = { home: '绵音', search: '搜索', library: '我的收藏', downloads: '下载管理', settings: '我的', detail: '作品详情', playlist: '收藏夹', dlwork: '下载详情', history: '播放记录', prefs: '设置' };
    $('#tbTitle').textContent = cur.title || titles[cur.view] || '绵音';
    $('#btnTopSearch').classList.toggle('hidden', cur.view !== 'home' && cur.view !== 'library');
    $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === cur.view));
  }

  /* ══════════════════════════════════════════════════════════
     首页
     ══════════════════════════════════════════════════════════ */
  const ORDERS = [
    { k: 'create_date', n: '最新收录' },
    { k: 'dl_count', n: '最热下载' },
    { k: 'rate_average_2dp', n: '评分最高' },
    { k: 'release', n: '最新发售' },
    { k: 'betterRandom', n: '随便逛逛' }
  ];
  let homeState = { order: 'create_date', subtitle: Number(prefs('home_sub', '0')), tags: [], page: 1, items: [], loading: false, end: false };

  function resetHome() {
    homeState = { order: homeState.order, subtitle: homeState.subtitle, tags: homeState.tags, page: 1, items: [], loading: false, end: false };
  }

  function viewHome(cur) {
    const st = homeState;
    view.innerHTML = `
      <div class="home-head">
        <div class="chips" id="orderChips">
          ${ORDERS.map(o => `<button class="chip ${st.order === o.k ? 'on' : ''}" data-order="${o.k}">${o.n}</button>`).join('')}
        </div>
        <div class="tagbar" id="tagBar"></div>
      </div>
      <div id="feedBox">${st.items.length ? feedHTML(st.items) : ''}</div>
      <div class="loadmore" id="feedMore">${st.items.length ? '上拉加载更多' : ''}</div>`;
    bindFeed();
    loadHomeTags();
    if (!st.items.length) loadHome(true);
  }

  let homeTags = [];
  let PINNED_TAGS = jparse(prefs('pinned_tags', '[]'), []);

  /** 单个标签用 $tag:xx$ 精确匹配，多个用空格拼接（AND） */
  function tagQuery(tags) {
    if (!tags || !tags.length) return '';
    if (tags.length === 1) return '$tag:' + encodeURIComponent(tags[0]) + '$';
    return tags.map(x => encodeURIComponent(x)).join('%20');
  }

  async function loadHomeTags() {
    const bar = $('#tagBar');
    if (!bar) return;
    if (!homeTags.length) {
      try {
        const arr = await api('GET', '/api/tags/?page=1&pageSize=40');
        homeTags = (Array.isArray(arr) ? arr : (arr.tags || [])).map(x => x.name).filter(Boolean);
      } catch (e) { homeTags = []; }
    }
    paintTagBar();
  }

  function paintTagBar() {
    const bar = $('#tagBar'); if (!bar) return;
    if (!homeTags.length) { bar.style.display = 'none'; return; }
    bar.style.display = '';
    const sel = homeState.tags || [];
    const n = sel.length;
    const label = n === 0 ? '全部标签' : (n === 1 ? sel[0] : n + ' 个标签');
    bar.innerHTML = `
      <button class="tagbar-btn ${n ? 'on' : ''}" id="tagFilterBtn">
        <svg viewBox="0 0 24 24"><path d="M4 7h9M4 12h6M4 17h3"/><circle cx="18" cy="7" r="2.2"/><circle cx="15" cy="12" r="2.2"/><circle cx="12" cy="17" r="2.2"/></svg>
        <span>${$$ESC(label)}</span>
        <svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>
      </button>
      ${n ? '<button class="tagbar-clear" id="tagClear">清除筛选</button>' : ''}`;
    const fb = $('#tagFilterBtn');
    if (fb) fb.onclick = () => openTagPanel();
    const c = $('#tagClear');
    if (c) c.onclick = () => applyTags([]);
  }

  function applyTags(tags) {
    homeState.tags = tags.slice();
    resetHome();
    paintTagBar();
    const box = $('#feedBox'); if (box) box.innerHTML = '';
    const m = $('#feedMore'); if (m) m.textContent = '';
    window.scrollTo(0, 0);
    loadHome(true);
    if (!tags.length) toast('全都给你看 (๑•ᴗ•๑)');
    else if (tags.length === 1) toast('只看「' + tags[0] + '」');
    else toast('筛选 ' + tags.length + ' 个标签');
  }

  function togglePinTag(name) {
    if (PINNED_TAGS.includes(name)) PINNED_TAGS = PINNED_TAGS.filter(x => x !== name);
    else PINNED_TAGS = [name].concat(PINNED_TAGS).slice(0, 12);
    setPref('pinned_tags', JSON.stringify(PINNED_TAGS));
    toast(PINNED_TAGS.includes(name) ? '收藏好啦「' + name + '」(*´▽`*)' : '取消收藏啦 (・ω・)');
  }

  let panelSel = [];
  function openTagPanel() {
    const oldMask = $('#tagMask'); if (oldMask) oldMask.remove();
    const oldP = $('#tagPanel'); if (oldP) oldP.remove();
    panelSel = (homeState.tags || []).slice();

    const mask = document.createElement('div');
    mask.className = 'tp-mask'; mask.id = 'tagMask';
    const panel = document.createElement('div');
    panel.className = 'tag-panel'; panel.id = 'tagPanel';
    document.body.appendChild(mask);
    document.body.appendChild(panel);
    const close = () => { mask.remove(); panel.remove(); };
    mask.onclick = close;

    function paint() {
      const pinned = PINNED_TAGS.filter(n => homeTags.includes(n));
      const others = homeTags.filter(n => !pinned.includes(n));
      const chip = (n, extra) => `<span class="tg-wrap">
        <button class="tg-chip ${panelSel.includes(n) ? 'on' : ''}" data-tag="${$$ESC(n)}">${$$ESC(n)}</button>
        <button class="tp-pin ${extra === 'unpin' ? 'on' : ''}" data-${extra === 'unpin' ? 'unpin' : 'pin'}="${$$ESC(n)}">${extra === 'unpin' ? '★' : '☆'}</button>
      </span>`;
      panel.innerHTML = `
        <div class="tp-head"><span>选择标签</span><button id="tpClose">×</button></div>
        <div class="tp-body">
          ${pinned.length ? `<div class="tp-sec">我的标签</div>
            <div class="tp-strip">${pinned.map(n => chip(n, 'unpin')).join('')}</div>` : ''}
          <div class="tp-sec">全部标签 <span class="tp-hint">点 ☆ 收藏</span></div>
          <div class="tp-strip">${others.map(n => chip(n, 'pin')).join('')}</div>
        </div>
        <div class="tp-foot">
          <button class="tp-apply" id="tpApply">${panelSel.length ? '筛选 ' + panelSel.length + ' 个标签' : '显示全部'}</button>
        </div>`;
    }
    paint();

    panel.onclick = e => {
      e.stopPropagation();
      if (e.target.closest('#tpClose')) { close(); return; }
      const un = e.target.closest('[data-unpin]');
      if (un) { togglePinTag(un.dataset.unpin); paint(); return; }
      const pin = e.target.closest('[data-pin]');
      if (pin) { togglePinTag(pin.dataset.pin); paint(); return; }
      const c = e.target.closest('[data-tag]');
      if (c) {
        const n = c.dataset.tag;
        if (panelSel.includes(n)) panelSel = panelSel.filter(x => x !== n);
        else panelSel.push(n);
        paint();
        return;
      }
      if (e.target.closest('#tpApply')) { applyTags(panelSel); close(); }
    };
  }

  function bindFeed() {
    const box = $('#feedBox'); if (!box) return;
    bindFeedClicks(box);
    const chips = $('#orderChips');
    if (chips) chips.onclick = e => {
      const b = e.target.closest('.chip'); if (!b) return;
      if (!b.dataset.order || b.dataset.order === homeState.order) return;
      homeState.order = b.dataset.order;
      setPref('home_order', homeState.order);
      resetHome();
      $$('.chip', chips).forEach(x => {
        if (x.dataset.order) x.classList.toggle('on', x.dataset.order === homeState.order);
      });
      $('#feedBox').innerHTML = '';
      $('#feedMore').textContent = '';
      window.scrollTo(0, 0);
      loadHome(true);
    };
  }

  async function loadHome(reset) {
    const st = homeState;
    if (st.loading || st.end) return;
    st.loading = true;
    const more = $('#feedMore'); if (more && st.items.length) more.textContent = '加载中…';
    try {
      let data;
      if (st.tags && st.tags.length) {
        data = await api('GET', `/api/search/${tagQuery(st.tags)}?page=${st.page}&pageSize=24&order=`);
      } else {
        const sub = st.subtitle ? '&subtitle=1' : '';
        data = await api('GET', `/api/works?order=${st.order}&page=${st.page}&pageSize=24&sort=desc${sub}`);
      }
      const list = data.works || [];
      st.items = st.items.concat(list);
      st.page++;
      if (list.length < 24) st.end = true;
      paintFeed();
    } catch (e) {
      toast('呜…加载失败 (｡•́︿•̀｡) ' + e.message);
      const m = $('#feedMore'); if (m) m.textContent = '加载失败，点击重试';
    } finally {
      st.loading = false;
    }
  }

  function paintFeed() {
    const box = $('#feedBox'); if (!box) return;
    if (!homeState.items.length) {
      const tags = homeState.tags || [];
      box.innerHTML = `<div class="empty">
        <svg viewBox="0 0 24 24"><path d="M4 7h9M4 12h6M4 17h3"/><circle cx="18" cy="7" r="2.2"/><circle cx="15" cy="12" r="2.2"/></svg>
        <p>${tags.length > 1
          ? '没有同时满足这 ' + tags.length + ' 个标签的作品<br>试试少选一个'
          : (tags.length === 1 ? '这个标签下暂时没有作品' : '这里空空的')}</p></div>`;
      const m = $('#feedMore'); if (m) m.textContent = '';
      return;
    }
    box.innerHTML = feedHTML(homeState.items);
    bindFeedClicks(box);
    refreshAllCardActs();
    const m = $('#feedMore');
    if (m) m.textContent = homeState.end ? '— 到底了 —' : '上拉加载更多';
  }

  /* 滚动加载 */
  let scrollLock = false;
  window.addEventListener('scroll', () => {
    if (scrollLock) return;
    const cur = nav.cur;
    if (cur.view !== 'home' && cur.view !== 'search') return;
    if ((window.innerHeight + window.scrollY) < document.body.offsetHeight - 500) return;
    scrollLock = true;
    setTimeout(() => { scrollLock = false; }, 300);
    if (cur.view === 'home') loadHome();
    else { if (searchState.hasMore) doSearch(false); }
  }, { passive: true });

  /* ══════════════════════════════════════════════════════════
     搜索
     ══════════════════════════════════════════════════════════ */
  let SEARCH_HIST = jparse(prefs('search_hist', '[]'), []);
  function addSearchHist(kw) {
    kw = String(kw || '').trim();
    if (!kw) return;
    SEARCH_HIST = [kw].concat(SEARCH_HIST.filter(x => x !== kw)).slice(0, 20);
    setPref('search_hist', JSON.stringify(SEARCH_HIST));
  }
  function clearSearchHist() { SEARCH_HIST = []; setPref('search_hist', '[]'); }

  let searchState = { kw: '', subtitle: 0, page: 1, items: [], loading: false, hasMore: true, done: false, total: 0 };

  function viewSearch(cur) {
    view.innerHTML = `
      <div style="position:sticky;top:calc(52px + env(safe-area-inset-top,0px));z-index:30;
        background:rgba(14,15,19,.92);backdrop-filter:blur(16px);padding:10px 14px 8px;">
        <div style="display:flex;gap:8px;align-items:center;">
          <div style="flex:1;position:relative;min-width:0">
            <input id="sInput" placeholder="搜索作品、社团、CV…" value="${$$ESC(searchState.kw)}"
              style="width:100%;height:44px;border-radius:12px;background:var(--card);border:1px solid var(--line);
              padding:0 42px 0 14px;font-size:14.5px" autocapitalize="off" autocorrect="off"/>
            <button class="s-clear ${searchState.kw ? '' : 'hidden'}" id="sClear">×</button>
          </div>
          <button class="btn primary" id="sGo" style="height:44px;padding:0 18px;">搜索</button>
        </div>
        <div id="sFilter" hidden></div>
      </div>
      <div id="sBody"></div>`;
    const inp = $('#sInput');
    const go = () => {
      const kw = inp.value.trim();
      if (!kw) return toast('要搜什么呀 (´･ω･`)');
      inp.blur();
      // 纯数字 / RJ 号 → 直接跳作品
      const m = kw.match(/^(?:rj)?(\d{5,})$/i);
      if (m) {
        const id = Number(m[1]);
        api('GET', `/api/work/${id}`).then(() => { openWork(id); })
          .catch(() => toast('没找到呐 ' + kw));
        return;
      }
      searchState = { kw, subtitle: searchState.subtitle, page: 1, items: [], loading: false, hasMore: true, done: false, total: 0 };
      doSearch(true);
    };
    $('#sGo').onclick = go;
    inp.onkeydown = e => { if (e.key === 'Enter') go(); };
    const sc = $('#sClear');
    if (sc) {
      inp.addEventListener('input', () => sc.classList.toggle('hidden', !inp.value));
      sc.onclick = () => {
        inp.value = '';
        sc.classList.add('hidden');
        searchState = { kw: '', subtitle: 0, page: 1, items: [], loading: false, hasMore: true, done: false, total: 0 };
        render();
      };
    }
    if (searchState.items.length) paintSearch();
    else $('#sBody').innerHTML = `
      ${SEARCH_HIST.length ? `<div class="sec"><h3>搜索历史</h3><span class="more" id="histClear">清空</span></div>
      <div class="tags" id="histTags" style="padding:0 14px"></div>` : ''}
      <div class="empty">
      <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>
      <p>搜作品名、RJ 号、社团或声优<br>也可以直接点下面的热门标签</p></div>
      <div class="sec"><h3>热门标签</h3></div>
      <div class="tags" id="hotTags" style="padding:0 14px"></div>`;
    if (!searchState.items.length) {
      const hb = $('#histTags');
      if (hb) {
        hb.innerHTML = SEARCH_HIST.map(k => `<span data-hkw="${$$ESC(k)}" style="cursor:pointer">${$$ESC(k)}</span>`).join('');
        hb.onclick = e => {
          const s = e.target.closest('[data-hkw]'); if (!s) return;
          const kw = s.dataset.hkw;
          const inp2 = $('#sInput'); if (inp2) inp2.value = kw;
          searchState = { kw, subtitle: 0, page: 1, items: [], loading: false, hasMore: true, done: false, total: 0 };
          doSearch(true);
        };
      }
      const hc = $('#histClear');
      if (hc) hc.onclick = () => { clearSearchHist(); render(); };
      loadHotTags();
    }
  }

  async function loadHotTags() {
    const box = $('#hotTags'); if (!box) return;
    try {
      const arr = await api('GET', '/api/tags/?page=1&pageSize=40');
      const list = (Array.isArray(arr) ? arr : (arr.tags || [])).slice(0, 40);
      box.innerHTML = list.map(t => `<span data-tag="${$$ESC(t.name)}" style="cursor:pointer">${$$ESC(t.name)}</span>`).join('');
      box.onclick = e => {
        const s = e.target.closest('[data-tag]'); if (!s) return;
        searchState = { kw: s.dataset.tag, subtitle: searchState.subtitle, page: 1, items: [], loading: false, hasMore: true, done: false, total: 0 };
        const inp = $('#sInput'); if (inp) inp.value = s.dataset.tag;
        doSearch(true);
      };
    } catch (e) { box.innerHTML = '<span class="dim">标签加载失败</span>'; }
  }

  async function doSearch(first) {
    const st = searchState;
    if (st.loading || (!st.hasMore && !first)) return;
    st.loading = true;
    if (first) { st.items = []; st.page = 1; st.hasMore = true; const b = $('#sBody'); if (b) b.innerHTML = '<div class="loadmore">搜索中…</div>'; }
    try {
      const sub = st.subtitle ? '&subtitle=1' : '';
      const data = await api('GET', `/api/search/${encodeURIComponent(st.kw)}?page=${st.page}&pageSize=24&order=${sub}`);
      const list = data.works || [];
      st.items = st.items.concat(list);
      st.page++;
      st.total = (data.pagination && data.pagination.totalCount) || st.items.length;
      if (first) addSearchHist(st.kw);
      st.hasMore = list.length >= 24;
      st.done = true;
      paintSearch();
    } catch (e) {
      const b = $('#sBody');
      if (b) b.innerHTML = `<div class="empty"><p>搜索失败：${$$ESC(e.message)}</p></div>`;
    } finally { st.loading = false; }
  }

  function paintSearch() {
    const b = $('#sBody'); if (!b) return;
    const st = searchState;
    if (!st.items.length) {
      b.innerHTML = `<div class="empty"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>
        <p>没有找到「${$$ESC(st.kw)}」</p></div>`;
      return;
    }
    b.innerHTML = `<div class="sec"><h3>「${$$ESC(st.kw)}」的结果</h3><span class="more">${st.total || st.items.length} 个</span></div>
      <div id="sFeed">${feedHTML(st.items)}</div>
      <div class="loadmore">${st.hasMore ? '上拉加载更多' : '— 到底了 —'}</div>`;
    bindFeedClicks($('#sFeed'));
    refreshAllCardActs();
  }

  /* ══════════════════════════════════════════════════════════
     作品详情
     ══════════════════════════════════════════════════════════ */
  function openWork(id) {
    const idx = nav.stack.findIndex(x => x.view === 'detail' && x.id === id);
    if (idx >= 0) return;
    nav.push({ view: 'detail', id, title: '作品详情' });
  }

  let detailCache = null;

  async function viewDetail(cur) {
    const id = cur.id;
    view.innerHTML = `<div style="padding:20px 16px">
      <div class="sk" style="height:157px;border-radius:13px"></div></div>`;
    let w = null;
    try {
      w = await api('GET', `/api/work/${id}`);
      detailCache = w;
    } catch (e) {
      view.innerHTML = `<div class="empty"><p>加载失败：${$$ESC(e.message)}</p>
        <button class="btn" style="margin-top:14px" onclick="location.reload()">重试</button></div>`;
      return;
    }
    if (nav.cur.id !== id) return;
    $('#tbTitle').textContent = w.source_id || '作品详情';
    const cov = coverOf(w);
    const tags = (w.tags || []).map(t => t.name);
    const vas = (w.vas || []).map(v => v.name);
    const liked = false;

    view.innerHTML = `
      <section class="hero">
        <div class="hero-bg">${imgHTML(cov)}</div>
        <div class="hero-in">
          <div class="hero-cov">${imgHTML(cov)}</div>
          <div class="hero-meta">
            <h1>${$$ESC(w.title)}</h1>
            <div class="sub">
              ${w.release ? `<span>${w.release}</span>` : ''}
              ${w.nsfw ? '<span style="color:#ff7a95">R18</span>' : ''}
            </div>
            <div class="sub" style="margin-top:6px">
              ${w.source_id ? `<span style="color:var(--acc)">${$$ESC(w.source_id)}</span>` : ''}
              ${w.duration ? `<span>${fmtDur(w.duration)}</span>` : ''}
            </div>
          </div>
        </div>
        <div class="stats">
          <div><i>${fmtNum(w.dl_count)}</i>下载</div>
          <div><i>${w.rate_average_2dp ? Number(w.rate_average_2dp).toFixed(2) : '—'}</i>评分</div>
          <div><i>${fmtNum(w.rate_count)}</i>评价</div>
          <div><i>${fmtNum(w.review_count)}</i>收藏</div>
        </div>
        <div class="actions">
          <button class="btn primary wide" id="btnPlayAll">
            <svg viewBox="0 0 24 24"><path d="M8 5l12 7-12 7z" fill="currentColor" stroke="none"/></svg>${(() => {
        const r = getProgress(w.id);
        return (r && r.pos > 10) ? '继续播放' : '播放全部';
      })()
        }
          </button>
          <button class="btn ${markSet.has(w.id) ? 'on' : ''}" id="btnLike" style="width:44px;padding:0">
            <svg viewBox="0 0 24 24" style="fill:${markSet.has(w.id) ? 'currentColor' : 'none'}"><path d="M12 20s-7.5-4.6-9.3-9A5.2 5.2 0 0 1 12 6.2 5.2 5.2 0 0 1 21.3 11c-1.8 4.4-9.3 9-9.3 9z"/></svg>
          </button>
          <button class="btn ${laterSet.has(w.id) ? 'on' : ''}" id="btnLater" style="width:44px;padding:0" aria-label="稍后再看">
            ${laterSet.has(w.id)
          ? '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
          : '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>'}
          </button>
          <button class="btn" id="btnMore" style="width:44px;padding:0">
            <svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/></svg>
          </button>
        </div>
        ${(() => {
        const r = getProgress(w.id);
        if (!r || !r.pos || r.pos < 10) return '';
        return `<div class="resume-tip">
            <span>上次听到 ${$$ESC(String(r.title || '').slice(0, 24))} · ${fmtDur(r.pos)}</span>
            <button id="btnClearProg">清除记录</button>
          </div>`;
      })()}
        ${vas.length ? `<div class="tags">${vas.map(v => `<span>CV ${$$ESC(v)}</span>`).join('')}</div>` : ''}
        ${tags.length ? `<div class="tags">${tags.map(t => `<span>${$$ESC(t)}</span>`).join('')}</div>` : ''}
      </section>
      ${w.description ? `<div class="desc" id="desc">${$$ESC(w.description)}</div>
        <a class="desc-toggle" id="descToggle">展开简介</a>` : ''}
      <div class="sec"><h3>章节</h3><span class="more" id="tkCount"></span></div>
      <div id="tkSearchWrap" class="hidden" style="padding:0 14px 8px">
        <input id="tkSearch" placeholder="搜索章节…" autocapitalize="off"
          style="width:100%;height:38px;border-radius:10px;background:var(--card);
          border:1px solid var(--line);padding:0 12px;font-size:13px"/>
      </div>
      <div class="tracks" id="tracks"><div class="loadmore">加载章节中…</div></div>
      <div id="dlProgress" class="loadmore hidden"></div>`;

    $('#btnPlayAll').onclick = () => playWork(w);
    $('#btnLike').onclick = () => toggleLike(w);
    const bl = $('#btnLater');
    if (bl) bl.onclick = async () => {
      if (!TOKEN) return openLogin();
      try {
        const lid = await laterPlaylistId();
        await api('POST', '/api/playlist/add-works-to-playlist', { id: lid, works: [w.id] });
        plCache = null;
        laterSet.add(w.id);
        toast('记小本本上啦 ٩(๑❛ᴗ❛๑)۶');
        bl.classList.add('on');
        bl.innerHTML = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
        refreshCardActs(w.id);
      } catch (e) { toast('失败了 (｡•́︿•̀｡) ' + e.message); }
    };
    $('#btnMore').onclick = () => showWorkSheet(w);
    const cp = $('#btnClearProg');
    if (cp) cp.onclick = () => {
      clearOneProgress(w.id);
      nav.replace({ view: 'detail', id: w.id, title: '作品详情' });
      toast('记录清掉啦 (๑•ᴗ•๑)');
    };
    const dt = $('#descToggle');
    if (dt) dt.onclick = () => {
      const d = $('#desc'); d.classList.toggle('open');
      dt.textContent = d.classList.contains('open') ? '收起简介' : '展开简介';
    };
    loadTracks(w);
    if (TOKEN) playlistStatus(w.id).then(s => {
      const btn = $('#btnLike'); if (!btn) return;
      btn.classList.toggle('on', s.marked);
      btn.querySelector('svg').style.fill = s.marked ? 'currentColor' : 'none';
      w._marked = s.marked;
    });
  }

  async function loadTracks(w) {
    const box = $('#tracks'); if (!box) return;
    let tree;
    try { tree = await api('GET', `/api/tracks/${w.id}`); }
    catch (e) { box.innerHTML = `<div class="loadmore">章节加载失败：${$$ESC(e.message)}</div>`; return; }
    const audios = [];
    (function walk(nodes, depth) {
      (nodes || []).forEach(n => {
        if (n.type === 'folder') walk(n.children, depth + 1);
        else if (n.type === 'audio' || n.type === 'other') {
          audios.push({
            hash: n.hash, title: (n.title || '').replace(/\.[^.]+$/, ''), raw: n.title,
            url: n.mediaStreamUrl, low: n.streamLowQualityUrl, dlUrl: n.mediaDownloadUrl,
            duration: n.duration || 0, size: n.size || 0,
            workId: w.id, workTitle: w.title, cover: coverOf(w), ext: (n.title || '').split('.').pop()
          });
        }
      });
    })(tree, 0);
    if (!audios.length) { box.innerHTML = '<div class="loadmore">这个作品没有可播放音轨</div>'; return; }
    workTracks[w.id] = audios;
    $('#tkCount') && ($('#tkCount').textContent = audios.length + ' 段');
    const rec0 = getProgress(w.id);
    const lastHash = rec0 && rec0.pos > 5 ? rec0.hash : '';
    box.innerHTML = audios.map((a, i) => `
      <div class="tk" data-i="${i}">
        <span class="n">${i + 1}</span>
        <span class="nm">${$$ESC(a.title)}${lastHash === a.hash ? '<i class="tk-tag">上次听到</i>' : ''}</span>
        <span class="d">${a.duration ? fmtDur(a.duration) : fmtSize(a.size)}</span>
        <span class="dl" data-dl="${i}">
          <svg viewBox="0 0 24 24"><path d="M12 3v12M7 11l5 5 5-5M5 21h14"/></svg>
        </span>
      </div>`).join('');
    box.onclick = e => {
      const dl = e.target.closest('[data-dl]');
      if (dl) { e.stopPropagation(); downloadTrack(audios[Number(dl.dataset.dl)]); return; }
      const tk = e.target.closest('.tk'); if (!tk) return;
      playQueue(audios, Number(tk.dataset.i), w.title);
    };
    const wrap = $('#tkSearchWrap');
    if (wrap && audios.length > 6) {
      wrap.classList.remove('hidden');
      const inp = $('#tkSearch');
      inp.oninput = () => {
        const q = inp.value.trim().toLowerCase();
        $$('#tracks .tk').forEach(el => {
          const nm = el.querySelector('.nm');
          const txt = (nm ? nm.textContent : '').toLowerCase();
          el.style.display = (!q || txt.indexOf(q) >= 0) ? '' : 'none';
        });
      };
    }
    markPlayingRows();
  }

  const workTracks = {};

  async function toggleLike(w) {
    if (!TOKEN) return openLogin();
    const btn = $('#btnLike');
    const cur = btn.classList.contains('on');
    btn.style.opacity = '.45';
    try {
      await setMarked(w.id, !cur);
      w._marked = !cur;
      btn.classList.toggle('on', !cur);
      btn.querySelector('svg').style.fill = !cur ? 'currentColor' : 'none';
      toast(!cur ? '收藏好啦 (*´▽`*)' : '取消收藏啦 (・ω・)');
    } catch (e) {
      toast('操作失败了 (｡•́︿•̀｡) ' + e.message);
    } finally {
      btn.style.opacity = '';
    }
  }

  function openPrompt(title, ph, cb, defVal) {
    const body = $('#actionBody');
    body.innerHTML = `
      <div class="act-title">${$$ESC(title)}</div>
      <input id="promptInput" value="${$$ESC(defVal || '')}" placeholder="${$$ESC(ph || '')}"
        style="width:100%;height:46px;border-radius:12px;background:var(--card);
        border:1px solid var(--line);padding:0 14px;font-size:15px;margin:6px 0 14px">
      <button class="btn primary block" id="promptOk">确定</button>
      <button class="btn ghost block" id="promptCancel">取消</button>`;
    body.onclick = null;
    $('#promptOk').onclick = () => {
      const v = $('#promptInput').value.trim();
      closeSheets();
      if (v) cb(v);
    };
    $('#promptCancel').onclick = closeSheets;
    $('#actionSheet').classList.remove('hidden');
    setTimeout(() => $('#promptInput').focus(), 150);
  }

  async function addToPlaylistSheet(w) {
    if (!TOKEN) return openLogin();
    let pls = [];
    try { pls = await getPlaylists(true); } catch (e) { return toast('收藏夹打不开 (｡•́︿•̀｡)'); }
    const items = pls.map(p => ({
      t: plName(p) + (p.name === SYS_MARK ? '（默认收藏）' : ''),
      f: async () => {
        try {
          await api('POST', '/api/playlist/add-works-to-playlist', { id: p.id, works: [w.id] });
          plCache = null; toast('塞进「' + plName(p) + '」');
        } catch (e) { toast('失败了 (｡•́︿•̀｡) ' + e.message); }
      }
    }));
    items.push({
      t: '+ 新建收藏夹并加入', f: () => openPrompt('新建收藏夹', '收藏夹名字', async name => {
        try {
          const r = await api('POST', '/api/playlist/create-playlist', { name, privacy: 0, locale: '', description: '' });
          const id = r && (r.id || (r.playlist && r.playlist.id));
          if (id) await api('POST', '/api/playlist/add-works-to-playlist', { id, works: [w.id] });
          plCache = null; toast('建好并塞进去啦 (*´▽`*) ');
        } catch (e) { toast('失败了 (｡•́︿•̀｡) ' + e.message); }
      })
    });
    openActionSheet(items);
  }

  function showWorkSheet(w) {
    const items = [
      { t: '加入收藏夹…', f: () => addToPlaylistSheet(w) },
      { t: '复制作品链接', f: () => { copy(`https://asmr-300.com/${w.source_id || w.id}`); } },
      { t: '复制 RJ 号', f: () => { copy(w.source_id || String(w.id)); } },
      { t: '下载全部音频', f: () => { downloadAll(w); } },
      { t: '在浏览器打开', f: () => { if (HAS_NATIVE) location.href = `https://asmr-300.com/${w.source_id || w.id}`; else window.open(`https://asmr-300.com/${w.source_id || w.id}`); } }
    ];
    openActionSheet(items);
  }

  function copy(text) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta);
      ta.select(); document.execCommand('copy'); ta.remove();
      toast('复制好啦 ✧(๑>◡<๑) ' + text.slice(0, 40));
    } catch (e) { toast('复制失败啦 (｡•́︿•̀｡)'); }
  }

  /* ══════════════════════════════════════════════════════════
     播放器
     ══════════════════════════════════════════════════════════ */
  const audio = $('#audio');
  let queue = [];
  let qi = -1;
  let pMode = Number(prefs('pmode', '1')); // 0 顺序 1 列表循环 2 单曲 3 随机
  const MODE_NAME = ['顺序播放', '列表循环', '单曲循环', '随机播放'];

  function workOf(k) { return queue[k] && queue[k].workTitle || ''; }

  /** 防社死：播放前问一句，不管有没有耳机 */
  function askSafePlay(proceed) {
    if (!SAFE_PLAY) { proceed(); return; }
    let headset = false;
    try { if (HAS_NATIVE && typeof Fish.hasHeadphone === 'function') headset = !!Fish.hasHeadphone(); } catch (e) { }
    openActionSheet([
      {
        t: headset ? '🎧 已连接耳机 · 开始播放' : '🔊 当前是外放 · 仍然播放',
        f: () => proceed()
      },
      { t: headset ? '取消' : '取消（先插耳机再说）', f: () => { } }
    ]);
  }

  function playQueue(tracks, index, workName, startAt, skipAsk) {
    if (!tracks || !tracks.length) return;
    const run = () => {
      queue = tracks.slice();
      if (workName) queue.workTitle = workName;
      qi = Math.max(0, Math.min(index, queue.length - 1));
      if (startAt > 0 && queue[qi]) queue[qi]._startAt = startAt;
      startTrack();
      openPlayer();
    };
    if (skipAsk) run(); else askSafePlay(run);
  }

  /** 从上次听到的位置接着放 */
  function startWorkQueue(w, audios) {
    const rec = getProgress(w.id);
    if (rec && rec.hash) {
      const idx = audios.findIndex(a => a.hash === rec.hash);
      if (idx >= 0) {
        playQueue(audios, idx, w.title, rec.pos);
        if (rec.pos > 5) toast('上次听到 ' + fmtDur(rec.pos) + ' 继续');
        return;
      }
    }
    playQueue(audios, 0, w.title);
  }

  function playWork(w) {
    const tk = workTracks[w.id];
    if (tk && tk.length) return startWorkQueue(w, tk);
    api('GET', `/api/tracks/${w.id}`).then(tree => {
      const audios = [];
      (function walk(nodes) {
        (nodes || []).forEach(n => {
          if (n.type === 'folder') walk(n.children);
          else if (n.type === 'audio' || n.type === 'other') audios.push({
            hash: n.hash, title: (n.title || '').replace(/\.[^.]+$/, ''),
            url: n.mediaStreamUrl, low: n.streamLowQualityUrl, dlUrl: n.mediaDownloadUrl,
            duration: n.duration || 0, size: n.size || 0, workId: w.id,
            workTitle: w.title, cover: coverOf(w)
          });
        });
      })(tree);
      workTracks[w.id] = audios;
      if (audios.length) startWorkQueue(w, audios);
      else toast('这个作品没有音轨欸 (´･_･`)');
    }).catch(e => toast('音轨拉不下来 (｡•́︿•̀｡) ' + e.message));
  }

  let curCover = '';
  /* ── 媒体会话（通知栏 / 锁屏 / 耳机线控） ── */
  let mediaStarted = false;
  let lastMediaPush = 0;
  function mediaEnsure() {
    if (!HAS_NATIVE || mediaStarted) return;
    mediaStarted = true;
    try { Fish.mediaStart(); } catch (e) { }
    try { if (typeof Fish.watchPhone === 'function') Fish.watchPhone(); } catch (e) { }
  }
  function mediaPush(force) {
    if (!HAS_NATIVE || typeof Fish.mediaUpdate !== 'function') return;
    const t = queue[qi];
    if (!t) return;
    const now = Date.now();
    if (!force && now - lastMediaPush < 4000) return;
    lastMediaPush = now;
    try {
      Fish.mediaUpdate(String(t.title || ''), String(t.workTitle || ''),
        !audio.paused, Math.floor(audio.duration || 0), Math.floor(audio.currentTime || 0));
    } catch (e) { }
  }
  window.__phonePause = function () {
    if (!PHONE_PAUSE) return;
    if (!audio.paused) {
      audio.pause();
      toast('来电话啦 (・_・;)');
    }
  };

  window.__mediaCmd = function (a) {
    if (a === 'play') { if (audio.paused) audio.play().catch(() => { }); }
    else if (a === 'pause') { audio.pause(); }
    else if (a === 'next') { next(false); }
    else if (a === 'prev') { prev(); }
    mediaPush(true);
  };
  window.__mediaSeek = function (sec) {
    const v = Number(sec);
    if (isFinite(v) && audio.duration) { try { audio.currentTime = v; } catch (e) { } }
    mediaPush(true);
  };

  let pendingSeek = 0;
  function startTrack() {
    const t = queue[qi]; if (!t) return;
    const cached = cacheLookup(t);
    const src = cached ? ('file://' + cached) : ((QUALITY === 'low' && t.low) ? t.low : t.url);
    cacheTouch(t);
    pendingSeek = t._startAt || 0;
    t._startAt = 0;
    audio.src = src;
    audio.playbackRate = rate;
    audio.play().catch(() => { });
    curCover = t.cover || '';
    subState.cues = []; subState.cur = null; subState.idx = -2;
    const el = $('#subLayer'); if (el) el.classList.add('hidden');
    updatePlayerUI();
    markPlayingRows();
    mediaEnsure();
    mediaPush(true);
    if (HAS_NATIVE) Fish.keepAwake(true);
    attachSubtitleFor(t);
  }

  async function attachSubtitleFor(track) {
    if (!track || !track.workId) { renderSub(); return; }
    if (!SUB_AUTO) { renderSub(); return; }
    const list = await loadSubList(track.workId);
    if (!list.length) { console.log('no subtitle files for', track.workId); renderSub(); return; }
    const hit = matchSubtitle(list, track);
    if (!hit) { console.log('no matching subtitle for', track.title); renderSub(); return; }
    if (queue[qi] !== track) return;
    try {
      const n = await loadSubContent(hit);
      console.log('subtitle loaded cues=', n, hit.title);
      if (!n) toast('这个字幕是空的 (´-ω-`)');
    } catch (e) {
      console.log('subtitle load failed', e && e.message);
      toast('字幕加载失败 (｡•́︿•̀｡) ' + (e && e.message));
      renderSub();
    }
  }

  function updatePlayerUI() {
    const t = queue[qi];
    const mini = $('#mini');
    if (!t) { mini.classList.add('hidden'); document.body.classList.remove('has-mini'); return; }
    mini.classList.remove('hidden');
    document.body.classList.add('has-mini');
    $('#miniCover').src = t.cover || PH;
    $('#miniTitle').textContent = t.title || '—';
    $('#miniSub').textContent = t.workTitle || '';
    const playing = !audio.paused;
    $('#miniPlayIcon').innerHTML = playing
      ? '<path d="M8 5h3v14H8zM13 5h3v14h-3z" fill="currentColor" stroke="none"/>'
      : '<path d="M8 5l12 7-12 7z" fill="currentColor" stroke="none"/>';
    // 全屏
    $('#plCover').src = t.cover || PH;
    $('#plBg').src = t.cover || PH;
    $('#plTitle').textContent = t.title || '—';
    $('#plWork').textContent = t.workTitle || '—';
    $('#plList').textContent = `第 ${qi + 1} / ${queue.length} 段`;
    $('#plPlayIcon').innerHTML = playing
      ? '<path d="M8 5h3v14H8zM13 5h3v14h-3z" fill="currentColor" stroke="none"/>'
      : '<path d="M8 5l12 7-12 7z" fill="currentColor" stroke="none"/>';
    $('#plRate').textContent = rate.toFixed(1) + 'x';
    $('#plMode').textContent = MODE_NAME[pMode];
    if (queue._panelOpen) renderQueue();
  }

  function markPlayingRows() {
    const t = queue[qi];
    $$('.tk').forEach(el => {
      el.classList.toggle('playing', !!t && el.dataset.i !== undefined);
    });
    if (t && nav.cur.view === 'detail') {
      const list = workTracks[nav.cur.id];
      if (list) {
        const idx = list.findIndex(a => a.hash === t.hash);
        $$('.tk').forEach(el => el.classList.toggle('playing', Number(el.dataset.i) === idx));
      }
    }
  }

  let rate = Number(prefs('rate', '1'));
  audio.addEventListener('timeupdate', () => {
    const d = audio.duration || 0;
    const c = audio.currentTime || 0;
    $('#tCur').textContent = fmtDur(c);
    $('#tDur').textContent = fmtDur(d);
    const r = $('#seek');
    if (r && !seekDragging) {
      const p = d ? c / d : 0;
      r.value = String(Math.round(p * 1000));
      r.style.setProperty('--p', (p * 100) + '%');
    }
    renderSub();
    paintLyricProgress();
    rememberProgress();
    mediaPush(false);
    if (abB > 0 && audio.currentTime >= abB) {
      try { audio.currentTime = abA; } catch (e) { }
    }
  });
  audio.addEventListener('pause', () => { updatePlayerUI(); rememberProgress(); flushProgress(); mediaPush(true); });
  audio.addEventListener('play', () => {
    updatePlayerUI();
    mediaPush(true);
    if (subState.overlay && HAS_NATIVE && typeof Fish.overlayShow === 'function') {
      try { Fish.overlayShow(); } catch (e) { }
    }
  });
  audio.addEventListener('ended', () => next(true));
  audio.addEventListener('error', () => {
    if (audio.src) toast('播放出错了，换低音质试试 (´；ω；`)');
  });
  audio.addEventListener('loadedmetadata', () => {
    $('#tDur').textContent = fmtDur(audio.duration);
    if (pendingSeek > 0) {
      const max = (audio.duration || 0) - 2;
      const p = Math.max(0, Math.min(pendingSeek, max > 0 ? max : pendingSeek));
      if (p > 1) { try { audio.currentTime = p; } catch (e) { } }
      pendingSeek = 0;
    }
  });

  let seekDragging = false;
  $('#seek').addEventListener('input', e => {
    seekDragging = true;
    const p = Number(e.target.value) / 1000;
    e.target.style.setProperty('--p', (p * 100) + '%');
    $('#tCur').textContent = fmtDur((audio.duration || 0) * p);
  });
  $('#seek').addEventListener('change', e => {
    const p = Number(e.target.value) / 1000;
    if (audio.duration) audio.currentTime = p * audio.duration;
    seekDragging = false;
  });

  function next(auto) {
    if (!queue.length) return;
    if (pMode === 2 && auto) { audio.currentTime = 0; audio.play(); return; }
    if (pMode === 3) { qi = Math.floor(Math.random() * queue.length); return startTrack(); }
    if (qi + 1 < queue.length) { qi++; startTrack(); return; }
    if (pMode === 1) { qi = 0; startTrack(); }
    else { audio.pause(); }
  }
  function prev() {
    if (!queue.length) return;
    if (audio.currentTime > 3) { audio.currentTime = 0; return; }
    if (qi > 0) { qi--; startTrack(); }
    else if (pMode === 1) { qi = queue.length - 1; startTrack(); }
  }
  function togglePlay() {
    if (!queue.length) return;
    if (audio.paused) audio.play().catch(() => { }); else audio.pause();
  }

  $('#miniPlay').onclick = togglePlay;
  $('#miniNext').onclick = () => next(false);
  $('#miniPrev').onclick = prev;
  $('#mini').onclick = e => {
    if (e.target.closest('.mini-btn')) return;
    openPlayer();
  };
  $('#plPlay').onclick = togglePlay;
  $('#plNext').onclick = () => next(false);
  $('#plPrev').onclick = prev;
  $('#plDown').onclick = closePlayer;
  $('#plRate').onclick = () => {
    const all = [0.75, 1, 1.25, 1.5, 1.75, 2];
    rate = all[(all.indexOf(rate) + 1) % all.length];
    audio.playbackRate = rate;
    setPref('rate', rate);
    $('#plRate').textContent = rate.toFixed(1) + 'x';
  };
  $('#plMode').onclick = () => {
    pMode = (pMode + 1) % 4; setPref('pmode', pMode);
    $('#plMode').textContent = MODE_NAME[pMode];
  };
  $('#plQueueBtn').onclick = () => {
    const p = $('#queuePanel');
    queue._panelOpen = !queue._panelOpen;
    p.classList.toggle('hidden', !queue._panelOpen);
    if (queue._panelOpen) renderQueue();
  };
  $('#plSleepBtn').onclick = () => {
    const opts = [[0, '关闭定时'], [15, '15 分钟'], [30, '30 分钟'], [60, '60 分钟'], [90, '90 分钟']];
    const items = opts.map(([m, n]) => ({
      t: (sleepMinutes === m ? '✓ ' : '') + (m === 0 ? n : '定时 ' +
        n + (sleepMinutes === m ? '（剩 ' + Math.max(0, Math.ceil((sleepDeadline - Date.now()) / 60000)) + ' 分）' : '')),
      f: () => {
        clearTimeout(window._sleepT);
        sleepMinutes = m;
        if (m > 0) {
          sleepDeadline = Date.now() + m * 60000;
          const fadeSec = m * 60 > 40 ? 25 : 8;
          const delay = Math.max(0, (m * 60 - fadeSec) * 1000);
          window._sleepT = setTimeout(() => fadeOutAndStop(fadeSec), delay);
          toast(n + '后暂停（最后 ' + fadeSec + ' 秒渐弱）' + (SLEEP_EXIT ? '并退出' : ''));
        } else {
          sleepDeadline = 0;
          toast('定时取消掉啦 (・ω・)');
        }
      }
    }));
    items.push({
      t: (SLEEP_EXIT ? '✓ ' : '') + '到点后退出软件', f: () => {
        SLEEP_EXIT = !SLEEP_EXIT;
        setPref('sleep_exit', SLEEP_EXIT ? '1' : '0');
        toast(SLEEP_EXIT ? '定时到了会退出软件' : '定时到了只暂停');
      }
    });
    openActionSheet(items);
  };

  /* ── 字幕面板 / 拖动 ── */
  $('#plMore').onclick = () => {
    openActionSheet([
      {
        t: `音质：${QUALITY === 'low' ? '低码率 m4a' : '原始码率'}（点击切换）`, f: () => {
          QUALITY = QUALITY === 'low' ? 'high' : 'low';
          setPref('quality', QUALITY);
          const t = queue[qi];
          if (t) {
            const pos = audio.currentTime;
            startTrack();
            setTimeout(() => { try { audio.currentTime = pos; } catch (e) { } }, 400);
          }
          toast('音质：' + (QUALITY === 'low' ? '低码率 m4a' : '原始码率'));
        }
      },
      { t: subState.on ? '关闭字幕' : '开启字幕', f: () => toggleSubLayer() },
      { t: '下载当前这一条', f: () => { const t = queue[qi]; if (t) askDownload(t); else toast('还没开始听呐 (´･_･`)'); } },
      { t: '下载整部作品', f: () => { const t = queue[qi]; if (t && t.workId) askDownloadAll({ id: t.workId, title: t.workTitle }); else toast('还没开始听呐 (´･_･`)'); } },
      { t: abA || abB ? 'AB 循环：现已开启（A ' + fmtDur(abA) + ' / B ' + fmtDur(abB) + '）' : '标记 A 点（AB 循环）', f: () => {
          abA = Math.floor(audio.currentTime || 0); abB = 0;
          toast('A 点：' + fmtDur(abA) + '，再点一次设 B 点');
        } },
      { t: '标记 B 点并开始循环', f: () => {
          const cur = Math.floor(audio.currentTime || 0);
          if (cur <= abA + 1) return toast('B 点得在 A 点后面啦 (´･_･`)');
          abB = cur;
          toast('AB 循环 ' + fmtDur(abA) + ' - ' + fmtDur(abB));
        } },
      { t: '清除 AB 循环', f: () => { abA = 0; abB = 0; toast('清除啦 (・∀・) AB'); } },
      { t: '字幕设置（字号/偏移/换文件）', f: () => { $('#subPanel').classList.remove('hidden'); } },
    ]);
  };

  $('#plWork').style.cursor = 'pointer';
  $('#plWork').onclick = () => {
    const t = queue[qi];
    if (!t || !t.workId) return;
    closePlayer();
    openWork(t.workId);
  };

  /* 右滑封面进歌词 */
  (function initSwipeLyric() {
    const cov = document.querySelector('.pl-cover');
    if (!cov) return;
    let sx = 0, sy = 0, tracking = false;
    cov.addEventListener('touchstart', e => {
      const p0 = e.touches[0]; sx = p0.clientX; sy = p0.clientY; tracking = true;
    }, { passive: true });
    cov.addEventListener('touchend', e => {
      if (!tracking) return;
      tracking = false;
      const p0 = e.changedTouches[0];
      const dx = p0.clientX - sx, dy = p0.clientY - sy;
      if (dx > 70 && Math.abs(dy) < 70) openLyric();
    }, { passive: true });
  })();

  $('#plSubBtn').onclick = () => {
    const p = $('#subPanel');
    p.classList.toggle('hidden');
    const f = $('#spFont'); if (f) f.textContent = subState.size;
    const o = $('#spOff'); if (o) o.textContent = (subState.offset > 0 ? '+' : '') + subState.offset.toFixed(1) + 's';
  };
  $('#spClose').onclick = () => $('#subPanel').classList.add('hidden');
  $('#spOverlay').onclick = () => toggleOverlay();
  $('#subPanel').onclick = e => {
    const b = e.target.closest('[data-sub]');
    if (b) { setSubSize(subState.size + (b.dataset.sub === '+' ? 1 : -1)); return; }
    const h = e.target.closest('[data-subh]');
    if (h) {
      const cur = subState.h || 0;
      setSubH(h.dataset.subh === '+' ? (cur === 0 ? 80 : cur + 20) : (cur <= 80 ? 0 : cur - 20));
      return;
    }
    const o = e.target.closest('[data-suboff]');
    if (o) { setSubOffset(subState.offset + Number(o.dataset.suboff)); return; }
  };

  $('#plLyricBtn').onclick = () => openLyric();
  $('#lyricClose').onclick = () => closeLyric();
  $('#spPick').onclick = () => pickSubtitle();

  async function pickSubtitle() {
    const t = queue[qi];
    if (!t) return toast('还没开始听呐 (´･_･`)');
    const list = await loadSubList(t.workId);
    if (!list.length) return toast('这作品没带字幕文件 (´-ω-`)');
    openActionSheet(list.map(s => ({
      t: (subState.cur && subState.cur.hash === s.hash ? '✓ ' : '') + s.title,
      f: async () => {
        try { await loadSubContent(s); toast('字幕换好啦 (๑>◡<๑)'); }
        catch (e) { toast('呜…加载失败 (｡•́︿•̀｡) ' + e.message); }
      }
    })));
  }


  function renderQueue() {
    const p = $('#queuePanel');
    p.innerHTML = `<div class="qh" style="display:flex;align-items:center;gap:8px">
      <span style="flex:1">播放队列 · ${queue.length} 段</span>
      <button id="queueClose" class="sp-btn" style="padding:4px 12px;font-size:11.5px">收起</button>
    </div>` +
      queue.map((t, i) => `<div class="tk ${i === qi ? 'playing' : ''}" data-q="${i}">
        <span class="n">${i + 1}</span>
        <span class="nm">${$$ESC(t.title)}</span>
        <span class="d">${fmtDur(t.duration)}</span></div>`).join('');
    const qc = $('#queueClose');
    if (qc) qc.onclick = e => {
      e.stopPropagation();
      queue._panelOpen = false;
      p.classList.add('hidden');
    };
    p.onclick = e => {
      if (e.target.closest('#queueClose')) return;
      const r = e.target.closest('[data-q]'); if (!r) return;
      qi = Number(r.dataset.q); startTrack(); renderQueue();
    };
  }

  function playerOpen() { return !$('#player').classList.contains('hidden'); }
  function openPlayer() {
    if (!queue.length) return;
    $('#player').classList.remove('hidden');
    updatePlayerUI();
  }
  function closePlayer() {
    $('#player').classList.add('hidden');
    queue._panelOpen = false;
    $('#queuePanel').classList.add('hidden');
  }

  /* ══════════════════════════════════════════════════════════
     下载
     ══════════════════════════════════════════════════════════ */
  const dlTask = {};
  function safeName(s) { return String(s).replace(/[\\/:*?"<>|\r\n\t]/g, '_').slice(0, 120); }

  /** 作品对应的下载目录名：{作品id}_{作品名} */
  function workFolder(t) {
    const id = String(t.workId || t.id || '');
    const raw = String(t.workTitle || t.title || '');
    const title = raw.length > 40 ? raw.slice(0, 40) : raw;
    return safeName(`${id}_${title}`);
  }

  function dlUpdate(name, done, total) {
    const bar = $('#dlbar'); if (!bar) return;
    bar.classList.remove('hidden');
    document.body.classList.add('dl-on');
    const pct = total > 0 ? Math.min(100, done / total * 100) : 0;
    $('#dlfill').style.width = (total > 0 ? pct : 30) + '%';
    $('#dltxt').textContent = total > 0
      ? `下载中 ${pct.toFixed(0)}% · ${fmtSize(done)} / ${fmtSize(total)} · ${name.split('/').pop()}`
      : `下载中 ${fmtSize(done)} · ${name.split('/').pop()}`;
  }
  function dlDone(name, ok) {
    const bar = $('#dlbar');
    if (bar) {
      $('#dlfill').style.width = ok ? '100%' : '0%';
      $('#dltxt').textContent = ok ? '✓ 下载完成：' + name.split('/').pop() : '✗ 下载失败：' + name.split('/').pop();
      clearTimeout(dlDone._t);
      dlDone._t = setTimeout(() => {
        bar.classList.add('hidden');
        document.body.classList.remove('dl-on');
      }, ok ? 2200 : 4000);
    }
    toast(ok ? '下载完成' : '下载失败', 1600);
    // 正在看下载相关页面时顺便刷新
    if (ok) {
      if (nav.cur.view === 'downloads') viewDownloads(nav.cur);
      else if (nav.cur.view === 'dlwork') viewDlWork(nav.cur);
    }
  }

  /** 顺带把封面存进作品目录，方便下载页和离线播放显示 */
  function ensureCover(folder, coverUrl) {
    if (!HAS_NATIVE || !coverUrl) return;
    const key = 'cover:' + folder;
    if (dlTask[key]) return;
    dlTask[key] = '1';
    const id = 'cv' + (++seq);
    Fish.download(id, coverUrl, folder + '/cover.jpg');
    setTimeout(() => { delete dlTask[key]; }, 8000);
  }

  function pickDownloadUrl(t, quality) {
    if (quality === 'low' && t.low) return { url: t.low, ext: 'm4a' };
    return { url: t.dlUrl || t.url, ext: (t.raw || '').split('.').pop() || 'm4a' };
  }

  function downloadSub(folder, sub) {
    if (!HAS_NATIVE) return;
    const m = String(sub.title).match(/\.[^.]+$/);
    const ext = m ? m[0] : '.txt';
    const name = folder + '/' + safeName(subKeyOf(sub.title)) + ext;
    const id = 's' + (++seq);
    Fish.download(id, sub.url, name);
  }

  function doDownload(t, opt) {
    if (!HAS_NATIVE) return toast('只能在 App 里用哦 (´-ω-`)下载');
    const q = pickDownloadUrl(t, opt.quality);
    const folder = workFolder(t);
    const name = folder + '/' + safeName(t.title) + '.' + q.ext;
    if (opt.withSub) {
      const sub = matchSubtitle(subState.map[t.workId], t);
      if (sub) downloadSub(folder, sub);
    }
    if (dlTask[name]) return toast('下载中… (*´▽`*)');
    const id = 'd' + (++seq);
    dlTask[name] = id;
    ensureCover(folder, t.cover);
    dlUpdate(name, 0, 0);
    dlHandlers.set(id, (done, total) => dlUpdate(name, done, total));
    Fish.download(id, q.url, name);
    const t0 = Date.now();
    const iv = setInterval(() => {
      const done = checkDownload(name);
      if (done || Date.now() - t0 > 1000 * 60 * 30) {
        clearInterval(iv);
        delete dlTask[name]; dlHandlers.delete(id);
        if (done) dlDone(name, true);
        else dlDone(name, false);
      }
    }, 1500);
  }

  async function askDownload(t) {
    if (!HAS_NATIVE) return toast('只能在 App 里用哦 (´-ω-`)下载');
    await loadSubList(t.workId);
    const subs = subState.map[t.workId] || [];
    const hasSub = !!matchSubtitle(subs, t);
    const items = [];
    if (hasSub) {
      items.push({ t: '音频 + 字幕 · 原始音质', f: () => doDownload(t, { quality: 'high', withSub: true }) });
      items.push({ t: '音频 + 字幕 · 低码率 m4a', f: () => doDownload(t, { quality: 'low', withSub: true }) });
      items.push({ t: '只下载音频 · 原始音质', f: () => doDownload(t, { quality: 'high', withSub: false }) });
      items.push({ t: '只下载音频 · 低码率 m4a', f: () => doDownload(t, { quality: 'low', withSub: false }) });
    } else {
      items.push({ t: '原始音质（WAV，大）', f: () => doDownload(t, { quality: 'high', withSub: false }) });
      items.push({ t: '低码率（m4a，省流量）', f: () => doDownload(t, { quality: 'low', withSub: false }) });
    }
    openActionSheet(items);
  }

  async function askDownloadAll(w) {
    const list = workTracks[w.id];
    if (!list || !list.length) return toast('章节还在加载啦 (´･_･`)');
    await loadSubList(w.id);
    const hasSub = (subState.map[w.id] || []).length > 0;
    const run = (q, sub) => list.forEach((t, i) => setTimeout(() => doDownload(t, { quality: q, withSub: sub }), i * 500));
    const items = [];
    if (hasSub) {
      items.push({ t: `整部 ${list.length} 段 + 字幕 · 原始音质`, f: () => run('high', true) });
      items.push({ t: `整部 ${list.length} 段 + 字幕 · 低码率 m4a`, f: () => run('low', true) });
      items.push({ t: `整部 ${list.length} 段 · 只下音频（原始）`, f: () => run('high', false) });
      items.push({ t: `整部 ${list.length} 段 · 只下音频（低码率）`, f: () => run('low', false) });
    } else {
      items.push({ t: `整部 ${list.length} 段 · 原始音质（WAV）`, f: () => run('high', false) });
      items.push({ t: `整部 ${list.length} 段 · 低码率 m4a`, f: () => run('low', false) });
    }
    openActionSheet(items);
  }

  function downloadTrack(t) { return askDownload(t); }

  function checkDownload(name) {
    try {
      const arr = jparse(Fish.listDownloads(), []);
      return arr.some(f => f.name === name);
    } catch (e) { return false; }
  }

  function downloadAll(w) { return askDownloadAll(w); }

  /* ══════════════════════════════════════════════════════════
     收藏 / 我的
     ══════════════════════════════════════════════════════════ */
  function viewLibrary(cur) {
    if (!TOKEN) {
      view.innerHTML = `<div class="empty">
        <svg viewBox="0 0 24 24"><path d="M12 20s-7.5-4.6-9.3-9A5.2 5.2 0 0 1 12 6.2 5.2 5.2 0 0 1 21.3 11c-1.8 4.4-9.3 9-9.3 9z"/></svg>
        <p>登录后可以查看收藏夹<br>收藏会同步到 asmr-300 账号</p>
        <button class="btn primary" style="margin-top:18px" id="libLogin">登录账号</button></div>`;
      $('#libLogin').onclick = openLogin;
      return;
    }
    view.innerHTML = `<div id="libBody"></div>`;
    loadPlaylistsView();
  }

  function plIconHTML(pl, cover) {
    const isMark = pl.name === SYS_MARK, isLike = pl.name === SYS_LIKE, isLater = pl.name === LATER_NAME;
    if (cover) {
      return `<div class="rc pl-cover-ic">
        <img src="${$$ESC(cover)}" alt="" loading="lazy" decoding="async"
          onerror="this.style.display='none'">
      </div>`;
    }
    const bg = isMark ? 'linear-gradient(135deg,#ff5c8a,#ff8a5c)'
      : isLike ? 'linear-gradient(135deg,#7c6cff,#a06cff)'
        : isLater ? 'linear-gradient(135deg,#28c76f,#7bd63a)'
          : 'linear-gradient(135deg,#2b3040,#3a4155)';
    const svg = isMark
      ? '<path d="M12 20s-7.5-4.6-9.3-9A5.2 5.2 0 0 1 12 6.2 5.2 5.2 0 0 1 21.3 11c-1.8 4.4-9.3 9-9.3 9z"/>'
      : isLike ? '<path d="M7 22V11l6-8 1.2 1.2a2 2 0 0 1 .5 1.7L13.8 10H20a2 2 0 0 1 2 2.3l-1.4 7A3 3 0 0 1 17.6 22z"/>'
        : isLater ? '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'
          : '<path d="M4 6h16M4 12h16M4 18h10"/>';
    return `<div class="rc" style="display:grid;place-items:center;background:${bg};color:#fff">
      <svg viewBox="0 0 24 24" style="width:24px;height:24px">${svg}</svg></div>`;
  }

  async function loadPlaylistsView() {
    const b = $('#libBody'); if (!b) return;
    b.innerHTML = '<div class="loadmore">加载中…</div>';
    try {
      const pls = await getPlaylists(true);
      const hasLater = pls.some(p => p.name === LATER_NAME);
      // 并行取每个收藏夹的第一个作品封面
      const dToday = (dailyStore()[todayStr()] || [])[0];
      const dailyTopCover = dToday && dToday.cover ? dToday.cover : '';
      const covMap = {};
      await Promise.all(pls.map(async p => {
        try {
          const d = await getPlaylistWorks(p.id, 1, 1);
          const w = (d.works || [])[0];
          if (w) covMap[p.id] = coverSmall(w);
        } catch (e) { }
      }));
      if (!pls.length && hasLater) {
        b.innerHTML = '<div class="empty"><p>还没有收藏夹</p></div>';
      } else {
        b.innerHTML = `<div class="rows" id="plRows">
          <div class="row" id="rowDaily" style="margin-bottom:2px">
            ${dailyTopCover ? `<div class="rc pl-cover-ic"><img src="${$$ESC(dailyTopCover)}" alt="" loading="lazy"
              decoding="async" onerror="this.style.display='none'"></div>`
          : `<div class="rc" style="display:grid;place-items:center;background:linear-gradient(135deg,#ff8a3d,#ff5c8a);color:#fff">
              <svg viewBox="0 0 24 24" style="width:24px;height:24px"><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/><circle cx="12" cy="12" r="3.4"/></svg></div>`}
            <div class="rt">
              <div class="a">每日三十</div>
              <div class="b">每天挑 30 个新作品 · 不重复推荐</div>
            </div>
            <div class="rx" style="font-size:18px">›</div>
          </div>
          ${pls.map(p => `<div class="row" data-pl="${p.id}" data-name="${$$ESC(p.name)}">
            ${plIconHTML(p, covMap[p.id])}
            <div class="rt">
              <div class="a">${$$ESC(plName(p))}</div>
              <div class="b">${p.works_count || 0} 个作品${p.description ? ' · ' + $$ESC(p.description) : ''}</div>
            </div>
            <div class="rx" style="font-size:18px">›</div>
          </div>`).join('')}
          ${hasLater ? '' : `<div class="row" id="rowLaterGhost">
            <div class="rc" style="display:grid;place-items:center;background:linear-gradient(135deg,#1f4a32,#2c5f3f);color:#8fe3ae">
              <svg viewBox="0 0 24 24" style="width:24px;height:24px"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg></div>
            <div class="rt">
              <div class="a">${LATER_NAME}</div>
              <div class="b">还没建立 · 点一下创建</div>
            </div>
            <div class="rx" style="font-size:18px">›</div>
          </div>`}
        </div>`;
        $('#plRows').onclick = e => {
          if (e.target.closest('#rowDaily')) {
            nav.push({ view: 'daily', title: '每日三十' });
            return;
          }
          if (e.target.closest('#rowLaterGhost')) { createLaterPlaylist(); return; }
          const r = e.target.closest('[data-pl]'); if (!r) return;
          nav.push({ view: 'playlist', id: r.dataset.pl, name: r.dataset.name, title: '收藏夹' });
        };
      }
      b.insertAdjacentHTML('beforeend', `<div style="padding:14px 14px 20px">
        <button class="btn ghost block" id="btnNewPl">+ 新建收藏夹</button></div>`);
      $('#btnNewPl').onclick = () => openPrompt('新建收藏夹', '给收藏夹起个名字', async name => {
        try {
          await api('POST', '/api/playlist/create-playlist', { name, privacy: 0, locale: '', description: '' });
          plCache = null; toast('建好啦 (*´▽`*)'); loadPlaylistsView();
        } catch (e) { toast('没能创建 (｡•́︿•̀｡) ' + e.message); }
      });
    } catch (e) {
      b.innerHTML = `<div class="empty"><p>加载失败：${$$ESC(e.message)}</p></div>`;
    }
  }

  async function createLaterPlaylist() {
    try {
      await laterPlaylistId();
      plCache = null;
      toast('建好啦「' + LATER_NAME + '」');
      loadPlaylistsView();
    } catch (e) { toast('没能创建 (｡•́︿•̀｡) ' + e.message); }
  }

  async function viewPlaylist(cur) {
    view.innerHTML = '<div class="loadmore">加载中…</div>';
    try {
      const data = await getPlaylistWorks(cur.id);
      const list = data.works || [];
      $('#tbTitle').textContent = plName({ name: cur.name });
      if (!list.length) {
        view.innerHTML = `<div class="empty"><p>这个收藏夹还是空的<br>在作品页点心形按钮收藏</p></div>`;
        return;
      }
      view.innerHTML = `<div class="sec"><h3>${list.length} 个作品</h3>
        <span class="more" id="plEdit">编辑</span></div>
        <div id="plFeed">${feedHTML(list)}</div>
        <div id="plBulk" class="bulkbar hidden">
          <span id="plBulkCount">已选 0</span>
          <button id="plBulkDl">下载</button>
          <button id="plBulkDel">移除</button>
          <button id="plBulkCancel">取消</button>
        </div>`;
      let editMode = false;
      const sel = new Set();
      const paint = () => {
        $$('#plFeed [data-id]').forEach(c => {
          c.classList.toggle('sel', editMode && sel.has(Number(c.dataset.id)));
        });
        const bc = $('#plBulkCount');
        if (bc) bc.textContent = '已选 ' + sel.size;
      };
      $('#plFeed').onclick = e => {
        const fav = e.target.closest('[data-fav]');
        if (fav) { e.stopPropagation(); quickAdd(Number(fav.dataset.fav), 'fav'); return; }
        const later = e.target.closest('[data-later]');
        if (later) { e.stopPropagation(); quickAdd(Number(later.dataset.later), 'later'); return; }
        const c = e.target.closest('[data-id]');
        if (!c) return;
        const id = Number(c.dataset.id);
        if (editMode) {
          if (sel.has(id)) sel.delete(id); else sel.add(id);
          paint();
        } else openWork(id);
      };
      $('#plEdit').onclick = () => {
        editMode = !editMode;
        $('#plEdit').textContent = editMode ? '完成' : '编辑';
        $('#plBulk').classList.toggle('hidden', !editMode);
        if (!editMode) sel.clear();
        paint();
      };
      $('#plBulkCancel').onclick = () => {
        editMode = false; sel.clear();
        $('#plEdit').textContent = '编辑';
        $('#plBulk').classList.add('hidden');
        paint();
      };
      $('#plBulkDl').onclick = () => {
        if (!sel.size) return toast('先挑几个作品嘛 (´･ω･`)');
        const works = Array.from(sel).map(id => {
          const c = $$('#plFeed .card').find(x => Number(x.dataset.id) === id);
          const title = c ? ((c.querySelector('.t') || {}).textContent || '') : '';
          return { id, title: title.trim() };
        });
        const n = works.length;
        openActionSheet([
          { t: `下载选中 ${n} 个作品 · 原始音质`, f: () => batchDownloadWorks(works, 'high') },
          { t: `下载选中 ${n} 个作品 · 低码率`, f: () => batchDownloadWorks(works, 'low') }
        ]);
      };
      $('#plBulkDel').onclick = async () => {
        if (!sel.size) return toast('先挑几个作品嘛 (´･ω･`)');
        const n = sel.size;
        try {
          await api('POST', '/api/playlist/remove-works-from-playlist', { id: cur.id, works: Array.from(sel) });
          plCache = null;
          marksLoaded = false;
          toast('移掉 ' + n + ' 个');
          render();
        } catch (e) { toast('没能移除 (｡•́︿•̀｡) ' + e.message); }
      };
    } catch (e) {
      view.innerHTML = `<div class="empty"><p>加载失败：${$$ESC(e.message)}</p></div>`;
    }
  }

  const SUB_FILE_RE = /\.(vtt|srt|lrc|ass|ssa|sbv|sub|ttml|dfxp|json|txt)$/i;
  const COVER_FILE_RE = /^cover\.(jpe?g|png|webp)$/i;

  function dlGroupData() {
    const arr = jparse(Fish.listDownloads(), []);
    const covers = {};
    const files = [];
    arr.forEach(f => {
      if (COVER_FILE_RE.test(f.base || f.name || '')) covers[f.folder || ''] = f.path;
      else files.push(f);
    });
    const groups = new Map();
    files.forEach(f => {
      const k = f.folder || '';
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(f);
    });
    return { groups, covers, arr };
  }

  function folderMeta(k) {
    const m = String(k).match(/^(\d+)_(.*)$/);
    return { id: m ? m[1] : '', title: m ? m[2] : (k || '未整理') };
  }

  function viewDownloads(cur) {
    if (!HAS_NATIVE) { view.innerHTML = '<div class="empty"><p>仅 App 内支持</p></div>'; return; }
    const { groups, covers, arr } = dlGroupData();
    const path = (typeof Fish.downloadDir === 'function') ? Fish.downloadDir() : '';
    const audioAll = arr.filter(f => !COVER_FILE_RE.test(f.base || '') && !SUB_FILE_RE.test(f.base || ''));
    const totalSize = arr.filter(f => !COVER_FILE_RE.test(f.base || '')).reduce((s, x) => s + x.size, 0);
    view.innerHTML = `
      <div class="dl-summary">
        <div class="dl-sum-left">
          <div class="dl-sum-big">${audioAll.length} 段 · ${fmtSize(totalSize)}</div>
          <div class="dl-sum-path" id="dlPath">${$$ESC(path || '应用私有目录')}</div>
        </div>
        <button class="btn" id="btnDlPath">${path ? '复制路径' : '—'}</button>
      </div>
      <div id="dlBody"></div>`;
    const btnP = $('#btnDlPath');
    if (btnP) btnP.onclick = () => { if (path) copy(path); };
    const b = $('#dlBody');
    if (!groups.size) {
      b.innerHTML = '<div class="empty" style="padding:26px"><p>还没有手动下载的作品</p></div>';
    }

    const maxMt = k => Math.max.apply(null, groups.get(k).map(x => x.mtime));
    const keys = Array.from(groups.keys()).sort((a, c) => maxMt(c) - maxMt(a));
    if (keys.length) b.insertAdjacentHTML('beforeend', `<div class="rows" id="dlRows">${keys.map(k => {
      const files = groups.get(k);
      const audios = files.filter(f => !SUB_FILE_RE.test(f.base || ''));
      const subsN = files.length - audios.length;
      const { id, title } = folderMeta(k);
      const size = files.reduce((s, x) => s + x.size, 0);
      const cov = covers[k];
      return `<div class="row" data-folder="${$$ESC(k)}">
        <div class="rc" style="overflow:hidden">${cov
          ? `<img src="file://${$$ESC(cov)}" style="width:100%;height:100%;object-fit:cover" onerror="this.style.display='none'">`
          : '<div style="width:100%;height:100%;background:var(--card2)"></div>'}</div>
        <div class="rt">
          <div class="a">${$$ESC(title)}</div>
          <div class="b">${id ? '作品 ' + id + ' · ' : ''}${audios.length} 段${subsN ? ' · 含字幕' : ''} · ${fmtSize(size)}</div>
        </div>
        <div class="rx" style="font-size:18px">›</div>
      </div>`;
    }).join('')}</div>`);
    const dlRowsEl = $('#dlRows');
    if (dlRowsEl) dlRowsEl.onclick = e => {
      const r = e.target.closest('[data-folder]');
      if (!r) return;
      nav.push({ view: 'dlwork', folder: r.dataset.folder, title: folderMeta(r.dataset.folder).title });
    };

  }

  function viewDlWork(cur) {
    const folder = cur.folder || '';
    const arr = jparse(Fish.listDownloads(), []).filter(f => (f.folder || '') === folder);
    const cover = arr.find(f => COVER_FILE_RE.test(f.base || ''));
    const subs = arr.filter(f => SUB_FILE_RE.test(f.base || ''));
    const audios = arr.filter(f => !COVER_FILE_RE.test(f.base || '') && !SUB_FILE_RE.test(f.base || ''));
    const { id, title } = folderMeta(folder);
    const total = arr.reduce((s, x) => s + x.size, 0);

    view.innerHTML = `
      <div class="sub-hero">
        ${cover ? `<img src="file://${$$ESC(cover.path)}" onerror="this.style.visibility='hidden'">`
        : '<div style="width:64px;height:86px;border-radius:10px;background:var(--card2)"></div>'}
        <div style="flex:1;min-width:0">
          <div class="sh-t">${$$ESC(title)}</div>
          <div class="sh-s">${id ? '作品 ' + id + ' · ' : ''}${audios.length} 段${subs.length ? ' · ' + subs.length + ' 条字幕' : ''} · ${fmtSize(total)}</div>
        </div>
        <button class="dl-del" id="dlClearAll">清空</button>
      </div>
      <div class="tracks" id="dlFiles" style="padding:6px 8px">
        ${audios.length ? audios.map(f => {
      const base = String(f.base || f.name).replace(/\.[^.]+$/, '');
      const hasSub = subs.some(s => subKeyOf(s.base) === subKeyOf(f.base));
      return `<div class="tk" data-path="${$$ESC(f.path)}" data-cover="${$$ESC(cover ? cover.path : '')}">
            <span class="n" style="width:26px">
              <svg viewBox="0 0 24 24" style="width:17px;height:17px"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>
            </span>
            <span class="nm">${$$ESC(base)}${hasSub ? '<i class="subdot"></i>' : ''}</span>
            <span class="d">${fmtSize(f.size)}</span>
            <span class="dl" data-del="${$$ESC(f.path)}">
              <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>
            </span>
          </div>`;
    }).join('') : '<div class="loadmore">这个目录里没有音频</div>'}
      </div>`;

    const clearBtn = $('#dlClearAll');
    if (clearBtn) clearBtn.onclick = () => openActionSheet([{
      t: `删除整部（${audios.length} 个音频 + 字幕 + 封面）`, f: () => {
        arr.forEach(f => Fish.deleteDownload(f.path));
        toast('删掉啦 (・∀・)');
        nav.back();
      }
    }]);

    $('#dlFiles').onclick = e => {
      const del = e.target.closest('[data-del]');
      if (del) {
        e.stopPropagation();
        openActionSheet([{ t: '删除这个文件', f: () => { Fish.deleteDownload(del.dataset.del); viewDlWork(cur); } }]);
        return;
      }
      const tk = e.target.closest('[data-path]');
      if (!tk) return;
      playLocal(tk.dataset.path, tk.dataset.cover);
    };
  }

  function playCacheWork(wid, files, meta) {
    const items = files.filter(f => {
      const m = meta[f.key] || {};
      const w = m.workId || Number(String(f.key).split('_')[0]) || 0;
      return w === wid;
    });
    if (!items.length) return;
    items.sort((a, b) => String(a.f.name).localeCompare(String(b.f.name), 'zh'));
    const first = items[0].m || {};
    const wTitle = first.workTitle || (wid ? '作品 ' + wid : '播放缓存');
    queue = items.map(it => ({
      hash: it.f.path,
      title: (it.m && it.m.title) || it.f.key,
      url: 'file://' + it.f.path,
      workId: wid || undefined,
      workTitle: wTitle,
      cover: first.cover || '',
      duration: 0
    }));
    queue.workTitle = wTitle;
    qi = 0;
    startTrack();
    openPlayer();
  }

  function playCacheItem(d) {
    const workId = Number(d.cwork) || 0;
    const item = {
      hash: d.cpath,
      title: d.ctitle || '',
      url: 'file://' + d.cpath,
      workId: workId || undefined,
      workTitle: d.cworktitle || '播放缓存',
      cover: d.ccover || '',
      duration: 0
    };
    queue = [item];
    queue.workTitle = item.workTitle;
    qi = 0;
    startTrack();
    openPlayer();
  }

  function loadLocalSubtitle(path) {
    if (!HAS_NATIVE || typeof Fish.readText !== 'function') return toast('这里用不了这个功能 (´-ω-`)');
    const txt = Fish.readText(path);
    if (!txt) return toast('读不出来 (｡•́︿•̀｡)');
    const cues = parseSubtitle(txt);
    if (!cues.length) return toast('字幕读不出来 (｡•́︿•̀｡)');
    const name = path.split(/[\\/]/).pop();
    subState.cur = { title: name, url: 'local:' + path, hash: path };
    subState.cues = cues;
    subState.idx = -2;
    subState.on = true;
    setPref('sub_on', '1');
    renderSub();
    toast('字幕加载好啦 · ' + cues.length + ' 条');
  }

  function playLocal(path, cover) {
    const folder = path.split(/[\\/]/).slice(-2)[0] || '';
    const meta = folderMeta(folder);
    const arr = HAS_NATIVE ? jparse(Fish.listDownloads(), []) : [];
    let list = arr
      .filter(f => (f.folder || '') === folder
        && !COVER_FILE_RE.test(f.base || '')
        && !SUB_FILE_RE.test(f.base || ''))
      .sort((a, b) => String(a.base || a.name).localeCompare(String(b.base || b.name), 'zh'))
      .map(f => ({
        hash: f.path,
        title: String(f.base || f.name).replace(/\.[^.]+$/, ''),
        url: 'file://' + f.path,
        workTitle: meta.title,
        cover: cover ? 'file://' + cover : '',
        duration: 0
      }));
    if (!list.length) {
      list = [{
        hash: path,
        title: path.split(/[\\/]/).pop().replace(/\.[^.]+$/, ''),
        url: 'file://' + path,
        workTitle: meta.title,
        cover: cover ? 'file://' + cover : '',
        duration: 0
      }];
    }
    queue = list;
    queue.workTitle = meta.title;
    qi = Math.max(0, list.findIndex(x => x.hash === path));
    startTrack();
    openPlayer();
  }

  /* ══════════════════════════════════════════════════════════
     设置
     ══════════════════════════════════════════════════════════ */
  function swHTML(on) { return `<span class="sw ${on ? 'on' : ''}"></span>`; }


  function viewSettings(cur) {
    const recCount = Object.keys(progressMap).length;
    view.innerHTML = `
      <div class="set-group" style="margin-top:8px">
        <div class="set-item" id="meAccount" style="padding:18px 16px">
          ${TOKEN
        ? `<div class="avatar">${$$ESC((USER && (USER.name || USER.username) || 'U').slice(0, 1).toUpperCase())}</div>
               <div class="k"><div style="font-weight:650">${$$ESC((USER && (USER.name || USER.username)) || '已登录')}</div>
               <div class="dim" style="font-size:12px;margin-top:3px">已同步收藏与播放列表</div></div>`
        : `<div class="avatar" style="background:var(--card2);color:var(--dim)">?</div>
               <div class="k"><div style="font-weight:650">未登录</div>
               <div class="dim" style="font-size:12px;margin-top:3px">登录后可收藏、同步</div></div>`}
        </div>
      </div>

      <div class="set-group">
        <div class="set-item" id="meHistory">
          <span class="k">播放记录</span><span class="v">${recCount ? recCount + ' 条' : '暂无'}</span>
        </div>
        <div class="set-item" id="meDownloads">
          <span class="k">下载管理</span><span class="v">${downloadCount()}</span>
        </div>
      </div>

      <div class="set-group">
        <div class="set-item" id="mePrefs">
          <span class="k">设置</span><span class="v">外观 · 播放 · 字幕 · 网络</span>
        </div>
      </div>

      <div class="set-group">
        <div class="set-item" id="meAbout"><span class="k">关于</span><span class="v">绵音 v1.0</span></div>
        ${TOKEN ? `<div class="set-item" id="meLogout" style="color:var(--danger)"><span class="k">退出登录</span></div>` : ''}
      </div>

      <div style="text-align:center;color:var(--dim2);font-size:11.5px;padding:22px 20px 10px;line-height:1.7">
        内容来自 asmr-300.com，仅供个人学习使用<br>本应用与站点官方无关
      </div>`;

    $('#meAccount').onclick = () => { if (!TOKEN) openLogin(); };
    $('#meHistory').onclick = () => nav.push({ view: 'history' });
    $('#meDownloads').onclick = () => nav.push({ view: 'downloads' });
    $('#mePrefs').onclick = () => nav.push({ view: 'prefs' });
    $('#meAbout').onclick = () => openActionSheet([
      { t: '访问 asmr-300.com', f: () => { location.href = 'https://asmr-300.com/'; } },
      { t: '测试当前线路', f: () => { testAPI(); } }
    ]);
    const lo = $('#meLogout');
    if (lo) lo.onclick = () => {
      TOKEN = ''; USER = null; setPref('token', ''); setPref('user', 'null');
      plCache = null; markIdCache = null; laterIdCache = null;
      toast('拜拜啦～ (´▽`♪)'); render();
    };
  }

  function viewHistory(cur) {
    const keys = Object.keys(progressMap)
      .filter(k => progressMap[k] && progressMap[k].t)
      .sort((a, b) => (progressMap[b].t || 0) - (progressMap[a].t || 0));
    if (!keys.length) {
      view.innerHTML = `<div class="empty">
        <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>
        <p>还没有播放记录<br>开启「继续播放」后会自动记录</p></div>`;
      return;
    }
    view.innerHTML = `<div class="sec"><h3>播放记录</h3>
        <span class="more" id="histClearAll">清空</span></div>
      <div class="rows" id="histRows">${keys.map(k => {
      const r = progressMap[k] || {};
      const pct = r.dur ? Math.min(100, (r.pos / r.dur) * 100) : 0;
      const cover = r.cover || '';
      return `<div class="row" data-hist="${$$ESC(k)}">
          <div class="rc" style="overflow:hidden">${cover
          ? `<img src="${$$ESC(cover)}" style="width:100%;height:100%;object-fit:cover" onerror="this.style.display='none'">`
          : '<div style="width:100%;height:100%;background:var(--card2)"></div>'}</div>
          <div class="rt">
            <div class="a">${$$ESC(r.workTitle || r.title || ('作品 ' + k))}</div>
            <div class="b">${$$ESC(String(r.title || '').slice(0, 20))} · ${fmtDur(r.pos)} / ${fmtDur(r.dur)}</div>
            <div class="prog-line"><i style="width:${pct}%"></i></div>
          </div>
          <div class="rx" data-hdel="${$$ESC(k)}" style="font-size:15px;padding:8px">✕</div>
        </div>`;
    }).join('')}</div>`;
    $('#histClearAll').onclick = () => openActionSheet([{
      t: '清空全部播放记录', f: () => { clearAllProgress(); render(); toast('清空啦 (・∀・)'); }
    }]);
    $('#histRows').onclick = e => {
      const del = e.target.closest('[data-hdel]');
      if (del) {
        e.stopPropagation();
        clearOneProgress(del.dataset.hdel);
        render();
        return;
      }
      const row = e.target.closest('[data-hist]');
      if (!row) return;
      openWork(Number(row.dataset.hist));
    };
  }

  function viewPrefs(cur) {
    const mirror = MIRRORS.find(m => m.api === API) || MIRRORS[0];
    const recCount = Object.keys(progressMap).length;
    const dlPath = (HAS_NATIVE && typeof Fish.downloadDir === 'function') ? Fish.downloadDir() : '';
    view.innerHTML = `
      <div class="set-group-title">外观</div>
      <div class="set-group">
        <div class="set-item" id="setTheme"><span class="k">界面配色</span><span class="v">${THEME_NAMES[THEME] || '跟随系统'}</span></div>
        <div class="set-item" id="setLayout"><span class="k">列表布局</span><span class="v">${LAYOUT_NAMES[LAYOUT] || '卡片 · 两列'}</span></div>
      </div>

      <div class="set-group-title">播放</div>
      <div class="set-group">
        <div class="set-item" id="setSafe"><span class="k">播放前确认（防社死）</span>${swHTML(SAFE_PLAY)}</div>
        <div class="set-item" id="setProgress"><span class="k">继续播放</span>${swHTML(PROGRESS_ON)}</div>
        <div class="set-item" id="setClearProg"><span class="k">清除播放记录</span><span class="v">${recCount} 条</span></div>
        <div class="set-item" id="setQuality"><span class="k">播放音质</span><span class="v">${QUALITY === 'low' ? '低码率 m4a' : '原始码率'}</span></div>
        <div class="set-item" id="setCache"><span class="k">播放时自动下载</span>${swHTML(CACHE_ON)}</div>
        <div class="set-item" id="setPhonePause"><span class="k">来电时自动暂停</span>${swHTML(PHONE_PAUSE)}</div>
        <div class="set-item" id="setCacheClear"><span class="k">自动下载占用</span><span class="v" id="cacheSize">${cacheSizeText()}</span></div>
        <div class="set-item" id="setDlDir"><span class="k">下载目录</span><span class="v">${$$ESC(dlDirText())}</span></div>
      </div>

      <div class="set-group-title">字幕</div>
      <div class="set-group">
        <div class="set-item" id="setSubOn"><span class="k">显示字幕</span>${swHTML(subState.on)}</div>
        <div class="set-item" id="setSubAuto"><span class="k">自动匹配字幕</span>${swHTML(SUB_AUTO)}</div>
        <div class="set-item" id="setSubSize"><span class="k">字幕字号</span><span class="v">${subState.size} px</span></div>
        <div class="set-item" id="setSubH"><span class="k">字幕框高度</span><span class="v">${subState.h > 0 ? subState.h + ' px' : '自动'}</span></div>
        <div class="set-item" id="setSubOffset"><span class="k">同步偏移</span><span class="v">${(subState.offset > 0 ? '+' : '') + subState.offset.toFixed(1)} s</span></div>
        <div class="set-item" id="setOverlay"><span class="k">外部悬浮显示</span>${swHTML(subState.overlay)}</div>
      </div>

      <div class="set-group-title">下载</div>
      <div class="set-group">
        <div class="set-item" id="setDownloads"><span class="k">下载管理</span><span class="v">${downloadCount()}</span></div>
        <div class="set-item" id="setDlPath"><span class="k">存储位置</span><span class="v">${dlPath ? '复制路径' : '—'}</span></div>
      </div>

      <div class="set-group-title">网络</div>
      <div class="set-group">
        <div class="set-item" id="setMirror"><span class="k">API 线路</span><span class="v">${$$ESC(mirror.name)}</span></div>
      </div>

      <div class="set-group-title">其他</div>
      <div class="set-group">
        <div class="set-item" id="setAbout"><span class="k">关于</span><span class="v">v1.0 · 非官方客户端</span></div>
        ${TOKEN ? `<div class="set-item" id="setLogout" style="color:var(--danger)"><span class="k">退出登录</span></div>` : ''}
      </div>

      <div style="text-align:center;color:var(--dim2);font-size:11.5px;padding:22px 20px 10px;line-height:1.7">
        内容来自 asmr-300.com，仅供个人学习使用<br>本应用与站点官方无关
      </div>`;

    $('#setTheme').onclick = () => {
      openActionSheet(Object.keys(THEME_NAMES).map(k => ({
        t: (k === THEME ? '✓ ' : '') + THEME_NAMES[k],
        f: () => { THEME = k; setPref('theme', k); applyTheme(); render(); toast('配色：' + THEME_NAMES[k]); }
      })));
    };
    $('#setLayout').onclick = () => {
      openActionSheet(Object.keys(LAYOUT_NAMES).map(k => ({
        t: (k === LAYOUT ? '✓ ' : '') + LAYOUT_NAMES[k],
        f: () => { LAYOUT = k; setPref('layout', k); render(); toast('布局：' + LAYOUT_NAMES[k]); }
      })));
    };
    $('#setDlDir').onclick = () => {
      if (!HAS_NATIVE || typeof Fish.pickDownloadDir !== 'function') return toast('只能在 App 里用哦 (´-ω-`)');
      openActionSheet([
        { t: '选择文件夹…', f: () => {
            try { Fish.pickDownloadDir(); } catch (e) { }
            toast('选好就存这儿啦 (*´▽`*)');
            [1500, 3500, 6000].forEach(ms => setTimeout(() => {
              if (nav.cur && nav.cur.view === 'prefs') render();
            }, ms));
          } },
        { t: '恢复默认（应用私有目录）', f: () => {
            try { Fish.prefsSet('tree_uri', ''); } catch (e) { }
            render();
            toast('回到默认目录咯 (・ω・)');
          } }
      ]);
    };
    $('#setPhonePause').onclick = () => {
      PHONE_PAUSE = !PHONE_PAUSE;
      setPref('phone_pause', PHONE_PAUSE ? '1' : '0');
      render();
      toast(PHONE_PAUSE ? '来电时会暂停' : '来电不会暂停');
    };
    $('#setCache').onclick = () => {
      CACHE_ON = !CACHE_ON;
      setPref('cache_on', CACHE_ON ? '1' : '0');
      render();
      toast(CACHE_ON ? '播放时会缓存到本地' : '已关闭本地缓存');
    };
    $('#setCacheClear').onclick = () => {
      openActionSheet([{
        t: '清空自动下载的文件（' + cacheSizeText() + '）', f: () => {
          try {
            const arr = jparse(Fish.listDownloads(), []);
            arr.forEach(f => {
              if (!SUB_FILE_RE.test(f.base || '') && !COVER_FILE_RE.test(f.base || '')) {
                try { Fish.deleteDownload(f.path); } catch (e) { }
              }
            });
          } catch (e) { }
          render();
          toast('自动下载的都清掉啦 (๑•ᴗ•๑)');
        }
      }]);
    };
    $('#setSafe').onclick = () => {
      SAFE_PLAY = !SAFE_PLAY;
      setPref('safe_play', SAFE_PLAY ? '1' : '0');
      render();
      toast(SAFE_PLAY ? '播放前会弹提示' : '已关闭播放提示');
    };
    $('#setProgress').onclick = () => {
      PROGRESS_ON = !PROGRESS_ON;
      setPref('progress_on', PROGRESS_ON ? '1' : '0');
      render();
      toast(PROGRESS_ON ? '已开启继续播放' : '已关闭继续播放');
    };
    $('#setClearProg').onclick = () => openActionSheet([{
      t: `清除全部 ${recCount} 条播放记录`, f: () => { clearAllProgress(); render(); toast('清除啦 (・∀・)'); }
    }]);
    $('#setQuality').onclick = () => {
      openActionSheet([
        { t: (QUALITY === 'high' ? '✓ ' : '') + '原始码率', f: () => { QUALITY = 'high'; setPref('quality', 'high'); render(); } },
        { t: (QUALITY === 'low' ? '✓ ' : '') + '低码率 m4a（省流量）', f: () => { QUALITY = 'low'; setPref('quality', 'low'); render(); } },
      ]);
    };
    $('#setSubOn').onclick = () => { toggleSubLayer(); render(); };
    $('#setSubAuto').onclick = () => {
      SUB_AUTO = !SUB_AUTO;
      setPref('sub_auto', SUB_AUTO ? '1' : '0');
      render();
      toast(SUB_AUTO ? '已开启自动匹配字幕' : '已关闭自动匹配字幕');
    };
    $('#setSubSize').onclick = () => {
      openActionSheet([13, 15, 16, 18, 20, 22, 24, 28, 32].map(v => ({
        t: (v === subState.size ? '✓ ' : '') + v + ' px',
        f: () => { setSubSize(v); render(); }
      })));
    };
    $('#setSubH').onclick = () => {
      openActionSheet([0, 60, 80, 100, 130, 160, 200, 260].map(v => ({
        t: (v === (subState.h || 0) ? '✓ ' : '') + (v === 0 ? '自动' : v + ' px'),
        f: () => { setSubH(v); render(); }
      })));
    };
    $('#setSubOffset').onclick = () => {
      openActionSheet([-2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2].map(v => ({
        t: (Math.abs(v - subState.offset) < 0.01 ? '✓ ' : '') + (v > 0 ? '+' : '') + v.toFixed(1) + ' s',
        f: () => { setSubOffset(v); render(); }
      })));
    };
    $('#setOverlay').onclick = () => {
      toggleOverlay();
      setTimeout(() => { if (nav.cur.view === 'settings') render(); }, 700);
    };
    $('#setDownloads').onclick = () => { nav.push({ view: 'downloads' }); };
    $('#setDlPath').onclick = () => { if (dlPath) copy(dlPath); else toast('只能在 App 里用哦 (´-ω-`)'); };
    $('#setMirror').onclick = () => {
      openActionSheet(MIRRORS.map(m => ({
        t: (m.api === API ? '✓ ' : '') + m.name,
        f: () => { API = m.api; setPref('api', API); render(); toast('切到 ' + m.name); }
      })));
    };
    $('#setAbout').onclick = () => openActionSheet([
      { t: '访问 asmr-300.com', f: () => { location.href = 'https://asmr-300.com/'; } },
      { t: '测试当前线路', f: () => { testAPI(); } }
    ]);
    const lo = $('#setLogout');
    if (lo) lo.onclick = () => {
      TOKEN = ''; USER = null; setPref('token', ''); setPref('user', 'null');
      plCache = null; markIdCache = null; laterIdCache = null;
      toast('拜拜啦～ (´▽`♪)'); render();
    };
  }

  function cacheSizeText() {
    if (!HAS_NATIVE || typeof Fish.listDownloads !== 'function') return '—';
    try {
      const arr = jparse(Fish.listDownloads(), []);
      const files = arr.filter(f => !SUB_FILE_RE.test(f.base || '') && !COVER_FILE_RE.test(f.base || ''));
      if (!files.length) return '空';
      return files.length + ' 段 · ' + fmtSize(files.reduce((s, x) => s + x.size, 0));
    } catch (e) { return '—'; }
  }

  /* ── 每日三十 ── */
  function todayStr() {
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  let DAILY_EXCLUDE = jparse(prefs('daily_exclude', '[]'), []);
  let DAILY_INCLUDE = jparse(prefs('daily_include', '{}'), {}) || {};
  let DAILY_SUB_ONLY = prefs('daily_sub_only', '0') === '1';

  function dailyStore() { return jparse(prefs('daily30', '{}'), {}); }

  function dailyPack(w) {
    return {
      id: w.id, title: w.title, cover: coverSmall(w),
      duration: w.duration || 0, nsfw: !!w.nsfw, has_subtitle: !!w.has_subtitle,
      tags: (w.tags || []).map(x => x.name)
    };
  }

  function dailyBlocked(w) {
    if (DAILY_SUB_ONLY && !w.has_subtitle) return true;
    if (!DAILY_EXCLUDE.length) return false;
    const names = (w.tags || []).map(t => t.name);
    return names.some(n => DAILY_EXCLUDE.indexOf(n) >= 0);
  }

  async function ensureDaily(dateStr) {
    const store = dailyStore();
    const existing = store[dateStr] || [];
    if (existing.length >= 30) return existing;
    const seen = new Set(jparse(prefs('daily_seen', '[]'), []));
    const picked = existing.slice();
    const got = new Set(picked.map(x => x.id));

    // 先满足「必含标签」的配额
    const incTag = (DAILY_INCLUDE && DAILY_INCLUDE.tag) || '';
    const incN = Math.max(0, Math.min(30, Number(DAILY_INCLUDE && DAILY_INCLUDE.n) || 0));
    if (incTag && incN > 0) {
      let cnt = 0;
      for (let i = 0; i < 4 && cnt < incN; i++) {
        try {
          const page = 1 + Math.floor(Math.random() * 30);
          const d = await api('GET', '/api/search/' + encodeURIComponent('$tag:' + incTag + '$')
            + '?page=' + page + '&pageSize=40&order=');
          (d.works || []).forEach(w => {
            if (cnt >= incN) return;
            if (got.has(w.id) || dailyBlocked(w)) return;
            got.add(w.id); cnt++;
            picked.push(dailyPack(w));
          });
        } catch (e) { }
      }
    }

    // 随机补到 30
    for (let i = 0; i < 10 && picked.length < 30; i++) {
      const page = 1 + Math.floor(Math.random() * 200);
      try {
        const d = await api('GET', '/api/works?order=betterRandom&page=' + page + '&pageSize=100&subtitle=&sort=');
        (d.works || []).forEach(w => {
          if (picked.length >= 30) return;
          if (got.has(w.id) || dailyBlocked(w)) return;
          got.add(w.id);
          picked.push(dailyPack(w));
        });
      } catch (e) { }
    }
    if (picked.length < 30) {
      // 还差几个就用最近热门的补满，保证每天都是 30
      try {
        const d = await api('GET', '/api/works?order=dl_count&page=1&pageSize=40&subtitle=&sort=');
        (d.works || []).forEach(w => {
          if (picked.length >= 30) return;
          if (got.has(w.id) || dailyBlocked(w)) return;
          got.add(w.id);
          picked.push(dailyPack(w));
        });
      } catch (e) { }
    }
    store[dateStr] = picked;
    const keys = Object.keys(store).sort();
    while (keys.length > 60) delete store[keys.shift()];
    try { setPref('daily30', JSON.stringify(store)); } catch (e) { }
    picked.forEach(w => seen.add(w.id));
    try { setPref('daily_seen', JSON.stringify(Array.from(seen).slice(-6000))); } catch (e) { }
    return picked;
  }

  function dailyDates() {
    const store = dailyStore();
    return Object.keys(store).sort().reverse();
  }

  async function viewDaily(cur) {
    const today = todayStr();
    const dates = dailyDates();
    const sel = cur.date || (dates.includes(today) ? today : today);
    const prefBits = [];
    if (DAILY_EXCLUDE.length) prefBits.push('排除 ' + DAILY_EXCLUDE.length + ' 个标签');
    if (DAILY_INCLUDE.tag && DAILY_INCLUDE.n) prefBits.push('必含「' + DAILY_INCLUDE.tag + '」×' + DAILY_INCLUDE.n);
    view.innerHTML = `<div class="sec"><h3>每日三十</h3>
      <span class="more" id="dailyPref">${prefBits.length ? prefBits.join(' · ') : '筛选 ▾'}</span></div>
      <div class="chips" id="dailyChips" style="padding-top:0"></div>
      <div id="dailyBody"><div class="loadmore">正在挑今天的三十个…</div></div>`;
    const dpBtn = $('#dailyPref');
    if (dpBtn) dpBtn.onclick = () => openDailyPref(sel);
    const chips = $('#dailyChips');
    const list = [today].concat(dates.filter(d => d !== today)).slice(0, 16);
    chips.innerHTML = list.map(d => `<button class="chip ${d === sel ? 'on' : ''}" data-date="${d}">${d === today ? '今天' : d.slice(5)}</button>`).join('');
    chips.onclick = e => {
      const b = e.target.closest('[data-date]');
      if (!b) return;
      nav.replace({ view: 'daily', date: b.dataset.date, title: '每日三十' });
    };
    const box = $('#dailyBody');
    let items = [];
    try { items = await ensureDaily(sel); } catch (e) { }
    if (!items.length) {
      box.innerHTML = '<div class="empty"><p>今天还没挑出作品<br>网络恢复后再来看看</p></div>';
      return;
    }
    const works = items.map(w => ({
      id: w.id, title: w.title,
      mainCoverUrl: w.cover || '', samCoverUrl: w.cover || '', thumbnailCoverUrl: w.cover || '',
      duration: w.duration || 0, nsfw: !!w.nsfw, has_subtitle: !!w.has_subtitle,
      tags: (w.tags || []).map(n => ({ name: n }))
    }));
    box.innerHTML = feedHTML(works);
    bindFeedClicks(box);
  }

  function openDailyPref(dateStr) {
    const oldMask = $('#dpMask'); if (oldMask) oldMask.remove();
    const oldP = $('#dpPanel'); if (oldP) oldP.remove();
    const mask = document.createElement('div');
    mask.className = 'tp-mask'; mask.id = 'dpMask';
    const panel = document.createElement('div');
    panel.className = 'tag-panel'; panel.id = 'dpPanel';
    const inpStyle = 'width:100%;height:40px;border-radius:10px;background:var(--card);border:1px solid var(--line);padding:0 12px;font-size:13.5px';

    function render() {
      panel.innerHTML = `
        <div class="tp-head"><span>每日三十偏好</span><button id="dpClose">×</button></div>
        <div class="tp-body" style="padding:6px 16px 10px">
          <div class="tp-sec">排除标签 <span class="tp-hint">含这些标签的作品不推荐</span></div>
          <div class="tp-strip" id="dpEx">${DAILY_EXCLUDE.map(x =>
        `<button class="tg-chip on" data-ex="${$$ESC(x)}">${$$ESC(x)} ✕</button>`).join('')
        || '<span style="color:var(--dim2);font-size:12.5px">还没有</span>'}</div>
          <input id="dpExInput" placeholder="输入标签后回车添加，例如 BL/男同性恋" style="${inpStyle};margin-top:8px"/>
          <div class="tp-sec" style="margin-top:16px">必含标签 <span class="tp-hint">每天至少推荐几个</span></div>
          <input id="dpIncTag" value="${$$ESC(DAILY_INCLUDE.tag || '')}" placeholder="例如 催眠（留空表示不限）" style="${inpStyle}"/>
          <div style="display:flex;gap:8px;align-items:center;margin-top:10px">
            <span style="font-size:13px;color:var(--dim)">每天至少</span>
            <input id="dpIncN" type="number" min="0" max="30" value="${Number(DAILY_INCLUDE.n) || 0}"
              style="width:76px;height:40px;border-radius:10px;background:var(--card);border:1px solid var(--line);text-align:center;font-size:14px"/>
            <span style="font-size:13px;color:var(--dim)">个</span>
          </div>
          <div style="margin-top:18px;padding-top:14px;border-top:1px solid var(--line)">
            <div class="tp-sec" style="padding:0 0 8px">内容筛选</div>
            <button id="dpSub" class="tg-chip ${DAILY_SUB_ONLY ? 'on' : ''}">
              ${DAILY_SUB_ONLY ? '✓ 只看有字幕' : '只看有字幕'}
            </button>
          </div>
          <div style="margin-top:16px;font-size:12px;color:var(--dim2);line-height:1.6">
            改完会重新生成所选那天的列表。
          </div>
        </div>
        <div class="tp-foot"><button class="tp-apply" id="dpSave">保存并重新生成</button></div>`;

      const exBtn = panel.querySelectorAll('[data-ex]');
      exBtn.forEach(b => {
        b.onclick = e => {
          e.stopPropagation();
          DAILY_EXCLUDE = DAILY_EXCLUDE.filter(x => x !== b.dataset.ex);
          setPref('daily_exclude', JSON.stringify(DAILY_EXCLUDE));
          render();
        };
      });

      const exIn = panel.querySelector('#dpExInput');
      if (exIn) exIn.onkeydown = e => {
        if (e.key !== 'Enter') return;
        const v = exIn.value.trim();
        if (!v) return;
        if (DAILY_EXCLUDE.indexOf(v) < 0) DAILY_EXCLUDE.push(v);
        setPref('daily_exclude', JSON.stringify(DAILY_EXCLUDE));
        render();
      };

      const subBtn = panel.querySelector('#dpSub');
      if (subBtn) subBtn.onclick = e => {
        e.stopPropagation();
        DAILY_SUB_ONLY = !DAILY_SUB_ONLY;
        setPref('daily_sub_only', DAILY_SUB_ONLY ? '1' : '0');
        render();
      };

      const sBtn = panel.querySelector('#dpSave');
      if (sBtn) sBtn.onclick = () => {
        DAILY_INCLUDE = {
          tag: (panel.querySelector('#dpIncTag').value || '').trim(),
          n: Math.max(0, Math.min(30, Number(panel.querySelector('#dpIncN').value) || 0))
        };
        setPref('daily_exclude', JSON.stringify(DAILY_EXCLUDE));
        setPref('daily_include', JSON.stringify(DAILY_INCLUDE));
        const store = dailyStore();
        delete store[dateStr];
        setPref('daily30', JSON.stringify(store));
        close();
        nav.replace({ view: 'daily', date: dateStr, title: '每日三十' });
        toast('记好啦，这就重新挑 (*´▽`*)');
      };

      const cBtn = panel.querySelector('#dpClose');
      if (cBtn) cBtn.onclick = close;
    }

    const close = () => { mask.remove(); panel.remove(); };
    mask.onclick = close;
    document.body.appendChild(mask);
    document.body.appendChild(panel);
    render();
  }

  function dlDirText() {
    if (!HAS_NATIVE) return '应用私有目录';
    try {
      const s = (typeof Fish.treeDir === 'function') ? Fish.treeDir() : '';
      return s ? s : '应用私有目录';
    } catch (e) { return '应用私有目录'; }
  }

  /** 拉取某作品的音轨（没有缓存就请求） */
  async function ensureTracks(w) {
    let list = workTracks[w.id];
    if (list && list.length) return list;
    try {
      const tree = await api('GET', '/api/tracks/' + w.id);
      const audios = [];
      (function walk(nodes) {
        (nodes || []).forEach(n => {
          if (n.type === 'folder') walk(n.children);
          else if (n.type === 'audio' || n.type === 'other') audios.push({
            hash: n.hash, title: (n.title || '').replace(/\.[^.]+$/, ''),
            url: n.mediaStreamUrl, low: n.streamLowQualityUrl, dlUrl: n.mediaDownloadUrl,
            duration: n.duration || 0, size: n.size || 0, workId: w.id,
            workTitle: w.title, cover: coverOf(w)
          });
        });
      })(tree);
      workTracks[w.id] = audios;
      return audios;
    } catch (e) { return []; }
  }

  /** 批量下载多个作品 */
  async function batchDownloadWorks(works, quality) {
    if (!HAS_NATIVE) return toast('只能在 App 里用哦 (´-ω-`)');
    toast('这就去准备 ' + works.length + ' 个作品…');
    let total = 0, okWork = 0;
    for (const w of works) {
      const list = await ensureTracks(w);
      if (!list.length) continue;
      okWork++;
      list.forEach((tk, i) => setTimeout(() => doDownload(tk, { quality, withSub: false }), i * 350));
      total += list.length;
      await new Promise(r => setTimeout(r, 250));
    }
    if (!okWork) return toast('没拿到音轨，下不了 (´；ω；`)');
    toast('提交好啦 ' + okWork + ' 个作品 · ' + total + ' 段，后台下载中');
  }

  function downloadCount() {
    if (!HAS_NATIVE) return '—';
    const a = jparse(Fish.listDownloads(), [])
      .filter(f => !/^cover\.(jpe?g|png|webp)$/i.test(f.base || f.name || ''));
    return a.length ? a.length + ' 段 · ' + fmtSize(a.reduce((s, x) => s + x.size, 0)) : '无';
  }

  async function testAPI() {
    toast('测线路中… (・_・;)');
    try {
      const r = await api('GET', '/api/works?page=1&pageSize=1');
      toast('线路正常：' + (r.works ? 'OK' : '异常'));
    } catch (e) { toast('线路异常：' + e.message); }
  }

  /* ══════════════════════════════════════════════════════════
     登录 / 弹层
     ══════════════════════════════════════════════════════════ */
  function openLogin() {
    $('#loginSheet').classList.remove('hidden');
    $('#lgErr').classList.add('hidden');
    setTimeout(() => $('#lgName').focus(), 120);
  }
  function closeSheets() {
    $('#loginSheet').classList.add('hidden');
    $('#actionSheet').classList.add('hidden');
  }
  $('#lgClose').onclick = closeSheets;
  $('#loginSheet').onclick = e => { if (e.target.id === 'loginSheet') closeSheets(); };
  $('#actionSheet').onclick = e => { if (e.target.id === 'actionSheet') closeSheets(); };

  $('#lgSubmit').onclick = async function () {
    const name = $('#lgName').value.trim();
    const pass = $('#lgPass').value;
    const err = $('#lgErr');
    if (!name || !pass) { err.textContent = '账号密码都要填'; err.classList.remove('hidden'); return; }
    this.textContent = '登录中…'; this.disabled = true;
    try {
      const data = await api('POST', '/api/auth/me', { name, password: pass });
      if (!data || !data.token) throw new Error('没有拿到登录凭证');
      TOKEN = data.token;
      USER = data.user || { name };
      plCache = null; markIdCache = null;
      setPref('token', TOKEN);
      setPref('user', JSON.stringify(USER));
      closeSheets();
      toast('欢迎回来～ (ﾉ´ヮ`)ﾉ');
      marksLoaded = false;
      loadMarks(true);
      $('#lgPass').value = '';
      render();
    } catch (e) {
      err.textContent = e.status === 401 ? '账号或密码错误' : ('登录失败：' + e.message);
      err.classList.remove('hidden');
    } finally {
      this.textContent = '登录'; this.disabled = false;
    }
  };

  function openActionSheet(items) {
    const body = $('#actionBody');
    body.innerHTML = items.map((it, i) => `<div class="act-item" data-i="${i}">${$$ESC(it.t)}</div>`).join('')
      + '<div class="act-item" style="color:var(--dim);justify-content:center" data-cancel="1">取消</div>';
    body.onclick = e => {
      const el = e.target.closest('.act-item'); if (!el) return;
      if (el.dataset.cancel) return closeSheets();
      const it = items[Number(el.dataset.i)];
      closeSheets();
      setTimeout(() => it.f(), 60);
    };
    $('#actionSheet').classList.remove('hidden');
  }

  /* ══════════════════════════════════════════════════════════
     全局事件
     ══════════════════════════════════════════════════════════ */
  $('#tabbar').onclick = e => {
    const a = e.target.closest('.tab'); if (!a) return;
    const tab = a.dataset.tab;
    closePlayer();
    nav.stack = [{ view: tab }];
    render();
  };
  $('#btnBack').onclick = () => nav.back();
  $('#btnTopSearch').onclick = () => { nav.push({ view: 'search' }); };
  window.addEventListener('scroll', () => {
    $('#topbar').classList.toggle('solid', window.scrollY > 4);
  }, { passive: true });

  // 首次进入
  applyTheme();
  render();
  if (TOKEN) loadMarks();
  ensureDaily(todayStr()).catch(() => { });

  // 有 token 时验证一次
  if (TOKEN) {
    api('GET', '/api/auth/me').then(u => {
      if (u && (u.id || u.name)) { USER = u; setPref('user', JSON.stringify(u)); }
    }).catch(e => {
      if (e.status === 401) { TOKEN = ''; setPref('token', ''); USER = null; toast('登录过期啦，再登一次 (´･_･`)'); }
    });
  }
})();
