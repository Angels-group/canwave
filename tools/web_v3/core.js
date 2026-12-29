'use strict';
/* ==========================================================================
   CANWAVE core: LS.INFO-DIV database, bit codecs, frame state, protocol
   commands. No DOM - can be tested in Node.
   ========================================================================== */

var PROTO_VERSION = '3.0';
var SLOT_MAX = 56;
var VUC_IDS = [0x0A2, 0x122, 0x21F]; // frames consumed by VUC (into vuc_key), not by the Linux part of NAC
var coreLang = 'en';
function setCoreLang(l) { coreLang = (l === 'ru') ? 'ru' : 'en'; }
function corePick(en, ru) { return coreLang === 'ru' ? (ru || en || '') : (en || ru || ''); }

/* ---------- HEX ---------- */

function hex2(n) { return (n & 0xFF).toString(16).toUpperCase().padStart(2, '0'); }
function idHex(id) { return (id & 0x7FF).toString(16).toUpperCase().padStart(3, '0'); }
function parseHexInt(s) {
  if (typeof s === 'number') return s;
  var t = String(s).trim().replace(/^0x/i, '');
  if (!/^[0-9a-fA-F]+$/.test(t)) return NaN;
  return parseInt(t, 16);
}

function bytesToHex(bytes, dlc) {
  var n = (dlc === undefined || dlc === null) ? bytes.length : dlc;
  var out = '';
  for (var i = 0; i < n; i++) out += hex2(bytes[i]);
  return out;
}

function hexToBytes(hex, len) {
  var h = String(hex || '').trim().toUpperCase();
  if (h.length % 2) h = '0' + h;
  var n = h.length / 2;
  var out = new Uint8Array(len === undefined ? n : len);
  for (var i = 0; i < n && i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16) || 0;
  return out;
}

/* ---------- Загрузка базы ---------- */

function makeSignal(a) {
  return {
    name: a[0], bits: a[1], start: a[2], width: a[3], type: a[4],
    factor: a[5], offset: a[6], min: a[7], max: a[8], units: a[9],
    invalid: a[10], def: a[11], en: a[12], ru: a[13],
    values: a[14] ? a[14].map(function (v) { return { raw: v[0], en: v[1], ru: v[2] }; }) : null,
    mux: a[15]
  };
}

function loadDb(raw) {
  var byId = new Map();
  var frames = raw.frames.map(function (f) {
    var def = {
      id: f.id, name: f.n, len: f.l, period: f.p, pr: f.pr || [], tx: f.tx || [], rx: f.rx || [],
      w2: f.w2, w4: f.w4, en: f.en, ru: f.ru, obs: f.obs,
      sigs: f.s.map(makeSignal)
    };
    def.sigByName = new Map();
    def.sigs.forEach(function (s, i) { s.idx = i; def.sigByName.set(s.name, s); });
    byId.set(def.id, def);
    return def;
  });
  return { frames: frames, byId: byId, meta: raw.meta || {} };
}

/* Направление кадра относительно NAC (OVIP) */
function isCarFrame(def) { return def.rx.indexOf('OVIP') >= 0 && def.tx.indexOf('OVIP') < 0; }
function isNacFrame(def) { return def.tx.indexOf('OVIP') >= 0; }
function isVucFrame(def) { return VUC_IDS.indexOf(def.id) >= 0; }

function frameBadges(def) {
  var b = [];
  if (isCarFrame(def)) b.push({ cls: 'car', text: corePick('car → NAC', 'авто → NAC') });
  if (isNacFrame(def)) b.push({ cls: 'nac', text: corePick('NAC → car', 'NAC → авто') });
  if (isVucFrame(def)) b.push({ cls: 'vuc', text: 'VUC' });
  if (def.w2 & 3) b.push({ cls: 'w2', text: 'W2' });
  if (def.w4 & 3) b.push({ cls: 'w4', text: 'W4' });
  return b;
}

/* ---------- Биты (MSB-first, порядок передачи, как в PSA-RE) ---------- */

function readBits(bytes, start, width) {
  var v = 0n;
  for (var i = 0; i < width; i++) {
    var p = start + i;
    var bit = (bytes[p >> 3] >> (7 - (p & 7))) & 1;
    v = (v << 1n) | BigInt(bit);
  }
  return v;
}

function writeBits(bytes, start, width, value) {
  var v = BigInt(value);
  var mask = (1n << BigInt(width)) - 1n;
  v &= mask;
  for (var i = width - 1; i >= 0; i--) {
    var p = start + i;
    var bit = Number(v & 1n);
    v >>= 1n;
    var m = 1 << (7 - (p & 7));
    if (bit) bytes[p >> 3] |= m;
    else bytes[p >> 3] &= (~m) & 0xFF;
  }
}

/* Raw signal value as a number (signed for sint). For width > 53 - BigInt. */
function rawNumber(bytes, sig) {
  var v = readBits(bytes, sig.start, sig.width);
  if (sig.type === 's' && sig.width > 0) {
    var half = 1n << BigInt(sig.width - 1);
    if (v & half) v -= (1n << BigInt(sig.width));
  }
  if (sig.width > 53) return v;
  return Number(v);
}

function rawAsBigInt(bytes, sig) {
  return readBits(bytes, sig.start, sig.width);
}

function round12(x) { return Number(Number(x).toPrecision(12)); }

function rawToPhys(sig, raw) {
  return round12(Number(raw) * sig.factor + sig.offset);
}

function physToRaw(sig, phys) {
  var raw = Math.round((Number(phys) - sig.offset) / sig.factor);
  if (sig.type === 's' || sig.type === 'b' || sig.type === 'e' || sig.type === 'u') {
    var min = (sig.type === 's') ? -(2 ** (sig.width - 1)) : 0;
    var max = (sig.type === 's') ? (2 ** (sig.width - 1)) - 1 : (2 ** sig.width) - 1;
    if (sig.width < 32) {
      if (raw < min) raw = min;
      if (raw > max) raw = max;
    }
  }
  return raw;
}

function fmtNum(x) {
  if (!isFinite(x)) return '-';
  var r = round12(x);
  if (Math.abs(r) >= 1000 && Math.abs(r - Math.round(r)) < 1e-9) return String(Math.round(r));
  return String(r);
}

function fmtPhys(sig, raw) {
  var p = round12(Number(raw) * sig.factor + sig.offset);
  return fmtNum(p) + (sig.units ? ' ' + sig.units : '');
}

/* Пределы сырого значения сигнала */
function rawLimits(sig) {
  if (sig.type === 's') return { min: -(2 ** (sig.width - 1)), max: (2 ** (sig.width - 1)) - 1 };
  if (sig.width > 31) return { min: 0, max: 0xFFFFFFFF };
  return { min: 0, max: (2 ** sig.width) - 1 };
}

/* Шаг физического значения для числовых полей */
function physStep(sig) {
  var f = Math.abs(sig.factor) || 1;
  return f >= 1 ? 1 : f;
}

function enumLabel(sig, raw) {
  if (!sig.values) return '-';
  for (var i = 0; i < sig.values.length; i++) {
    if (sig.values[i].raw === raw) return corePick(sig.values[i].en, sig.values[i].ru) || String(raw);
  }
  return '-';
}

function sigTitle(sig) { return corePick(sig.en, sig.ru) || sig.name; }

function defaultBytes(def) {
  var len = Math.min(Math.max(def.len || 8, 1), 8);
  var b = new Uint8Array(len);
  for (var i = 0; i < def.sigs.length; i++) {
    var s = def.sigs[i];
    if (s.type === 'x' || s.def === null || s.def === undefined) continue;
    if (s.width <= 0 || s.width > 53) continue;
    if (s.start + s.width > len * 8) continue;
    writeBits(b, s.start, s.width, BigInt(s.def));
  }
  return b;
}

/* Короткое человекочитаемое описание кадра (для лога монитора) */
function describeFrame(def, bytes) {
  if (!def || !def.sigs.length) return '';
  var parts = [];
  for (var i = 0; i < def.sigs.length; i++) {
    var s = def.sigs[i];
    if (s.width > 32) continue;
    var raw;
    try { raw = rawNumber(bytes, s); } catch (e) { continue; }
    var val;
    if (s.type === 'b') { if (!raw) continue; val = '1'; }
    else if (s.type === 'e') { val = enumLabel(s, raw); if (val === '-') continue; }
    else if (s.type === 'u' || s.type === 's') { val = fmtPhys(s, raw); }
    else continue;
    parts.push(s.name + '=' + val);
    if (parts.length >= 6) break;
  }
  var out = parts.join(' · ');
  if (out.length > 170) out = out.slice(0, 168) + '…';
  return out;
}

/* ---------- Состояние кадра (для UI/профиля) ---------- */

function makeFrameState(def) {
  var dlc = Math.min(Math.max(def.len || 8, 1), 8);
  return {
    def: def,
    dlc: dlc,
    bytes: defaultBytes(def),
    baseHex: '',          // hex состояния по умолчанию (для профиля)
    enabled: false,
    period: def.period || 0,
    slot: -1,             // индекс слота в прошивке, -1 = нет слота
    hostNext: 0,          // следующий хост-таймер (мс, performance.now)
    lastTx: 0,
    rx: null,             // последние принятые байты (Uint8Array) для NAC-кадров
    rxAt: 0,
    rxCount: 0,
    pushTimer: null,
    pulseTimers: {}
  };
}

/* S: command (slot upsert). phase - start offset 0..period-1 ms */
function cmdSlot(st, phase) {
  var flags = (st.def.id === 0x0E6) ? 1 : 0; // авто-чексумма BRAKE_UNIT_STATUS
  return 'S:' + idHex(st.def.id) + ':' + Math.max(1, Math.round(st.period)) + ':' + (phase || 0) + ':' +
    st.dlc + ':' + bytesToHex(st.bytes, st.dlc) + ':' + flags;
}

function cmdSend(id, bytes, dlc) {
  return 'T:' + idHex(id) + ':' + bytesToHex(bytes, dlc);
}

/* Разбор строки списка слотов: S:<idx>:<id>:<per>:<dlc>:<hex>:<flags> */
function parseSlotLine(line) {
  var p = String(line).split(':');
  if (p.length < 7 || p[0] !== 'S') return null;
  return {
    idx: parseInt(p[1], 10),
    id: parseHexInt(p[2]),
    period: parseInt(p[3], 10),
    dlc: parseInt(p[4], 10),
    hex: p[5].toUpperCase(),
    flags: parseInt(p[6], 10) || 0
  };
}

/* Разбор OK:INFO:v=3.0;slots=56;used=..;... */
function parseInfo(line) {
  var out = {};
  var parts = String(line).split(':');
  if (parts[0] !== 'OK' || parts[1] !== 'INFO') return null;
  var rest = parts.slice(2).join(':');
  rest.split(';').forEach(function (kv) {
    var i = kv.indexOf('=');
    if (i > 0) out[kv.slice(0, i)] = kv.slice(i + 1);
  });
  return out;
}

/* ---------- Профили ---------- */

function stateToProfile(states, labels, extra) {
  var frames = {};
  states.forEach(function (st) {
    var hex = bytesToHex(st.bytes, st.dlc);
    var baseHex = bytesToHex(defaultBytes(st.def), st.dlc);
    var defPeriod = st.def.period || 0;
    if (!st.enabled && st.period === defPeriod && hex === baseHex) return;
    frames[idHex(st.def.id)] = { e: st.enabled ? 1 : 0, p: st.period, d: hex };
  });
  var out = { app: 'nac-can-emu-v3', version: 3, savedAt: new Date().toISOString(), frames: frames };
  if (labels && Object.keys(labels).length) out.pianoLabels = labels;
  if (extra) Object.keys(extra).forEach(function (k) { out[k] = extra[k]; });
  return out;
}

/* Применить профиль к состояниям. Возвращает число затронутых кадров. */
function applyProfile(states, profile) {
  var n = 0;
  if (!profile || typeof profile !== 'object') return 0;
  var fr = profile.frames || {};
  states.forEach(function (st) {
    var key = idHex(st.def.id);
    var e = fr[key] || fr[key.toLowerCase()];
    if (!e) return;
    // hex может быть с ведущими нулями или короче dlc
    var b = hexToBytes(String(e.d || ''), st.dlc);
    if (e.d !== undefined) st.bytes.set(b.subarray(0, st.dlc));
    if (e.p !== undefined) st.period = Math.max(0, Math.min(30000, parseInt(e.p, 10) || 0));
    st.enabled = !!e.e;
    n++;
  });
  return n;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    PROTO_VERSION: PROTO_VERSION, SLOT_MAX: SLOT_MAX, VUC_IDS: VUC_IDS, setCoreLang: setCoreLang, corePick: corePick,
    hex2: hex2, idHex: idHex, parseHexInt: parseHexInt, bytesToHex: bytesToHex, hexToBytes: hexToBytes,
    loadDb: loadDb, makeSignal: makeSignal, isCarFrame: isCarFrame, isNacFrame: isNacFrame, isVucFrame: isVucFrame,
    frameBadges: frameBadges, readBits: readBits, writeBits: writeBits, rawNumber: rawNumber, rawAsBigInt: rawAsBigInt,
    rawToPhys: rawToPhys, physToRaw: physToRaw, fmtNum: fmtNum, fmtPhys: fmtPhys, rawLimits: rawLimits, physStep: physStep,
    enumLabel: enumLabel, sigTitle: sigTitle, defaultBytes: defaultBytes, describeFrame: describeFrame,
    makeFrameState: makeFrameState, cmdSlot: cmdSlot, cmdSend: cmdSend, parseSlotLine: parseSlotLine, parseInfo: parseInfo,
    stateToProfile: stateToProfile, applyProfile: applyProfile, round12: round12
  };
}
