'use strict';
/* ==========================================================================
   CANWAVE app (UI, Web Serial, scheduler, scenarios)
   ========================================================================== */
(function () {

  var DB = loadDb(JSON.parse(document.getElementById('db-data').textContent));
  var STATES = new Map();
  DB.frames.forEach(function (def) { STATES.set(def.id, makeFrameState(def)); });
  var ENC = new TextEncoder();

  var LS_KEY = 'nac_can_v3_state';
  var LS_LABELS = 'nac_can_v3_piano';
  var LS_UI = 'nac_can_v3_ui';

  var ui = {
    tab: 'car',
    selFrame: 0x0F6,
    filter: 'all',
    search: '',
    monPaused: false, monRx: true, monTx: true, monSys: true, follow: true,
    pulseMs: 200,
    knobStep: 1,
    pianoLabels: {},
    selKey: null,
    dashControls: [],
    detailRows: [],
    curDetail: null,
    liveTimer: null,
    lastDetailSync: 0
  };

  var Win = { rx: 0, tx: 0, rxRate: 0, txRate: 0 };
  var saveTimer = null, listTimer = null;
  var curDetail = null;

  /* ======================================================================
     Small utilities
     ====================================================================== */

  function sleep(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }
  function nowMs() { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); }

  function H(tag, attrs) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k === 'dataset') Object.keys(v).forEach(function (dk) { e.dataset[dk] = v[dk]; });
      else if (k.indexOf('on') === 0 && typeof v === 'function') e.addEventListener(k.slice(2), v);
      else if (k === 'style') e.style.cssText = v;
      else { try { e[k] = v; } catch (err) { e.setAttribute(k, v); } }
    });
    for (var i = 2; i < arguments.length; i++) appendKid(e, arguments[i]);
    return e;
  }
  function appendKid(e, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { appendKid(e, x); }); return; }
    e.appendChild((typeof c === 'string' || typeof c === 'number') ? document.createTextNode(String(c)) : c);
  }
  function $(id) { return document.getElementById(id); }

  function toast(msg, cls) {
    var box = $('toasts'); if (!box) return;
    var t = H('div', { class: 'toast' + (cls ? ' ' + cls : ''), text: msg });
    box.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 4600);
  }

  function getSt(id) { return STATES.get(id); }
  function getSig(id, name) { var st = STATES.get(id); return st ? st.def.sigByName.get(name) : null; }

  /* ======================================================================
     Monitor (RX/TX/system log)
     ====================================================================== */

  var Mon = {
    rows: [], max: 700,
    ts: function () {
      var d = new Date();
      return d.toTimeString().slice(0, 8) + '.' + String(d.getMilliseconds()).padStart(3, '0');
    },
    accept: function (dir) {
      if (dir === 'rx') return ui.monRx;
      if (dir === 'tx') return ui.monTx;
      return ui.monSys;
    },
    push: function (row) {
      this.rows.push(row);
      if (this.rows.length > this.max) this.rows.shift();
      if (ui.tab === 'monitor' && !ui.monPaused && this.accept(row.dir)) this.appendDom(row);
    },
    addFrame: function (dir, id, hex, bytes, def) {
      this.push({ ts: this.ts(), dir: dir, id: id, hex: hex, bytes: bytes, def: def || null, text: '' });
    },
    addSys: function (text, vars) { this.push({ ts: this.ts(), dir: 'sys', id: null, hex: '', text: text, vars: vars }); },
    addErr: function (text, vars) { this.push({ ts: this.ts(), dir: 'err', id: null, hex: '', text: text, vars: vars }); },
    rowDom: function (row) {
      var m;
      if (row.dir === 'rx' || row.dir === 'tx') {
        var desc = '';
        try { desc = row.def ? describeFrame(row.def, row.bytes) : ''; } catch (e) { desc = ''; }
        m = H('span', { class: 'm' }, H('span', { class: 'raw', text: row.hex }), desc ? H('span', { class: 'dec', text: '  ' + desc }) : null);
      } else {
        m = H('span', { class: 'm', text: T(row.text, row.vars) });
      }
      return H('div', { class: 'mon-row ' + row.dir },
        H('span', { class: 't', text: row.ts }),
        H('span', { class: 'd', text: row.dir === 'sys' ? 'SYS' : row.dir === 'err' ? 'ERR' : row.dir.toUpperCase() }),
        H('span', { class: 'id', text: (row.id !== null && row.id !== undefined) ? ('0x' + idHex(row.id)) : '' }),
        m);
    },
    appendDom: function (row) {
      var log = $('monLog'); if (!log) return;
      log.appendChild(this.rowDom(row));
      while (log.childNodes.length > 450) log.removeChild(log.firstChild);
      if (ui.follow) log.scrollTop = log.scrollHeight;
    },
    renderAll: function () {
      var log = $('monLog'); if (!log) return;
      log.textContent = '';
      var self = this;
      ui.follow = true;
      this.rows.slice(-450).forEach(function (row) { if (self.accept(row.dir)) log.appendChild(self.rowDom(row)); });
      log.scrollTop = log.scrollHeight;
    }
  };
  function logSys(t, vars) { Mon.addSys(t, vars); }
  function logErr(t, vars) { Mon.addErr(t, vars); }

  /* ======================================================================
     Transport: Web Serial / demo mode
     ====================================================================== */

  var Dev = {
    port: null, writer: null, reader: null, connected: false, demo: false, canOk: false,
    buf: '', pending: null, queue: Promise.resolve(), info: {}, rxLast: new Map(),
    stats: { rx: 0, txHost: 0 },

    _loop: async function (port) {
      var dec = new TextDecoder();
      try {
        while (port.readable) {
          var reader = port.readable.getReader();
          Dev.reader = reader;
          try {
            while (true) {
              var res = await reader.read();
              if (res.done) break;
              Dev.buf += dec.decode(res.value, { stream: true });
              var i;
              while ((i = Dev.buf.indexOf('\n')) >= 0) {
                var line = Dev.buf.slice(0, i).replace(/\r$/, '');
                Dev.buf = Dev.buf.slice(i + 1);
                if (line) onLine(line);
              }
            }
          } catch (e) { /* port closed or read error */ }
          finally { try { reader.releaseLock(); } catch (e2) {} if (Dev.reader === reader) Dev.reader = null; }
          if (!Dev.port) break;
        }
      } finally {
        if (Dev.port === port && Dev.connected) {
          Dev.connected = false;
          logErr('Connection lost (port closed)');
          if (Dev.pending) { var p = Dev.pending; Dev.pending = null; try { p.reject(new Error('port closed')); } catch (e3) {} }
          STATES.forEach(function (st) { st.slot = -1; st.hostNext = 0; });
          updateConnUI(); scheduleListRefresh();
        }
      }
    },

    connect: async function () {
      if (!('serial' in navigator)) {
        toast('Web Serial API is not supported by this browser. Open the file in Chrome or Edge, or enable demo mode', 'err');
        return;
      }
      if (Dev.connected || Dev.port) await Dev.disconnect();
      setPill('busy', T('Connecting...'));
      var btn = $('btnConnect'); if (btn) btn.disabled = true;
      try {
        var port = await navigator.serial.requestPort();
        await port.open({ baudRate: 115200 });
        Dev.port = port; Dev.writer = port.writable.getWriter();
        Dev.demo = false; Dev.canOk = false; Dev.buf = ''; Dev.pending = null; Dev.queue = Promise.resolve();
        Dev.info = {}; Dev.rxLast = new Map();
        Dev.connected = true;
        Dev._loop(port);
        logSys('Port opened (115200 8N1). Waiting for board response...');
        var ok = await Dev.handshake();
        if (!ok) {
          toast('Board does not respond to PING. Check firmware v3, port and 115200 baud rate', 'err');
          logErr('No response to PING');
          await Dev.disconnect();
          return;
        }
        await refreshInfo();
        if (Dev.info.v && Dev.info.v !== PROTO_VERSION) toast(T('Firmware {0}, expected {1}', [Dev.info.v, PROTO_VERSION]), 'err');
        logSys('Board online: firmware {0} · CAN {1} · slots {2}', [Dev.info.v || '?', (Dev.info.can === '1' ? 'OK' : 'NO MCP2515 LINK'), Dev.info.slots || '?']);
        if (Dev.info.can !== '1') toast('MCP2515 does not respond (can=0). Check the module, power and crystal (XTAL:8|16)', 'err');
        await pushAll(true);
      } catch (e) {
        var msg = (e && e.message) ? e.message : String(e);
        if (e && e.name === 'NotFoundError') { logSys('Port selection cancelled'); }
        else { toast(T('Failed to open port: {0}', [msg]), 'err'); logErr('Port: {0}', [msg]); await Dev.disconnect(); }
      } finally {
        if (btn) btn.disabled = false;
        updateConnUI();
      }
    },

    handshake: async function () {
      for (var i = 0; i < 18; i++) {
        try {
          var r = await Dev.cmd('PING', 260);
          if (r && r.indexOf('OK:PONG') === 0) { Dev.proto = r.split(':')[2] || ''; return true; }
        } catch (e) { /* timeout - waiting for the board to boot */ }
        await sleep(120);
      }
      return false;
    },

    disconnect: async function () {
      var port = Dev.port;
      Dev.port = null; Dev.connected = false;
      if (Dev.pending) { var p = Dev.pending; Dev.pending = null; try { p.reject(new Error('disconnected')); } catch (e) {} }
      try { if (Dev.reader) await Dev.reader.cancel(); } catch (e2) {}
      await sleep(25);
      try { if (Dev.writer) Dev.writer.releaseLock(); } catch (e3) {}
      Dev.writer = null; Dev.reader = null;
      try { if (port) await port.close(); } catch (e4) {}
      Dev.demo = false; Dev.canOk = false; Dev.info = {};
      STATES.forEach(function (st) { st.slot = -1; st.hostNext = 0; });
      updateConnUI(); scheduleListRefresh();
      refreshDetailValues();
      logSys('Connection closed');
    },

    connectDemo: function () {
      if (Dev.connected) Dev.disconnect();
      setTimeout(function () {
        Dev.demo = true; Dev.connected = true; Dev.canOk = true; Dev.info = {};
        Dev.rxLast = new Map(); Dev.queue = Promise.resolve(); Dev.pending = null;
        STATES.forEach(function (st) { st.slot = -1; st.hostNext = 0; });
        updateConnUI(); scheduleListRefresh(); refreshDetailValues();
        logSys('Demo mode: commands are not sent to the board, TX is written to the monitor log');
        toast('Demo mode enabled', 'ok');
      }, 0);
    },

    /* Sequential commands (stop-and-wait: the next one is sent after the previous reply) */
    cmd: function (cmd, timeout) {
      var to = timeout || 1500;
      function run() {
        return new Promise(function (resolve, reject) {
          if (!Dev.connected) { reject(new Error('no connection')); return; }
          if (Dev.demo) { resolve('OK:DEMO'); return; }
          var timer = setTimeout(function () {
            if (Dev.pending && Dev.pending.cmd === cmd) { Dev.pending = null; reject(new Error(T('timeout: {0}', [cmd]))); }
          }, to);
          Dev.pending = {
            cmd: cmd,
            resolve: function (line) { clearTimeout(timer); resolve(line); },
            reject: function (e) { clearTimeout(timer); reject(e); }
          };
          writeLine(cmd);
        });
      }
      Dev.queue = Dev.queue.then(run, run);
      return Dev.queue;
    }
  };

  function writeLine(s) {
    if (!Dev.connected) return false;
    if (Dev.demo) return true;
    if (!Dev.writer) return false;
    Dev.writer.write(ENC.encode(s + '\n')).catch(function (e) { logErr('Port write: {0}', [(e && e.message) ? e.message : e]); });
    return true;
  }

  var slotDump = [];
  function onLine(line) {
    if (line.charAt(0) === 'R' && line.charAt(1) === ':') { onRxLine(line); return; }
    if (line.charAt(0) === 'S' && line.charAt(1) === ':' && Dev.pending && Dev.pending.cmd === 'L') {
      var sl = parseSlotLine(line); if (sl) slotDump.push(sl);
      return;
    }
    if (line.indexOf('OK:') === 0 || line.indexOf('ERR:') === 0) {
      if (Dev.pending && !(line.indexOf('OK:BOOT') === 0 && Dev.pending.cmd !== 'PING')) {
        var p = Dev.pending; Dev.pending = null; p.resolve(line); return;
      }
      if (line.indexOf('OK:BOOT') === 0) { logSys('Board booted: {0}', [line.slice(3)]); return; }
      logSys(line);
      if (line.indexOf('ERR:') === 0) toast(T('Board: {0}', [line]), 'err');
      return;
    }
    logSys('← ' + line);
  }

  function onRxLine(line) {
    var p = line.split(':');
    var id = parseHexInt(p[1]);
    if (isNaN(id)) return;
    onRx(id, (p[2] || '').toUpperCase());
  }

  function onRx(id, hex) {
    Dev.stats.rx++; Win.rx++;
    var st = STATES.get(id);
    var bytes = hexToBytes(hex, Math.ceil(hex.length / 2));
    if (st) { st.rx = bytes; st.rxAt = nowMs(); st.rxCount++; }
    var prev = Dev.rxLast.get(id);
    Dev.rxLast.set(id, { hex: hex, at: Date.now(), count: prev ? prev.count + 1 : 1 });
    if (ui.tab === 'monitor' && ui.monRx) Mon.addFrame('rx', id, hex, bytes, st ? st.def : null);
    if (st && ui.tab === 'frames' && ui.selFrame === id) scheduleLiveRefresh(st);
  }

  function txFrame(st) {
    if (!Dev.connected) return false;
    var hex = bytesToHex(st.bytes, st.dlc);
    if (!writeLine(cmdSend(st.def.id, st.bytes, st.dlc))) return false;
    Dev.stats.txHost++; Win.tx++; st.lastTx = nowMs();
    if (ui.monTx) Mon.addFrame('tx', st.def.id, hex, st.bytes, st.def);
    return true;
  }

  async function refreshInfo() {
    if (!Dev.connected || Dev.demo) { updateConnUI(); return; }
    if (Dev.pending) { updateConnUI(); return; }
    try {
      var r = await Dev.cmd('INFO', 1500);
      var info = parseInfo(r);
      if (info) { Dev.info = info; Dev.canOk = info.can === '1'; syncBoardSettingsUI(); }
    } catch (e) { /* board busy */ }
    updateConnUI();
  }

  /* ======================================================================
     Profile persistence (localStorage)
     ====================================================================== */

  function currentProfile() {
    return stateToProfile(Array.from(STATES.values()), ui.pianoLabels, { pulseMs: ui.pulseMs });
  }
  function saveLocalNow() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(currentProfile())); } catch (e) {}
  }
  function scheduleSave() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(function () { saveTimer = null; saveLocalNow(); }, 350);
  }
  function saveLabelsNow() {
    try { localStorage.setItem(LS_LABELS, JSON.stringify(ui.pianoLabels)); } catch (e) {}
    scheduleSave();
  }
  function restoreLocal() {
    var prof = null;
    try { prof = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) {}
    try { var l = JSON.parse(localStorage.getItem(LS_LABELS) || 'null'); if (l && typeof l === 'object') ui.pianoLabels = l; } catch (e) {}
    try {
      var u = JSON.parse(localStorage.getItem(LS_UI) || 'null');
      if (u && typeof u === 'object') {
        if (u.pulseMs >= 30 && u.pulseMs <= 3000) ui.pulseMs = u.pulseMs;
        if ([1, 5, 10].indexOf(u.knobStep) >= 0) ui.knobStep = u.knobStep;
      }
    } catch (e) {}
    if (prof && prof.frames) {
      applyProfile(Array.from(STATES.values()), prof);
      if (prof.pianoLabels && typeof prof.pianoLabels === 'object') ui.pianoLabels = prof.pianoLabels;
      if (prof.pulseMs >= 30 && prof.pulseMs <= 3000) ui.pulseMs = prof.pulseMs;
    } else {
      applyDefaultProfile();
    }
  }
  function saveUiPrefs() {
    try { localStorage.setItem(LS_UI, JSON.stringify({ pulseMs: ui.pulseMs, knobStep: ui.knobStep })); } catch (e) {}
  }

  function setRawSilent(fid, name, raw) {
    var st = STATES.get(fid), sig = getSig(fid, name);
    if (st && sig) writeBits(st.bytes, sig.start, sig.width, BigInt(raw));
  }

  /* Default profile: all periodic car → NAC frames + a live car at idle */
  function applyDefaultProfile() {
    STATES.forEach(function (st) {
      st.enabled = false; st.period = st.def.period || 0;
      st.bytes = defaultBytes(st.def);
      st.rx = null; st.rxCount = 0; st.rxAt = 0; st.hostNext = 0; st.lastTx = 0;
    });
    STATES.forEach(function (st) { if (isCarFrame(st.def) && st.def.period > 0) st.enabled = true; });
    setRawSilent(0x0F6, 'MAIN_STATUS', 1);
    setRawSilent(0x0F6, 'POWERTRAIN_STATUS', 2);
    setRawSilent(0x0F6, 'GEN_STATUS', 1);
    setRawSilent(0x0F6, 'EXTERNAL_TEMPERATURE', 120);
    setRawSilent(0x0F6, 'EXTERNAL_FILTERED_TEMPERATURE', 120);
    setRawSilent(0x0F6, 'TOTAL_MILEAGE', 1234567);
    setRawSilent(0x036, 'POWER_MANAGEMENT', 1);
    setRawSilent(0x0B6, 'RPM', 6800);
    setRawSilent(0x0B6, 'SPEED', 0);
    setRawSilent(0x122, 'KNOB_1_SYNC_REQUEST', 1);
    setRawSilent(0x122, 'KNOB_2_SYNC_REQUEST', 1);
  }

  /* ======================================================================
     Firmware slots and host timer
     ====================================================================== */

  function slotCandidates() {
    return Array.from(STATES.values()).filter(function (st) { return st.enabled && st.period > 0; })
      .sort(function (a, b) { return a.period - b.period || a.def.id - b.def.id; });
  }

  function phaseFor(st) {
    var per = Math.max(1, Math.round(st.period));
    return (st.def.id * 37) % Math.min(per, 80);
  }

  async function addSlot(st) {
    if (!Dev.connected) { st.slot = -1; return false; }
    if (Dev.demo) { st.slot = -1; return false; }
    if (!(st.period > 0)) { st.slot = -1; return false; }
    try {
      var r = await Dev.cmd(cmdSlot(st, phaseFor(st)));
      if (r.indexOf('OK:S:') === 0) { st.slot = parseInt(r.split(':')[2], 10); return true; }
      st.slot = -1;
      if (r.indexOf('ERR:S:FULL') === 0) return false;
      logSys('S ' + idHex(st.def.id) + ' → ' + r);
      return false;
    } catch (e) {
      st.slot = -1;
      logSys('S ' + idHex(st.def.id) + ': ' + e.message);
      return false;
    }
  }

  async function removeSlot(st) {
    if (st.slot < 0) return;
    if (Dev.connected && !Dev.demo) {
      try { await Dev.cmd('D:' + idHex(st.def.id)); } catch (e) { logSys('D ' + idHex(st.def.id) + ': ' + e.message); }
    }
    st.slot = -1;
  }

  function pushFrameLater(st) {
    if (!Dev.connected) return;
    if (!(st.enabled && st.period > 0 && st.slot >= 0)) return;
    if (st.pushTimer) clearTimeout(st.pushTimer);
    st.pushTimer = setTimeout(function () {
      st.pushTimer = null;
      if (!Dev.connected || !(st.enabled && st.slot >= 0)) return;
      Dev.cmd(cmdSlot(st, 0)).then(function (r) {
        if (r.indexOf('OK:S:') !== 0) logSys('S ' + idHex(st.def.id) + ' → ' + r);
      }).catch(function (e) { logSys('S ' + idHex(st.def.id) + ': ' + e.message); });
    }, 70);
  }

  /* Reaction to frame byte edits */
  function onFrameEdited(st, opts) {
    scheduleSave();
    if (opts && opts.noTx) return;
    if (!Dev.connected) return;
    if (st.enabled && st.period > 0) {
      if (st.slot >= 0) pushFrameLater(st);
      /* no slot - hostTick will send it */
    } else if (st.enabled && st.period === 0) {
      if (st.pushTimer) clearTimeout(st.pushTimer);
      st.pushTimer = setTimeout(function () {
        st.pushTimer = null;
        if (Dev.connected && st.enabled && st.period === 0) txFrame(st);
      }, 40);
    }
  }

  async function setEnabled(st, on) {
    if (st.enabled === on) { refreshDetailValues(); return; }
    st.enabled = on;
    st.hostNext = 0;
    if (Dev.connected) {
      if (on) {
        if (st.period > 0) {
          await addSlot(st);
          if (st.slot < 0 && !Dev.demo) {
            /* no slot: will go through the host timer */
          }
        } else {
          txFrame(st);
        }
      } else {
        await removeSlot(st);
      }
    }
    scheduleSave();
    scheduleListRefresh();
    refreshDetailValues();
    updateConnUI();
  }

  async function onPeriodChanged(st) {
    scheduleSave();
    if (st.pushTimer) { clearTimeout(st.pushTimer); st.pushTimer = null; }
    st.hostNext = 0;
    if (Dev.connected) {
      if (st.slot >= 0) await removeSlot(st);
      if (st.enabled) {
        if (st.period > 0) await addSlot(st);
        else txFrame(st);
      }
    }
    scheduleListRefresh();
    refreshDetailValues();
    updateConnUI();
  }

  /* Upload all enabled frames to the board: X, then S: by increasing period */
  async function pushAll(clearFirst) {
    STATES.forEach(function (st) { st.slot = -1; st.hostNext = 0; if (st.pushTimer) { clearTimeout(st.pushTimer); st.pushTimer = null; } });
    if (!Dev.connected) { updateConnUI(); scheduleListRefresh(); return; }
    if (Dev.demo) { scheduleListRefresh(); refreshDetailValues(); return; }
    if (clearFirst) {
      try { await Dev.cmd('X'); } catch (e) { logSys('X: ' + e.message); }
    }
    var list = slotCandidates();
    var assigned = 0;
    for (var i = 0; i < list.length; i++) {
      var ok = await addSlot(list[i]);
      if (ok) assigned++;
    }
    logSys('Firmware slots: {0} of {1} · host timer: {2} frame(s)', [assigned, Dev.info.slots || SLOT_MAX, list.length - assigned]);
    scheduleListRefresh(); refreshDetailValues(); updateConnUI();
    refreshInfo();
  }

  function hostTick() {
    if (!Dev.connected || Dev.demo) return;
    var now = nowMs();
    STATES.forEach(function (st) {
      if (!st.enabled || st.period <= 0 || st.slot >= 0) return;
      if (!st.hostNext) st.hostNext = now + 15 + Math.random() * Math.min(st.period * 0.9, 450);
      if (now >= st.hostNext) {
        st.hostNext += st.period;
        if (st.hostNext <= now) st.hostNext = now + st.period;
        txFrame(st);
      }
    });
  }

  /* ======================================================================
     Signal read/write
     ====================================================================== */

  function setVal(fid, name, raw, opts) {
    var st = STATES.get(fid), sig = getSig(fid, name);
    if (!st || !sig) { console.warn('No such signal in DB:', idHex(fid), name); return false; }
    writeBits(st.bytes, sig.start, sig.width, BigInt(Math.trunc(raw)));
    onFrameEdited(st, opts);
    syncFrameUI(st);
    return true;
  }
  function setPhys(fid, name, phys, opts) {
    var sig = getSig(fid, name);
    if (!sig) return false;
    return setVal(fid, name, physToRaw(sig, phys), opts);
  }
  function getVal(fid, name) {
    var st = STATES.get(fid), sig = getSig(fid, name);
    if (!st || !sig) return 0;
    return rawNumber(st.bytes, sig);
  }

  /* Button pulse: bit = 1, immediate T:, slot repeat, released after holdMs */
  function pulseSignal(fid, name, holdMs) {
    var st = STATES.get(fid), sig = getSig(fid, name);
    if (!st || !sig) return;
    holdMs = holdMs || ui.pulseMs;
    if (sig.type !== 'b') {
      var lim = rawLimits(sig), cur = rawNumber(st.bytes, sig);
      var nxt = cur + 1; if (nxt > lim.max) nxt = lim.min;
      setVal(fid, name, nxt);
      return;
    }
    writeBits(st.bytes, sig.start, sig.width, 1n);
    txFrame(st);
    pushFrameLater(st);
    scheduleSave();
    syncFrameUI(st);
    if (st.pulseTimers[name]) clearTimeout(st.pulseTimers[name]);
    st.pulseTimers[name] = setTimeout(function () {
      delete st.pulseTimers[name];
      writeBits(st.bytes, sig.start, sig.width, 0n);
      txFrame(st);
      pushFrameLater(st);
      scheduleSave();
      syncFrameUI(st);
    }, holdMs);
  }

  /* Counter step (wheel 0x0A2, radio remote 0x21F): free-running value */
  function stepCounter(fid, name, delta) {
    var st = STATES.get(fid), sig = getSig(fid, name);
    if (!st || !sig) return;
    var lim = rawLimits(sig), cur = rawNumber(st.bytes, sig);
    var nxt = cur + delta;
    if (nxt > lim.max) nxt = lim.min;
    if (nxt < lim.min) nxt = lim.max;
    writeBits(st.bytes, sig.start, sig.width, BigInt(nxt));
    txFrame(st);
    pushFrameLater(st);
    scheduleSave();
    syncFrameUI(st);
  }

  /* ======================================================================
     Scenarios
     ====================================================================== */

  var Scenarios = {
    list: {
      warmup: { title: 'Engine warm-up', desc: 'Coolant 20 → 90 °C in 70 s, RPM 1250 → 800, oil = coolant - 10 °C', active: false, start: 0, info: '' },
      drive: { title: 'City drive', desc: '36 s cycle: acceleration 0-75 km/h, cruise, braking, stop · gears 1-5 → N', active: false, start: 0, info: '' },
      park: { title: 'Reverse + parking sensors', desc: 'Reverse gear, rear camera, parking sensor zones 8 → 1, beeper · 10 s', active: false, start: 0, info: '' }
    },
    toggle: function (name) {
      var sc = this.list[name]; if (!sc) return;
      if (sc.active) { sc.active = false; stopScenario(name); }
      else {
        ensureScenarioFrames(name);
        sc.active = true; sc.start = Date.now(); sc.info = T('starting...');
        if (name === 'warmup') { setPhys(0x0F6, 'COOLANT_TEMPERATURE', 20); setPhys(0x0B6, 'RPM', 1250); setPhys(0x161, 'ENGINE_OIL_TEMPERATURE', 10); }
        if (name === 'drive') { setVal(0x0F6, 'POWERTRAIN_STATUS', 2); setVal(0x0F6, 'GEN_STATUS', 1); }
      }
      this.syncUI();
    },
    syncUI: function () {
      var self = this;
      ['warmup', 'drive', 'park'].forEach(function (n) {
        var sc = self.list[n]; if (!sc._row) return;
        sc._row.classList.toggle('active', sc.active);
        if (sc._btn) { sc._btn.textContent = sc.active ? T('Stop') : T('Start'); sc._btn.classList.toggle('on', sc.active); }
        if (sc._info) { sc._info.classList.remove('live'); sc._info.textContent = T(sc._desc); }
      });
    }
  };

  function ensureScenarioFrames(name) {
    var ids = { warmup: [0x0F6, 0x0B6, 0x161], drive: [0x0B6, 0x128, 0x036], park: [0x0F6, 0x036, 0x0E1, 0x166] }[name] || [];
    ids.forEach(function (id) {
      var st = STATES.get(id);
      if (st && !st.enabled) setEnabled(st, true);
    });
  }

  function stopScenario(name) {
    if (name === 'warmup') {
      setPhys(0x0B6, 'RPM', 800);
    } else if (name === 'drive') {
      setPhys(0x0B6, 'SPEED', 0); setPhys(0x0B6, 'RPM', 800);
      setVal(0x128, 'GEAR_POSITION_TO_DISPLAY', 11);
      setVal(0x036, 'VEHICLE_DIRECTION', 0);
    } else if (name === 'park') {
      setVal(0x0F6, 'REVERSE_STATUS', 0);
      setVal(0x036, 'VEHICLE_DIRECTION', 1);
      setVal(0x0E1, 'AAS_DISPLAY_REQUEST', 0);
      setVal(0x0E1, 'REAR_PARK_ASSIST_STATUS', 6);
      setVal(0x0E1, 'SOUND_ENABLED', 0);
      ['REAR_LEFT_STATUS', 'REAR_MIDDLE_STATUS', 'REAR_RIGHT_STATUS', 'FRONT_LEFT_STATUS', 'FRONT_MIDDLE_STATUS', 'FRONT_RIGHT_STATUS'].forEach(function (s) { setVal(0x0E1, s, 7); });
      setVal(0x0E1, 'PARK_ASSIST_BEEP_INTERVAL', 63);
      setVal(0x166, 'VPARK_VIEW_DISPLAY_REQUEST', 0);
      setVal(0x166, 'VPARK_CAMERA_STATUS', 0);
      setVal(0x166, 'VPARK_ACTIVATION_STATUS', 0);
    }
  }

  function scenarioTick() {
    var now = Date.now();
    var anyActive = false, anyFinished = false;
    ['warmup', 'drive', 'park'].forEach(function (name) {
      var sc = Scenarios.list[name];
      if (!sc.active) return;
      anyActive = true;
      var el = now - sc.start;
      if (name === 'warmup') {
        var k = Math.min(el / 70000, 1);
        var coolant = Math.round(20 + 70 * k);
        var rpm = Math.round((1250 - 450 * Math.min(k * 1.6, 1)) / 5) * 5;
        setPhys(0x0F6, 'COOLANT_TEMPERATURE', coolant);
        setPhys(0x0B6, 'RPM', k >= 1 ? 800 : rpm);
        setPhys(0x161, 'ENGINE_OIL_TEMPERATURE', coolant - 10);
        sc.info = T('Coolant {0} °C · {1} rpm', [coolant, (k >= 1 ? 800 : rpm)]);
        if (k >= 1) { sc.active = false; anyFinished = true; toast('Warm-up complete: coolant 90 °C', 'ok'); }
      } else if (name === 'drive') {
        var p = (el / 1000) % 36;
        var v;
        if (p < 12) v = 75 * (p / 12);
        else if (p < 20) v = 75;
        else if (p < 28) v = 75 * (1 - (p - 20) / 8);
        else v = 0;
        v = Math.max(0, Math.round(v * 10) / 10);
        var accel = p < 12;
        var rpm2 = v > 0.5 ? Math.round((1100 + v * 26 + (accel ? 350 : 0)) / 10) * 10 : 800;
        var gear = v < 0.5 ? 0 : v < 15 ? 1 : v < 30 ? 2 : v < 45 ? 3 : v < 60 ? 4 : 5;
        var gearRaw = gear === 0 ? 2 : 10 - gear;
        setPhys(0x0B6, 'SPEED', v);
        setPhys(0x0B6, 'RPM', rpm2);
        setVal(0x128, 'GEAR_POSITION_TO_DISPLAY', gearRaw);
        setVal(0x036, 'VEHICLE_DIRECTION', v > 0.5 ? 1 : 0);
        sc.info = T('{0} km/h · {1} rpm · {2}', [v.toFixed(0), rpm2, gear === 0 ? 'N' : T('gear {0}', [gear])]);
      } else if (name === 'park') {
        if (el >= 10000) {
          sc.active = false; stopScenario('park');
        } else {
          var t = el / 1000;
          var zone = Math.max(0, Math.min(7, 7 - Math.floor(t / 9 * 8)));
          var beepPhys = Math.max(16, (zone + 1) * 64);
          var beepRaw = Math.max(1, Math.min(63, Math.round(beepPhys / 8)));
          setVal(0x0F6, 'REVERSE_STATUS', 1);
          setVal(0x036, 'VEHICLE_DIRECTION', 2);
          setVal(0x0E1, 'AAS_DISPLAY_REQUEST', 1);
          setVal(0x0E1, 'REAR_PARK_ASSIST_STATUS', 4);
          setVal(0x0E1, 'SOUND_ENABLED', 1);
          setVal(0x0E1, 'REAR_LEFT_STATUS', zone);
          setVal(0x0E1, 'REAR_MIDDLE_STATUS', zone);
          setVal(0x0E1, 'REAR_RIGHT_STATUS', zone);
          setVal(0x0E1, 'PARK_ASSIST_BEEP_INTERVAL', beepRaw);
          setVal(0x166, 'VPARK_VIEW_DISPLAY_REQUEST', 2);
          setVal(0x166, 'VPARK_CAMERA_STATUS', 1);
          setVal(0x166, 'VPARK_ACTIVATION_STATUS', 1);
          sc.info = T('zone {0} · interval {1} ms', [zone + 1, beepRaw * 8]);
        }
        if (!sc.active) { anyFinished = true; toast('Parking scenario complete', 'ok'); }
      }
      if (sc.active && sc._info) { sc._info.classList.add('live'); sc._info.textContent = sc.info; }
    });
    if (anyFinished) Scenarios.syncUI();
    if (anyActive && ui.tab === 'car') updateLiveBar();
  }

  /* ======================================================================
     Header, link status, tabs
     ====================================================================== */

  function setPill(cls, text) {
    var pill = $('connPill'); if (!pill) return;
    pill.className = 'pill' + (cls ? ' ' + cls : '');
    pill.textContent = text;
  }

  function updateConnUI() {
    var pill = $('connPill');
    if (pill) {
      if (Dev.connected && Dev.demo) { pill.className = 'pill demo'; pill.textContent = T('Demo mode'); }
      else if (Dev.connected) { pill.className = 'pill on'; pill.textContent = T('Connected'); }
      else { pill.className = 'pill'; pill.textContent = T('No connection'); }
    }
    var bC = $('btnConnect'), bD = $('btnDemo'), bX = $('btnDisconnect');
    if (bC) bC.classList.toggle('hidden', Dev.connected);
    if (bD) bD.classList.toggle('hidden', Dev.connected);
    if (bX) { bX.classList.toggle('hidden', !Dev.connected); bX.textContent = Dev.demo ? T('Exit demo') : T('Disconnect'); }
    updateLiveBar();
    updateMonitorStats();
    updateDevInfo();
  }

  function countEnabled() {
    var en = 0, slot = 0, host = 0, trig = 0, fps = 0, load = 0;
    STATES.forEach(function (st) {
      if (!st.enabled) return;
      en++;
      if (st.period > 0) {
        var f = 1000 / st.period;
        fps += f; load += f * (47 + st.dlc * 8) * 1.12;
        if (st.slot >= 0) slot++; else host++;
      } else trig++;
    });
    return { en: en, slot: slot, host: host, trig: trig, fps: fps, load: load / 125000 * 100 };
  }

  function updateLiveBar() {
    var el = $('liveBar'); if (!el) return;
    var c = countEnabled();
    el.textContent = '';
    function add(k, v) { el.appendChild(H('span', {}, k + ': ', H('b', { text: v }))); }
    add(T('Link'), Dev.connected ? (Dev.demo ? T('demo mode') : T('board v{0}', [Dev.info.v || Dev.hw || '?'])) : T('none'));
    add(T('Enabled'), T('{0} frames', [c.en]) + (c.trig ? ' · ' + T('{0} event-driven', [c.trig]) : ''));
    add(T('Firmware slots'), String(c.slot) + ((Dev.connected && !Dev.demo) ? ' / ' + (Dev.info.slots || SLOT_MAX) : ''));
    add(T('Host timer'), String(c.host));
    add(T('Rate'), T('{0} frames/s · ≈{1}% bus load', [c.fps.toFixed(0), c.load.toFixed(1)]));
    add(T('RX'), T('{0} frames/s', [Win.rxRate]));
    add(T('TX (host)'), T('{0} frames/s', [Win.txRate]));
  }

  function updateMonitorStats() {
    var el = $('monStats'); if (!el) return;
    el.textContent = '';
    function add(k, v) { el.appendChild(H('span', {}, k + ': ', H('b', { text: v }))); }
    add(T('RX'), T('{0} frames/s', [Win.rxRate]));
    add(T('TX (host)'), T('{0} frames/s', [Win.txRate]));
    add(T('RX total'), String(Dev.stats.rx));
    add(T('Host TX'), String(Dev.stats.txHost));
    if (Dev.connected) {
      var inf = Dev.info || {};
      add(T('Board'), Dev.demo ? T('demo') : T('v{0} · CAN {1}', [inf.v || '?', inf.can === '1' ? 'OK' : T('no')]));
      if (inf.used !== undefined) add(T('Slots'), inf.used + ' / ' + (inf.slots || SLOT_MAX));
      if (inf.tx !== undefined) add(T('Board TX'), inf.tx);
      if (inf.rx !== undefined) add(T('Board RX'), inf.rx);
      if (inf.err !== undefined) add(T('TX errors'), inf.err);
    } else {
      add(T('Board'), T('offline'));
    }
    add(T('Frames in DB'), String(DB.frames.length));
  }

  function refreshRxSummary() {
    var box = $('rxSummary'); if (!box) return;
    var items = Array.from(Dev.rxLast.entries()).sort(function (a, b) { return b[1].at - a[1].at; }).slice(0, 80);
    box.textContent = '';
    if (!items.length) { box.appendChild(H('span', { class: 'muted', text: T('Nothing received yet') })); return; }
    var tb = H('table', { class: 'prof-table' },
      H('thead', {}, H('tr', {}, H('th', { text: 'ID' }), H('th', { text: T('Frame') }), H('th', { text: T('Bytes') }), H('th', { text: T('Count') }), H('th', { text: T('Last seen, s ago') }))));
    var now = Date.now();
    items.forEach(function (e) {
      var id = e[0], v = e[1], def = DB.byId.get(id);
      tb.appendChild(H('tr', {},
        H('td', { text: '0x' + idHex(id) }),
        H('td', { text: def ? def.name : '-' }),
        H('td', { text: v.hex }),
        H('td', { text: String(v.count) }),
        H('td', { text: ((now - v.at) / 1000).toFixed(1) })));
    });
    box.appendChild(tb);
  }

  function rateTick() {
    Win.rxRate = Win.rx; Win.txRate = Win.tx; Win.rx = 0; Win.tx = 0;
    updateLiveBar(); updateMonitorStats();
    if (ui.tab === 'monitor') refreshRxSummary();
    if (ui.tab === 'profile') refreshProfileSummary();
  }

  function switchTab(name) {
    ui.tab = name;
    Array.prototype.forEach.call(document.querySelectorAll('#tabs button'), function (b) { b.classList.toggle('active', b.dataset.tab === name); });
    Array.prototype.forEach.call(document.querySelectorAll('.view'), function (v) { v.classList.toggle('active', v.id === 'view-' + name); });
    if (name === 'car') refreshDash();
    else if (name === 'frames') onShowFrames();
    else if (name === 'piano') updatePianoSide();
    else if (name === 'wheel') syncWheelUI();
    else if (name === 'monitor') { Mon.renderAll(); updateMonitorStats(); refreshRxSummary(); }
    else if (name === 'profile') { fillProfileText(); refreshProfileSummary(); updateConnUI(); }
  }

  function scheduleListRefresh() {
    if (listTimer) return;
    listTimer = setTimeout(function () { listTimer = null; renderFrameList(true); }, 180);
  }

  function syncFrameUI(st) {
    if (ui.tab === 'car') {
      for (var i = 0; i < ui.dashControls.length; i++) {
        var c = ui.dashControls[i];
        if (c._st === st) c._sync();
      }
    }
    if (curDetail && curDetail.st === st) refreshDetailValues();
    if (st.def.id === 0x122) updatePianoSide();
    if (st.def.id === 0x0A2 || st.def.id === 0x21F) syncWheelUI();
  }

  /* ======================================================================
     Universal signal control
     ====================================================================== */

  function niceStep(x, minStep) {
    if (!(x > 0)) return minStep || 1;
    var p = Math.pow(10, Math.floor(Math.log10(x)));
    var m = x / p;
    var n = m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10;
    var s = n * p;
    if (minStep && s < minStep) s = minStep;
    return s;
  }

  function curSigText(st, sig) {
    var raw = rawNumber(st.bytes, sig);
    if (sig.type === 'b') return raw ? T('1 (yes)') : T('0 (no)');
    if (sig.type === 'e') return raw + ' · ' + enumLabel(sig, raw);
    if (sig.type === 'u' || sig.type === 's') {
      if (sig.factor !== 1 || sig.offset !== 0) return raw + ' → ' + fmtPhys(sig, raw);
      return fmtPhys(sig, raw);
    }
    var b = rawAsBigInt(st.bytes, sig), w = sig.width;
    return '0x' + b.toString(16).toUpperCase().padStart(Math.ceil(w / 4), '0');
  }

  function sigMetaText(sig) {
    var t = sig.type === 'b' ? 'bool' : sig.type === 'u' ? 'uint' : sig.type === 's' ? 'sint' : sig.type === 'e' ? 'enum' : 'raw';
    var a = [T('bits {0}', [sig.bits]), T('{0} bits', [sig.width]), t];
    if (sig.type === 'u' || sig.type === 's') {
      if (sig.factor !== 1 || sig.offset !== 0) a.push('×' + sig.factor + (sig.offset ? (sig.offset > 0 ? '+' : '') + sig.offset : ''));
      if (sig.min !== null && sig.min !== undefined) a.push('min ' + sig.min);
      if (sig.max !== null && sig.max !== undefined) a.push('max ' + sig.max);
      if (sig.units) a.push(sig.units);
    }
    if (sig.invalid !== null && sig.invalid !== undefined) a.push('invalid ' + sig.invalid);
    if (sig.def !== null && sig.def !== undefined) a.push('def ' + sig.def);
    if (sig.mux !== null && sig.mux !== undefined) a.push('mux ' + sig.mux);
    return a.join(' · ');
  }

  function makeControl(fid, name, opts) {
    opts = opts || {};
    var st = STATES.get(fid), sig = getSig(fid, name);
    if (!st || !sig) {
      console.warn('No such signal in DB:', idHex(fid), name);
      return H('div', { class: 'ctl' }, H('div', { class: 'ctl-label' }, H('span', { class: 'lbl', text: T('⚠ no signal {0} · {1}', [idHex(fid), name]) })));
    }
    var label = opts.label || sigTitle(sig);
    var labelEl = H('span', { class: 'lbl', text: label, title: sig.en || '' });
    var nameEl = H('span', { class: 'sig-n', text: name });
    var inputBox = H('div', { class: 'ctl-input' });
    var root = H('div', { class: 'ctl' }, H('div', { class: 'ctl-label' }, labelEl, nameEl), inputBox);
    root._st = st; root._sig = sig;
    var sync = function () {};
    var cur = function () { return rawNumber(st.bytes, sig); };

    if (sig.type === 'b') {
      var cb = H('input', { type: 'checkbox', checked: cur() !== 0 });
      cb.addEventListener('change', function () { setVal(fid, name, cb.checked ? 1 : 0); });
      inputBox.appendChild(cb);
      root.classList.add('switch-row');
      root.addEventListener('click', function (ev) {
        if (ev.target === cb) return;
        if (ev.target.tagName === 'SELECT' || ev.target.tagName === 'OPTION' || ev.target.tagName === 'INPUT') return;
        cb.checked = !cb.checked;
        setVal(fid, name, cb.checked ? 1 : 0);
      });
      sync = function () { var v = cur() !== 0; if (cb.checked !== v) cb.checked = v; };
    } else if (sig.type === 'e') {
      var sel = H('select');
      (sig.values || []).forEach(function (v) {
        sel.appendChild(H('option', { value: String(v.raw), text: v.raw + ' - ' + (I18N.pick(v.en, v.ru) || '?') }));
      });
      if (!sig.values || !sig.values.length) sel.appendChild(H('option', { value: '0', text: '0' }));
      sel.value = String(cur());
      sel.addEventListener('change', function () { setVal(fid, name, parseInt(sel.value, 10)); });
      inputBox.appendChild(sel);
      sync = function () { var s = String(cur()); if (sel.value !== s) sel.value = s; };
    } else if (sig.type === 'u' || sig.type === 's') {
      var step = opts.step || physStep(sig);
      var lim = rawLimits(sig);
      var pRawMin = round12(lim.min * sig.factor + sig.offset);
      var pRawMax = round12(lim.max * sig.factor + sig.offset);
      var pMin = (sig.min !== null && sig.min !== undefined) ? sig.min : pRawMin;
      var pMax = (sig.max !== null && sig.max !== undefined) ? sig.max : pRawMax;
      if (!(pMax > pMin)) { pMin = pRawMin; pMax = pRawMax; }
      var tip = sigMetaText(sig);
      var num = H('input', {
        type: 'number', step: String(step), min: String(pMin), max: String(pMax), value: fmtNum(rawToPhys(sig, cur())), title: tip
      });
      num.addEventListener('change', function () {
        var v = parseFloat(num.value.replace(',', '.'));
        if (!isFinite(v)) { sync(); return; }
        var raw = physToRaw(sig, v);
        if (raw < lim.min) raw = lim.min;
        if (raw > lim.max) raw = lim.max;
        setVal(fid, name, raw);
        sync();
      });
      var unit = H('span', { class: 'unit', text: sig.units || '' });
      if (opts.range) {
        var rstep = niceStep((pMax - pMin) / 200, step);
        var rng = H('input', { type: 'range', min: String(pMin), max: String(pMax), step: String(rstep), value: String(rawToPhys(sig, cur())), title: tip });
        rng.addEventListener('input', function () {
          var v = parseFloat(rng.value);
          var raw = physToRaw(sig, v);
          if (raw < lim.min) raw = lim.min;
          if (raw > lim.max) raw = lim.max;
          setVal(fid, name, raw);
          if (document.activeElement !== num) num.value = fmtNum(rawToPhys(sig, raw));
        });
        inputBox.appendChild(rng);
        inputBox.appendChild(num);
        inputBox.appendChild(unit);
        sync = function () {
          var p = rawToPhys(sig, cur());
          rng.value = String(p);
          if (document.activeElement !== num) num.value = fmtNum(p);
        };
      } else {
        inputBox.appendChild(num);
        inputBox.appendChild(unit);
        sync = function () {
          var p = rawToPhys(sig, cur());
          if (document.activeElement !== num) num.value = fmtNum(p);
        };
      }
    } else {
      var ro = H('span', { class: 'ro', title: sigMetaText(sig) });
      inputBox.appendChild(ro);
      sync = function () {
        var b = rawAsBigInt(st.bytes, sig), w = sig.width;
        var hex = b.toString(16).toUpperCase().padStart(Math.ceil(w / 4), '0');
        var txt = '0x' + hex;
        if (w % 8 === 0 && w <= 64) {
          var bytes = [];
          for (var i = 0; i < w / 8; i++) bytes.push((b >> BigInt((w / 8 - 1 - i) * 8)) & 0xFFn);
          var ascii = bytes.map(function (x) { var n = Number(x); return (n >= 0x20 && n <= 0x7E) ? String.fromCharCode(n) : '·'; }).join('');
          txt += ' «' + ascii + '»';
        }
        ro.textContent = txt + ' · ' + curSigText(st, sig);
      };
    }
    root._sync = sync;
    sync();
    if (opts.register) opts.register.push(root);
    return root;
  }

  /* ======================================================================
     Car tab
     ====================================================================== */

  var DASH_CARDS = [
    {
      title: 'Ignition and power', ign: true, items: [
        '0F6:MAIN_STATUS', '0F6:POWERTRAIN_STATUS', '0F6:GEN_STATUS', '0F6:CONFIG_MODE',
        '036:POWER_MANAGEMENT', '036:ECO_MODE',
        { f: 0x036, s: 'RADIO_ON_OFF_TOGGLE', pulse: true, label: 'Radio on/off button (pulse)' },
        '036:RADIO_ON_OFF_SYNC', '036:MEDIA_SHUTDOWN_REQUEST',
        { f: 0x036, s: 'AMBIENT_LIGHT_LEVEL_FMUX', range: true },
        { f: 0x036, s: 'BRIGHTNESS', range: true },
        '036:RHEOSTAT_TYPE', '036:DAYNIGHT_STATUS', '036:DARK_MODE', '036:RESYNCHRONIZATION'
      ]
    },
    { title: 'Scenarios', custom: 'scenarios' },
    {
      title: 'Engine and gauges', items: [
        { f: 0x0B6, s: 'RPM', range: true },
        { f: 0x0B6, s: 'SPEED', range: true },
        { f: 0x0F6, s: 'COOLANT_TEMPERATURE', range: true },
        { f: 0x161, s: 'ENGINE_OIL_TEMPERATURE', range: true },
        { f: 0x161, s: 'FILTERED_FUEL_LEVEL', range: true },
        { f: 0x0F6, s: 'EXTERNAL_FILTERED_TEMPERATURE', range: true },
        '0F6:TOTAL_MILEAGE', '128:GEAR_POSITION_TO_DISPLAY', '128:DRIVE_GEAR', '0F6:WHEEL_POSITION', '0F6:FRONT_WIPERS_STATUS'
      ]
    },
    {
      title: 'Lights, turn signals, instrument cluster', items: [
        '128:SIDELIGHTS', '128:LOW_BEAM', '128:FULL_BEAM', '128:DAYLIGHTS', '128:FRONT_FOG_LIGHTS', '128:REAR_FOG_LIGHTS',
        '128:LEFT_TURN', '128:RIGHT_TURN', '128:WARNINGS', '128:PARKING_BRAKES', '128:LOW_FUEL', '128:FRONT_LEFT_SEATBELT',
        '0F6:BLINKERS_STATUS', '0F6:FRONT_WIPERS_STATUS'
      ]
    },
    {
      title: 'Climate', items: [
        '2AD:CENTER_TEMPERATURE_SETPOINT', '2AD:AIR_INLET_SETPOINT',
        { f: 0x2AD, s: 'FRONT_BLOWER_MOTOR_SETPOINT', range: true },
        '2AD:AC_LCD_DISPLAY_OFF_REQUEST', '2AD:HEATED_WINDSHIELD_INDICATOR_REQUEST',
        '350:AC_MODE_REQUEST', '350:AC_MAX_STATUS', '350:MONO_MODE_STATUS', '350:AQS_STATUS', '350:MODE',
        '350:FRONT_LEFT_TEMP_SETPOINT_VALUE', '350:FRONT_RIGHT_TEMP_SETPOINT_VALUE', '350:FRONT_BLOWER_MANUAL_SPEED_DISPLAY',
        '350:FRONT_LEFT_AIRFLOW_DISTRIBUTION', '350:FRONT_RIGHT_AIRFLOW_DISTRIBUTION',
        '350:REAR_WINDSHIELD_HEAT', '350:VISIBILITY_REQUEST', '350:HEATED_WINDSCREEN_ACTIVATION_REQUEST',
        '350:REST_MODE_STATUS', '350:ENERGY_SAVER_MODE_STATUS',
        '350:FRONT_LEFT_SEAT_HEATING_REQUEST', '350:FRONT_RIGHT_SEAT_HEATING_REQUEST',
        '350:FRONT_LEFT_SEAT_VENTILATION_REQUEST', '350:FRONT_RIGHT_SEAT_VENTILATION_REQUEST'
      ]
    },
    {
      title: 'Parking, camera, parking sensors', custom: 'parking', items: [
        '0F6:REVERSE_STATUS', '036:VEHICLE_DIRECTION',
        '0E1:AAS_DISPLAY_REQUEST', '0E1:REAR_PARK_ASSIST_STATUS', '0E1:FRONT_STATUS', '0E1:SOUND_ENABLED',
        '0E1:REAR_LEFT_STATUS', '0E1:REAR_MIDDLE_STATUS', '0E1:REAR_RIGHT_STATUS',
        '0E1:FRONT_LEFT_STATUS', '0E1:FRONT_MIDDLE_STATUS', '0E1:FRONT_RIGHT_STATUS',
        { f: 0x0E1, s: 'PARK_ASSIST_BEEP_INTERVAL', range: true },
        '166:VPARK_VIEW_DISPLAY_REQUEST', '166:VPARK_CAMERA_STATUS', '166:VPARK_ACTIVATION_STATUS', '166:PARK_CAMERA_VIEW_DISPLAY'
      ]
    },
    {
      title: 'Driving modes and options', items: [
        '036:DYNAMIC_PACK_ACTIVATION', '268:CURRENT_VEHICLE_MODE', '268:DYNAMIC_MODE_SELECTED_SYNTHESIS',
        '268:VEHICLE_MODE_SELECTOR_CONFIGURATION',
        '268:DRIVER_MASSAGE_STATUS', '268:PASSENGER_MASSAGE_STATUS',
        { f: 0x268, s: 'DRIVER_MASSAGE_BUTTON_STATUS', pulse: true, label: 'Driver massage button (pulse)' },
        { f: 0x268, s: 'PASSENGER_MASSAGE_BUTTON_STATUS', pulse: true, label: 'Passenger massage button (pulse)' },
        '268:ASR_CONNECTION_STATUS', '268:DYNAMIC_MODE_HMI_FEEDBACK'
      ]
    },
    {
      title: 'Language, units, personalization', items: [
        '260:VEHICLE_LANGUAGE', '260:DISTANCE_UNIT', '260:TEMPERATURE_UNIT', '260:CONFIG_VOLUME_UNIT', '260:CONFIG_CONSUMPTION_UNIT',
        '260:AMBIENT_LIGHTING_LEVEL', '260:ACTIVE_USER_PROFILE', '260:FOLLOW_ME_HOME',
        '260:AUTOMATIC_HEADLIGHTS_SWITCHING_ON', '260:DRIVER_GREETING'
      ]
    }
  ];

  function parseItem(it) {
    if (typeof it === 'string') {
      var p = it.split(':');
      return { f: parseInt(p[0], 16), s: p[1] };
    }
    return {
      f: typeof it.f === 'string' ? parseInt(it.f, 16) : it.f,
      s: it.s, label: it.label, range: it.range, step: it.step, pulse: it.pulse
    };
  }

  function buildIgnPresets() {
    var box = H('div', { class: 'ign-presets' });
    [['stop', 'Off'], ['acc', 'ACC'], ['ign', 'Ignition'], ['run', 'Engine running']].forEach(function (m) {
      box.appendChild(H('button', { class: 'btn btn-sm', text: T(m[1]), onclick: function () { setIgnition(m[0]); } }));
    });
    return box;
  }

  function setIgnition(mode) {
    var main = 0, pt = 0, gen = 0, pm = 0, rpm = 0;
    if (mode === 'acc') { main = 1; pm = 1; }
    else if (mode === 'ign') { main = 1; pm = 1; gen = 1; rpm = 900; }
    else if (mode === 'run') { main = 1; pm = 1; gen = 1; pt = 2; rpm = 850; }
    setVal(0x0F6, 'MAIN_STATUS', main);
    setVal(0x0F6, 'POWERTRAIN_STATUS', pt);
    setVal(0x0F6, 'GEN_STATUS', gen);
    setVal(0x036, 'POWER_MANAGEMENT', pm);
    setPhys(0x0B6, 'RPM', rpm);
    setPhys(0x0B6, 'SPEED', 0);
    refreshDash();
  }

  function setParking(on) {
    if (on) {
      setVal(0x0F6, 'REVERSE_STATUS', 1);
      setVal(0x036, 'VEHICLE_DIRECTION', 2);
      setVal(0x0E1, 'AAS_DISPLAY_REQUEST', 1);
      setVal(0x0E1, 'REAR_PARK_ASSIST_STATUS', 4);
      setVal(0x0E1, 'SOUND_ENABLED', 1);
      ['REAR_LEFT_STATUS', 'REAR_MIDDLE_STATUS', 'REAR_RIGHT_STATUS'].forEach(function (s) { setVal(0x0E1, s, 3); });
      setVal(0x0E1, 'PARK_ASSIST_BEEP_INTERVAL', 24);
      setVal(0x166, 'VPARK_VIEW_DISPLAY_REQUEST', 2);
      setVal(0x166, 'VPARK_CAMERA_STATUS', 1);
      setVal(0x166, 'VPARK_ACTIVATION_STATUS', 1);
    } else {
      setVal(0x0F6, 'REVERSE_STATUS', 0);
      setVal(0x036, 'VEHICLE_DIRECTION', 1);
      setVal(0x0E1, 'AAS_DISPLAY_REQUEST', 0);
      setVal(0x0E1, 'REAR_PARK_ASSIST_STATUS', 6);
      setVal(0x0E1, 'SOUND_ENABLED', 0);
      ['REAR_LEFT_STATUS', 'REAR_MIDDLE_STATUS', 'REAR_RIGHT_STATUS', 'FRONT_LEFT_STATUS', 'FRONT_MIDDLE_STATUS', 'FRONT_RIGHT_STATUS'].forEach(function (s) { setVal(0x0E1, s, 7); });
      setVal(0x0E1, 'PARK_ASSIST_BEEP_INTERVAL', 63);
      setVal(0x166, 'VPARK_VIEW_DISPLAY_REQUEST', 0);
      setVal(0x166, 'VPARK_CAMERA_STATUS', 0);
      setVal(0x166, 'VPARK_ACTIVATION_STATUS', 0);
    }
    refreshDash();
  }

  function buildParkingPresets() {
    var box = H('div', { class: 'ign-presets' });
    box.appendChild(H('button', { class: 'btn btn-sm', text: T('Reverse + parking sensors'), onclick: function () { setParking(true); } }));
    box.appendChild(H('button', { class: 'btn btn-sm', text: T('Parking off'), onclick: function () { setParking(false); } }));
    return box;
  }

  function buildScenarioCard(card) {
    var box = H('div', { class: 'scenario-box' });
    ['warmup', 'drive', 'park'].forEach(function (name) {
      var sc = Scenarios.list[name];
      var info = H('span', { class: 'info', text: T(sc.desc) });
      var btn = H('button', { class: 'btn btn-sm', text: T('Start'), onclick: function () { Scenarios.toggle(name); } });
      var row = H('div', { class: 'scenario' }, H('div', {}, H('b', { text: T(sc.title) }), info), btn);
      sc._row = row; sc._btn = btn; sc._info = info; sc._desc = sc.desc;
      box.appendChild(row);
    });
    card.appendChild(box);
  }

  function makePulseRow(item) {
    var sig = getSig(item.f, item.s);
    var label = item.label ? T(item.label) : (sig ? sigTitle(sig) : item.s);
    var btn = H('button', { class: 'btn btn-sm', text: T('Press') });
    btn.addEventListener('click', function () {
      pulseSignal(item.f, item.s);
      btn.classList.add('on');
      setTimeout(function () { btn.classList.remove('on'); }, ui.pulseMs);
    });
    return H('div', { class: 'ctl' },
      H('div', { class: 'ctl-label' }, H('span', { class: 'lbl', text: label }), H('span', { class: 'sig-n', text: item.s })),
      H('div', { class: 'ctl-input' }, btn));
  }

  function buildDashboard() {
    var root = $('dashCards'); if (!root) return;
    DASH_CARDS.forEach(function (spec) {
      var card = H('div', { class: 'card' });
      card.appendChild(H('h3', { class: 'card-title', text: T(spec.title) }));
      if (spec.ign) card.appendChild(buildIgnPresets());
      if (spec.custom === 'scenarios') buildScenarioCard(card);
      if (spec.custom === 'parking') card.appendChild(buildParkingPresets());
      if (spec.items) spec.items.forEach(function (it) {
        var item = parseItem(it);
        if (item.pulse) card.appendChild(makePulseRow(item));
        else card.appendChild(makeControl(item.f, item.s, { label: item.label, range: item.range, step: item.step, register: ui.dashControls }));
      });
      root.appendChild(card);
    });
  }

  function refreshDash() {
    ui.dashControls.forEach(function (c) { c._sync(); });
    Scenarios.syncUI();
    updateLiveBar();
  }

  /* ======================================================================
     Frames & signals tab
     ====================================================================== */

  function frameMatches(def) {
    var st = STATES.get(def.id);
    if (ui.filter === 'car' && !isCarFrame(def)) return false;
    if (ui.filter === 'nac' && !isNacFrame(def)) return false;
    if (ui.filter === 'enabled' && !st.enabled) return false;
    if (ui.filter === 'w2' && !(def.w2 & 3)) return false;
    if (ui.filter === 'w4' && !(def.w4 & 3)) return false;
    if (ui.filter === 'trig' && def.period !== 0) return false;
    if (ui.filter === 'nosig' && def.sigs.length) return false;
    var q = ui.search.trim().toUpperCase().replace(/^0X/, '');
    if (!q) return true;
    var toks = q.split(/\s+/);
    for (var i = 0; i < toks.length; i++) {
      var tk = toks[i].replace(/^0X/, '');
      var hit = false;
      if (/^[0-9A-F]{1,3}$/.test(tk) && idHex(def.id).indexOf(tk) >= 0) hit = true;
      if (!hit) {
        if (def.name.toUpperCase().indexOf(tk) >= 0) hit = true;
        else if ((def.ru || '').toUpperCase().indexOf(tk) >= 0) hit = true;
        else if ((def.en || '').toUpperCase().indexOf(tk) >= 0) hit = true;
        else {
          for (var j = 0; j < def.sigs.length; j++) {
            var s = def.sigs[j];
            if (s.name.toUpperCase().indexOf(tk) >= 0 || (s.ru || '').toUpperCase().indexOf(tk) >= 0 || (s.en || '').toUpperCase().indexOf(tk) >= 0) { hit = true; break; }
          }
        }
      }
      if (!hit) return false;
    }
    return true;
  }

  function frameRow(def) {
    var st = STATES.get(def.id);
    var marks = H('div', { class: 'fmarks' });
    if (st.enabled) {
      marks.appendChild(H('span', {
        class: 'dot' + (st.slot >= 0 ? '' : ' host'),
        title: st.slot >= 0 ? T('firmware slot #{0}', [st.slot]) : (st.period > 0 ? T('host timer') : T('event-driven'))
      }));
    }
    if (isCarFrame(def)) marks.appendChild(H('span', { class: 'badge car', text: '→NAC', title: T('Sent by the car, received by NAC (OVIP)') }));
    if (isNacFrame(def)) marks.appendChild(H('span', { class: 'badge nac', text: 'NAC→', title: T('Sent by NAC (OVIP)') }));
    if (isVucFrame(def)) marks.appendChild(H('span', { class: 'badge vuc', text: 'VUC', title: T('Consumed by VUC (vuc_key), not by the Linux part of NAC') }));
    if (def.w2 & 3) marks.appendChild(H('span', { class: 'badge w2', text: 'W2', title: T('Present in g_CanFrameInfo_Table of Wave 2') }));
    if (def.w4 & 3) marks.appendChild(H('span', { class: 'badge w4', text: 'W4', title: T('Present in g_CanFrameInfo_Table of Wave 4') }));
    return H('div', { class: 'frame-row' + (def.id === ui.selFrame ? ' active' : ''), dataset: { id: String(def.id) }, onclick: function () { selectFrame(def.id); } },
      H('span', { class: 'fid', text: '0x' + idHex(def.id) }),
      H('span', { class: 'fname' }, H('b', { text: def.name }), H('span', { text: I18N.pick(def.en, def.ru) })),
      marks);
  }

  function renderFrameList(keepScroll) {
    var list = $('frameList'); if (!list) return;
    var sc = list.scrollTop;
    list.textContent = '';
    var n = 0, frag = document.createDocumentFragment();
    DB.frames.forEach(function (def) {
      if (!frameMatches(def)) return;
      n++;
      frag.appendChild(frameRow(def));
    });
    list.appendChild(frag);
    var lc = $('listCount'); if (lc) lc.textContent = T('Shown: {0} of {1}', [n, DB.frames.length]);
    if (keepScroll) list.scrollTop = sc;
  }

  function selectFrame(id) {
    ui.selFrame = id;
    Array.prototype.forEach.call(document.querySelectorAll('#frameList .frame-row'), function (r) { r.classList.toggle('active', Number(r.dataset.id) === id); });
    renderDetail();
  }

  function onShowFrames() {
    if (!ui.framesShown) {
      ui.framesShown = true;
      var s = $('frameSearch'); if (s) ui.search = s.value || '';
    }
    renderFrameList(true);
    renderDetail();
  }

  function slotText(st) {
    if (!st.enabled) return T('not transmitted');
    if (st.period <= 0) return T('on change (T: on edit)');
    if (st.slot >= 0) return T('slot #{0} · {1} ms', [st.slot, st.period]);
    if (Dev.connected && !Dev.demo) return T('host timer · {0} ms', [st.period]);
    if (Dev.connected && Dev.demo) return T('demo · {0} ms', [st.period]);
    return T('no link · {0} ms', [st.period]);
  }

  function renderDetail() {
    var def = DB.byId.get(ui.selFrame);
    var root = $('detail'); if (!root || !def) return;
    var st = STATES.get(def.id);
    root.textContent = '';
    ui.detailRows = [];

    root.appendChild(H('div', { class: 'fd-head' },
      H('span', { class: 'fd-id', text: '0x' + idHex(def.id) }),
      H('span', { class: 'fd-name', text: def.name }),
      frameBadges(def).map(function (b) { return H('span', { class: 'badge ' + b.cls, text: b.text }); })));
    var prim = I18N.pick(def.en, def.ru), sec = (I18N.current() === 'ru') ? def.en : def.ru;
    if (prim) root.appendChild(H('div', { class: 'fd-desc', text: prim }));
    if (sec && sec !== prim) root.appendChild(H('div', { class: 'fd-obs', text: sec }));
    if (def.obs) root.appendChild(H('div', { class: 'fd-obs', text: T('Observations: {0}', [Array.isArray(def.obs) ? def.obs.join(' · ') : def.obs]) }));

    function w2txt(v) { var a = []; if (v & 1) a.push(T('sends')); if (v & 2) a.push(T('receives')); if (v & 4) a.push('USDT'); return a.length ? a.join(', ') : '-'; }
    var meta = H('div', { class: 'fd-meta' });
    function mrow(k, v) { meta.appendChild(H('div', {}, H('span', { class: 'k', text: k + ': ' }), H('span', { class: 'v', text: v }))); }
    mrow(T('Periodicity (DB)'), (def.pr && def.pr.length) ? def.pr.join(', ') : (def.period ? T('{0} ms', [def.period]) : T('event-driven')));
    mrow(T('Senders'), def.tx.join(', ') || '-');
    mrow(T('Receivers'), def.rx.join(', ') || '-');
    mrow(T('Length'), T('{0} bytes', [def.len]));
    mrow(T('NAC table'), 'W2: ' + w2txt(def.w2) + ' · W4: ' + w2txt(def.w4));
    if (isVucFrame(def)) meta.appendChild(H('div', {}, H('span', { class: 'k', text: 'VUC: ' }), H('span', { class: 'v', text: T('consumed by the VUC controller (vuc_key), not by the Linux part of NAC') })));
    root.appendChild(meta);

    /* frame controls */
    var chk = H('input', { type: 'checkbox', checked: st.enabled });
    chk.addEventListener('change', function () { setEnabled(st, chk.checked); });
    var per = H('input', { type: 'number', min: '0', max: '30000', step: '50', value: String(st.period) });
    per.addEventListener('change', function () {
      var v = parseInt(per.value, 10); if (!isFinite(v) || v < 0) v = 0; if (v > 30000) v = 30000;
      st.period = v; per.value = String(v); onPeriodChanged(st);
    });
    var slotEl = H('span', { class: 'badge' });
    var sendBtn = H('button', {
      class: 'btn btn-sm', text: T('Send now (T:)'), onclick: function () {
        if (!Dev.connected) { toast('No link to the board (connect or enable demo mode)', 'err'); return; }
        txFrame(st);
      }
    });
    var ctrl = H('div', { class: 'fd-ctrl' },
      H('div', { class: 'group' }, H('label', { class: 'inline' }, chk, ' ' + T('Transmit'))),
      H('div', { class: 'group' }, H('span', { class: 'small muted', text: T('period, ms:') }), per, H('span', { class: 'small muted', text: T('(0 = on change)') })),
      slotEl, H('span', { class: 'spacer' }), sendBtn);
    if (def.id === 0x122) ctrl.appendChild(H('button', { class: 'btn btn-sm', text: T('Piano 0x122 →'), onclick: function () { switchTab('piano'); } }));
    if (def.id === 0x0A2 || def.id === 0x21F) ctrl.appendChild(H('button', { class: 'btn btn-sm', text: T('Steering wheel remote →'), onclick: function () { switchTab('wheel'); } }));
    root.appendChild(ctrl);

    /* bytes */
    var rawCode = H('code', { text: bytesToHex(st.bytes, st.dlc) });
    var hexInput = H('input', { type: 'text', value: bytesToHex(st.bytes, st.dlc), maxlength: String(st.dlc * 2), spellcheck: false });
    var hexErr = H('span', { class: 'err-msg' });
    function applyHex() {
      var t = hexInput.value.trim().toUpperCase();
      if (!/^[0-9A-F]+$/.test(t) || t.length > st.dlc * 2) { hexErr.textContent = T('need 1-{0} HEX digits', [st.dlc * 2]); return; }
      var b = hexToBytes(t, st.dlc);
      st.bytes.set(b.subarray(0, st.dlc));
      hexErr.textContent = '';
      onFrameEdited(st);
      refreshDetailValues();
    }
    hexInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') applyHex(); });
    hexInput.addEventListener('change', applyHex);
    root.appendChild(H('div', { class: 'raw-row' },
      H('span', { class: 'small muted', text: T('Bytes ({0}):', [st.dlc]) }), rawCode,
      H('span', { class: 'small muted', text: T('edit:') }), hexInput,
      H('span', { class: 'small muted', text: 'HEX' }), hexErr,
      H('button', {
        class: 'btn btn-xs', text: T('Reset to default'), onclick: function () {
          st.bytes.set(defaultBytes(def).subarray(0, st.dlc)); onFrameEdited(st); refreshDetailValues();
        }
      })));

    /* reception from the bus */
    var liveHex = H('span', { class: 'lv' });
    var liveAge = H('span', { class: 'small muted' });
    var liveCount = H('span', { class: 'small muted' });
    var liveDesc = H('div', { class: 'small', style: 'margin-top:4px' });
    root.appendChild(H('div', { class: 'fd-live' },
      H('b', { text: T('Received from bus') + ': ' }), liveHex, ' ', liveAge, ' ', liveCount, liveDesc));

    /* signals */
    var table = H('div', { class: 'sig-table' });
    if (def.sigs.length) {
      table.appendChild(H('div', { class: 'sig-row sig-head' },
        H('span', { text: T('Signal') }), H('span', { text: T('Value (editor)') }), H('span', { text: T('Parameters · current') })));
      def.sigs.forEach(function (sig) {
        var info = H('div', { class: 'sig-info' },
          H('span', { class: 'sn', text: sig.name }),
          H('span', { class: 'sd', text: sigTitle(sig), title: sig.en || '' }));
        var ctl = makeControl(def.id, sig.name, {});
        var svCur = H('span', { class: 'sv-cur' });
        var val = H('div', { class: 'sig-val' }, H('span', { class: 'sv-meta', text: sigMetaText(sig) }), ' · ', svCur);
        ctl._svCur = svCur;
        ui.detailRows.push(ctl);
        table.appendChild(H('div', { class: 'sig-row' }, info, H('div', { class: 'sig-ctl' }, ctl), val));
      });
    } else {
      table.appendChild(H('div', { class: 'small muted', style: 'margin-top:10px', text: T('The PSA-RE database has no signal description for this frame - edit the bytes manually (HEX) and send via T: / slot') }));
    }
    root.appendChild(table);

    curDetail = {
      st: st, chk: chk, per: per, slotEl: slotEl, hexInput: hexInput, hexErr: hexErr, rawCode: rawCode,
      liveHex: liveHex, liveDesc: liveDesc, liveAge: liveAge, liveCount: liveCount
    };
    refreshDetailValues();
  }

  function refreshDetailValues() {
    var d = curDetail; if (!d) return;
    var st = d.st;
    if (d.chk.checked !== !!st.enabled) d.chk.checked = !!st.enabled;
    if (document.activeElement !== d.per && String(st.period) !== d.per.value) d.per.value = String(st.period);
    var hx = bytesToHex(st.bytes, st.dlc);
    if (document.activeElement !== d.hexInput && d.hexInput.value !== hx) d.hexInput.value = hx;
    d.rawCode.textContent = hx;
    d.slotEl.textContent = slotText(st);
    d.slotEl.className = 'badge ' + (st.slot >= 0 ? 'slot' : (st.enabled ? (st.period > 0 ? '' : 'ok') : 'no'));
    for (var i = 0; i < ui.detailRows.length; i++) {
      var c = ui.detailRows[i];
      if (c._st !== st) continue;
      c._sync();
      if (c._svCur) c._svCur.textContent = curSigText(st, c._sig);
    }
    updateLiveBox();
  }

  function updateLiveBox() {
    var d = curDetail; if (!d || !d.liveHex) return;
    var st = d.st;
    if (!st.rx) {
      d.liveHex.textContent = '-';
      d.liveAge.textContent = '';
      d.liveCount.textContent = '';
      d.liveDesc.textContent = isNacFrame(st.def) ? T('No frame from NAC received yet (board connection required)') : T('Not seen on the bus yet');
      return;
    }
    d.liveHex.textContent = bytesToHex(st.rx, st.rx.length);
    var ms = Math.round(nowMs() - st.rxAt);
    d.liveAge.textContent = '· ' + (ms < 1500 ? T('just now') : T('{0} s ago', [(ms / 1000).toFixed(1)]));
    d.liveCount.textContent = '· ' + T('total {0}', [st.rxCount]);
    var parts = [];
    for (var i = 0; i < st.def.sigs.length && parts.length < 14; i++) {
      var s = st.def.sigs[i]; if (s.width > 32) continue;
      var raw = rawNumber(st.rx, s), txt;
      if (s.type === 'b') { if (!raw) continue; txt = s.name; }
      else if (s.type === 'e') txt = s.name + '=' + enumLabel(s, raw);
      else if (s.type === 'u' || s.type === 's') txt = s.name + '=' + fmtPhys(s, raw);
      else continue;
      parts.push(txt);
    }
    d.liveDesc.textContent = parts.join(' · ');
  }

  function scheduleLiveRefresh(st) {
    if (ui.liveTimer) return;
    ui.liveTimer = setTimeout(function () {
      ui.liveTimer = null;
      if (curDetail && curDetail.st === st) updateLiveBox();
    }, 200);
  }

  /* ======================================================================
     Piano · FMUX 0x122 tab
     ====================================================================== */

  var PIANO_KEYS = (function () {
    var keys = [];
    for (var k = 1; k <= 44; k++) keys.push({ n: k, s: 'PANEL_KEY_' + k + '_PRESSED' });
    keys.push({ n: 45, s: 'FRONT_PANEL_KEY45_PRESSED' });
    keys.push({ n: 'BP', s: 'FRONT_PANEL_BP_KEY_PRESSED', bp: true });
    return keys;
  })();
  var pianoKeyEls = {};

  function pianoFindKey(n) { for (var i = 0; i < PIANO_KEYS.length; i++) if (String(PIANO_KEYS[i].n) === String(n)) return PIANO_KEYS[i]; return null; }
  function keyLabelOf(k) { return ui.pianoLabels[String(k.n)] || ''; }

  function buildPiano() {
    var box = $('pianoKeys'); if (!box) return;
    var frag = document.createDocumentFragment();
    PIANO_KEYS.forEach(function (k) {
      if (k.bp) return;
      var sig = getSig(0x122, k.s);
      var el = H('button', { class: 'pkey', type: 'button', title: k.s + ' · ' + (sig ? sig.bits : '?'), dataset: { n: String(k.n) } },
        H('span', { class: 'kn', text: String(k.n) }),
        H('span', { class: 'kb', text: sig ? sig.bits : '' }),
        H('span', { class: 'kl', text: keyLabelOf(k) }));
      el.addEventListener('pointerdown', function (ev) { ev.preventDefault(); pressKey(k, true); });
      el.addEventListener('pointerup', function () { pressKey(k, false); });
      el.addEventListener('pointerleave', function () { pressKey(k, false); });
      el.addEventListener('pointercancel', function () { pressKey(k, false); });
      el.addEventListener('dblclick', function (ev) { ev.preventDefault(); selectKeyForLabel(k); });
      pianoKeyEls[String(k.n)] = el;
      frag.appendChild(el);
    });
    box.appendChild(frag);
    var bp = $('bpKey');
    if (bp) {
      var bk = pianoFindKey('BP');
      bp.addEventListener('pointerdown', function (ev) { ev.preventDefault(); pressKey(bk, true); });
      bp.addEventListener('pointerup', function () { pressKey(bk, false); });
      bp.addEventListener('pointerleave', function () { pressKey(bk, false); });
      bp.addEventListener('pointercancel', function () { pressKey(bk, false); });
      bp.addEventListener('dblclick', function (ev) { ev.preventDefault(); selectKeyForLabel(bk); });
      pianoKeyEls['BP'] = bp;
    }
    window.addEventListener('pointerup', function () {
      var st = STATES.get(0x122), changed = false;
      PIANO_KEYS.forEach(function (k) {
        var sig = getSig(0x122, k.s); if (!sig) return;
        if (rawNumber(st.bytes, sig) !== 0) { writeBits(st.bytes, sig.start, sig.width, 0n); changed = true; }
      });
      if (changed) { txFrame(st); pushFrameLater(st); scheduleSave(); updatePianoSide(); }
    });

    var inp = $('keyLabelInput');
    if (inp) inp.addEventListener('input', function () { if (ui.selKey) setKeyLabel(ui.selKey, inp.value); });
    var clr = $('keyLabelClear');
    if (clr) clr.addEventListener('click', function () { if (ui.selKey) { setKeyLabel(ui.selKey, ''); if (inp) inp.value = ''; } });
    var per = $('pianoPeriodic');
    if (per) per.addEventListener('change', function () { setEnabled(STATES.get(0x122), per.checked); });
    var send = $('pianoSend');
    if (send) send.addEventListener('click', function () {
      if (!Dev.connected) { toast('No link to the board (connect or enable demo mode)', 'err'); return; }
      txFrame(STATES.get(0x122));
    });
    var ks = $('knobStepSel');
    if (ks) { ks.value = String(ui.knobStep); ks.addEventListener('change', function () { ui.knobStep = parseInt(ks.value, 10) || 1; saveUiPrefs(); }); }
    Array.prototype.forEach.call(document.querySelectorAll('[data-knob]'), function (b) {
      b.addEventListener('click', function () { knobStep(parseInt(b.dataset.knob, 10), parseInt(b.dataset.dir, 10)); });
    });
    var rst = $('knobSyncReset');
    if (rst) rst.addEventListener('click', knobReset);
  }

  function paintPiano() {
    var st = STATES.get(0x122); if (!st) return;
    PIANO_KEYS.forEach(function (k) {
      var el = pianoKeyEls[String(k.n)]; if (!el) return;
      var sig = getSig(0x122, k.s);
      el.classList.toggle('on', !!(sig && rawNumber(st.bytes, sig) !== 0));
    });
  }

  function updatePianoSide() {
    var st = STATES.get(0x122); if (!st) return;
    var hx = $('pianoHex');
    if (hx) { hx.textContent = ''; hx.appendChild(H('span', { class: 'small muted', text: '0x122: ' })); hx.appendChild(H('b', { text: bytesToHex(st.bytes, st.dlc) })); }
    paintPiano();
    var pressed = [];
    PIANO_KEYS.forEach(function (k) {
      var sig = getSig(0x122, k.s);
      if (sig && rawNumber(st.bytes, sig) !== 0) pressed.push('#' + k.n + (keyLabelOf(k) ? ' (' + keyLabelOf(k) + ')' : ''));
    });
    var pr = $('pianoPressed'); if (pr) pr.textContent = pressed.length ? T('Pressed: {0}', [pressed.join(', ')]) : T('No keys pressed');
    var cb = $('pianoPeriodic'); if (cb && cb.checked !== !!st.enabled) cb.checked = !!st.enabled;
    var sb = $('pianoSlot');
    if (sb) { sb.textContent = slotText(st); sb.className = 'badge ' + (st.slot >= 0 ? 'slot' : (st.enabled ? '' : 'no')); }
    var k1 = $('knob1Val'), k2 = $('knob2Val');
    if (k1) k1.textContent = String(getVal(0x122, 'KNOB_1_STEP_COUNTER'));
    if (k2) k2.textContent = String(getVal(0x122, 'KNOB_2_STEP_COUNTER'));
  }

  function pressKey(k, down) {
    var st = STATES.get(0x122), sig = getSig(0x122, k.s);
    if (!sig) return;
    var cur = rawNumber(st.bytes, sig) !== 0;
    if (down === cur) return;
    writeBits(st.bytes, sig.start, sig.width, down ? 1n : 0n);
    txFrame(st);
    pushFrameLater(st);
    scheduleSave();
    updatePianoSide();
  }

  function knobStep(no, dir) {
    var st = STATES.get(0x122);
    var sig = getSig(0x122, no === 1 ? 'KNOB_1_STEP_COUNTER' : 'KNOB_2_STEP_COUNTER');
    if (!sig) return;
    var cur = rawNumber(st.bytes, sig) & 0xFF;
    var next = (cur + dir * ui.knobStep) & 0xFF;
    writeBits(st.bytes, sig.start, sig.width, BigInt(next));
    txFrame(st); pushFrameLater(st); scheduleSave(); updatePianoSide();
  }

  function knobReset() {
    var st = STATES.get(0x122);
    setRawSilent(0x122, 'KNOB_1_STEP_COUNTER', 0);
    setRawSilent(0x122, 'KNOB_2_STEP_COUNTER', 0);
    setRawSilent(0x122, 'KNOB_1_SYNC_REQUEST', 1);
    setRawSilent(0x122, 'KNOB_2_SYNC_REQUEST', 1);
    txFrame(st); pushFrameLater(st); scheduleSave(); updatePianoSide();
  }

  function selectKeyForLabel(k) {
    ui.selKey = String(k.n);
    var inp = $('keyLabelInput'), forEl = $('pianoLabelFor');
    if (forEl) forEl.textContent = T('key {0} · {1}', [k.n, k.s]);
    if (inp) { inp.value = keyLabelOf(k); inp.focus(); inp.select(); }
  }

  function setKeyLabel(n, label) {
    var k = pianoFindKey(n); if (!k) return;
    label = String(label || '').trim();
    if (label) ui.pianoLabels[String(k.n)] = label; else delete ui.pianoLabels[String(k.n)];
    var el = pianoKeyEls[String(k.n)];
    if (el) { var kl = el.querySelector('.kl'); if (kl) kl.textContent = label; }
    saveLabelsNow();
    updatePianoSide();
  }

  function renderPianoLabels() {
    PIANO_KEYS.forEach(function (k) {
      var el = pianoKeyEls[String(k.n)]; if (!el) return;
      var kl = el.querySelector('.kl'); if (kl) kl.textContent = keyLabelOf(k) || (k.bp ? T('service key') : '');
    });
    if (ui.selKey) { var inp = $('keyLabelInput'); if (inp && document.activeElement !== inp) inp.value = ui.pianoLabels[ui.selKey] || ''; }
  }

  /* ======================================================================
     Wheel & radio remote tab
     ====================================================================== */

  var WHEEL_FLAGS = [
    ['STEERING_WHEEL_VOICE_COMMAND', 'Voice'], ['STEERING_WHEEL_LEFT_PUSH', 'LEFT PUSH'], ['STEERING_WHEEL_MODE_BUTTON', 'MODE'],
    ['STEERING_WHEEL_TELEPHONE_COMMAND', 'Phone'],
    ['STEERING_WHEEL_NAV_MENU_SCROLL_OVERFLOW', 'NAV: overflow +'], ['STEERING_WHEEL_NAV_MENU_SCROLL_UNDERFLOW', 'NAV: overflow -'],
    ['CMB_NAV_MENU_SCROLL_OVERFLOW', 'CMB: overflow +'], ['CMB_NAV_MENU_SCROLL_UNDERFLOW', 'CMB: overflow -'],
    ['CMB_VALIDATION_BUTTON', 'CMB: OK'], ['CMB_ESCAPE_BUTTON', 'CMB: ESCAPE'], ['RECYCL_AIR_ET_VMF', 'Recirculation (AC)'],
    ['VOLUME_KNOB_SCROLL_OVERFLOW', 'Volume: overflow +'], ['VOLUME_KNOB_SCROLL_UNDERFLOW', 'Volume: overflow -']
  ];
  var WHEEL_COUNTERS = [
    ['STEERING_WHEEL_NAV_MENU_SCROLL', 'NAV', 'Navigation joystick (byte 1, sint8)'],
    ['CMB_NAV_MENU_COUNTER', 'CMB', 'CMB counter (byte 4, sint8)'],
    ['STEERING_WHEEL_VOLUME_COUNTER', 'VOL', 'Volume knob (byte 6, sint8)']
  ];
  var RADIO_FLAGS = [
    ['SEEK_UP', 'SEEK +'], ['SEEK_DOWN', 'SEEK -'], ['VOL_UP', 'VOL +'], ['VOL_DOWN', 'VOL -'], ['SRC', 'SRC'], ['LIST', 'LIST'],
    ['SOURCE_BUTTON_PRESS', 'SOURCE'], ['VOICE_RECOGNITION_BUTTON_PRESS', 'Voice'], ['LIST_PLUS_BUTTON_PRESS', 'LIST +'], ['LIST_MINUS_BUTTON_PRESS', 'LIST -'],
    ['RADIO_COMMAND_VALIDATION', 'OK / ENTER'], ['OVERFLOW_SCROLL_UP', 'overflow +'], ['OVERFLOW_SCROLL_DOWN', 'overflow -']
  ];
  var wheelRefs = { counters: {}, hex: null, radioHex: null, radioVal: null, slotA: null, slotR: null, perA: null, perR: null };

  function rbtn(fid, sigName, label, sub) {
    var b = H('button', { class: 'rbtn', type: 'button', title: sigName }, label, H('small', { text: sub || sigName }));
    b.addEventListener('click', function () {
      pulseSignal(fid, sigName);
      b.classList.add('on');
      setTimeout(function () { b.classList.remove('on'); }, ui.pulseMs);
    });
    return b;
  }

  function buildWheel() {
    var root = $('wheelRoot'); if (!root) return;
    root.textContent = '';

    /* ---- 0x0A2 ---- */
    var cardA = H('div', { class: 'card' });
    cardA.appendChild(H('h3', { class: 'card-title' }, T('Steering wheel') + ' · 0x0A2 ', H('span', { class: 'fid', text: 'STEERING_WHEEL_COMMANDS' })));

    function dpadBtn(label, cls, title, fn) {
      var b = H('button', { class: cls, type: 'button', title: title, text: label });
      b.addEventListener('click', fn);
      return b;
    }
    var cell = function (el) { return el; };
    var up = dpadBtn('▲', 'c', 'STEERING_WHEEL_NAV_MENU_SCROLL +1 (Shift = +5)', function (ev) { stepCounter(0x0A2, 'STEERING_WHEEL_NAV_MENU_SCROLL', ev.shiftKey ? 5 : 1); });
    var down = dpadBtn('▼', 'c', 'STEERING_WHEEL_NAV_MENU_SCROLL -1 (Shift = -5)', function (ev) { stepCounter(0x0A2, 'STEERING_WHEEL_NAV_MENU_SCROLL', ev.shiftKey ? -5 : -1); });
    var left = dpadBtn('MENU', 'txt', 'STEERING_WHEEL_MENU_BUTTON', function () { pulseSignal(0x0A2, 'STEERING_WHEEL_MENU_BUTTON'); flashBtn(left); });
    var right = dpadBtn('ESC', 'txt', 'STEERING_WHEEL_ESCAPE_BUTTON', function () { pulseSignal(0x0A2, 'STEERING_WHEEL_ESCAPE_BUTTON'); flashBtn(right); });
    var okB = dpadBtn('OK', 'txt center', 'STEERING_WHEEL_VALIDATION_BUTTON', function () { pulseSignal(0x0A2, 'STEERING_WHEEL_VALIDATION_BUTTON'); flashBtn(okB); });
    function flashBtn(b) { b.classList.add('on'); setTimeout(function () { b.classList.remove('on'); }, ui.pulseMs); }
    var sp = function () { return H('span', { class: 'sp' }); };
    var dpad = H('div', { class: 'dpad' }, sp(), up, sp(), left, okB, right, sp(), down, sp());

    var extra = H('div', { class: 'pad-extra' },
      rbtn(0x0A2, 'STEERING_WHEEL_VOICE_COMMAND', T('Voice'), 'VOICE'),
      rbtn(0x0A2, 'STEERING_WHEEL_LEFT_PUSH', 'LEFT PUSH', 'LEFT_PUSH'),
      rbtn(0x0A2, 'STEERING_WHEEL_MODE_BUTTON', 'MODE', 'MODE'),
      rbtn(0x0A2, 'STEERING_WHEEL_TELEPHONE_COMMAND', T('Phone'), 'TELEPHONE'));
    cardA.appendChild(H('div', { class: 'pad-wrap' }, dpad, extra));

    var counters = H('div', { class: 'scenario-box', style: 'margin-top:14px' });
    WHEEL_COUNTERS.forEach(function (c) {
      var val = H('span', { class: 'mono', style: 'font-size:20px;font-weight:800;color:var(--navy);min-width:52px;text-align:center' });
      var minus = H('button', { class: 'btn btn-sm', type: 'button', text: '-', title: T('step -1 (Shift = -5)') });
      var plus = H('button', { class: 'btn btn-sm', type: 'button', text: '+', title: T('step +1 (Shift = +5)') });
      minus.addEventListener('click', function (ev) { stepCounter(0x0A2, c[0], ev.shiftKey ? -5 : -1); });
      plus.addEventListener('click', function (ev) { stepCounter(0x0A2, c[0], ev.shiftKey ? 5 : 1); });
      wheelRefs.counters[c[0]] = val;
      counters.appendChild(H('div', { class: 'scenario' },
        H('div', {}, H('b', { text: c[1] + ' · ' + c[0] }), H('span', { class: 'info', text: T(c[2]) })),
        H('div', { class: 'row' }, minus, val, plus)));
    });
    cardA.appendChild(counters);

    var flagsBox = H('div', { class: 'rbtn-grid', style: 'margin-top:12px' });
    WHEEL_FLAGS.forEach(function (f) { flagsBox.appendChild(rbtn(0x0A2, f[0], T(f[1]), f[0].replace('STEERING_WHEEL_', '').replace('CMB_', 'CMB_'))); });
    cardA.appendChild(H('div', { class: 'small muted', style: 'margin-top:14px;margin-bottom:6px', text: T('Separate 0x0A2 flags/buttons (pulses):') }));
    cardA.appendChild(flagsBox);

    var hexA = H('div', { class: 'hexbox', style: 'margin-top:12px' });
    wheelRefs.hex = hexA;
    var perA = H('input', { type: 'checkbox' });
    perA.addEventListener('change', function () { setEnabled(STATES.get(0x0A2), perA.checked); });
    wheelRefs.perA = perA;
    var slotA = H('span', { class: 'badge' });
    wheelRefs.slotA = slotA;
    cardA.appendChild(H('div', { class: 'row', style: 'margin-top:10px' },
      H('label', { class: 'inline small' }, perA, ' ' + T('slot {0} ms (repeat while held)', [STATES.get(0x0A2).def.period || 100])), slotA));
    cardA.appendChild(hexA);
    cardA.appendChild(H('div', { class: 'piano-note', text: T('Joystick: ▲/▼ move the STEERING_WHEEL_NAV_MENU_SCROLL counter (±1, Shift ±5), MENU/ESC/OK send pulses of the corresponding buttons. The volume knob and CMB counter work the same way, overflow flags are sent by separate buttons. Byte 3 bit 7 - TELEPHONE, bytes 5-6 - CMB/volume') }));
    root.appendChild(cardA);

    /* ---- 0x21F ---- */
    var cardR = H('div', { class: 'card' });
    cardR.appendChild(H('h3', { class: 'card-title' }, T('Radio remote') + ' · 0x21F ', H('span', { class: 'fid', text: 'RADIO_COMMANDS_2' })));
    cardR.appendChild(H('p', { class: 'small muted', style: 'margin-top:0', text: T('Frame BSI → OVIP (3 bytes), consumed by VUC and converted into radio presses: SEEK/VOL/SRC/LIST (byte 1), SCROLL counter (byte 2, sint8), VALIDATION and buttons (byte 3)') }));
    var rbox = H('div', { class: 'rbtn-grid' });
    RADIO_FLAGS.forEach(function (f) { rbox.appendChild(rbtn(0x21F, f[0], T(f[1]), f[0])); });
    cardR.appendChild(rbox);

    var rval = H('span', { class: 'mono', style: 'font-size:20px;font-weight:800;color:var(--navy);min-width:52px;text-align:center' });
    wheelRefs.radioVal = rval;
    var rminus = H('button', { class: 'btn btn-sm', type: 'button', text: '-', title: T('SCROLL -1 (Shift = -5)') });
    var rplus = H('button', { class: 'btn btn-sm', type: 'button', text: '+', title: T('SCROLL +1 (Shift = +5)') });
    rminus.addEventListener('click', function (ev) { stepCounter(0x21F, 'SCROLL', ev.shiftKey ? -5 : -1); });
    rplus.addEventListener('click', function (ev) { stepCounter(0x21F, 'SCROLL', ev.shiftKey ? 5 : 1); });
    cardR.appendChild(H('div', { class: 'scenario', style: 'margin-top:12px' },
      H('div', {}, H('b', { text: T('SCROLL · scroll counter (byte 2)') }), H('span', { class: 'info', text: T('free-running sint8 value') })),
      H('div', { class: 'row' }, rminus, rval, rplus)));

    var hexR = H('div', { class: 'hexbox', style: 'margin-top:12px' });
    wheelRefs.radioHex = hexR;
    var perR = H('input', { type: 'checkbox' });
    perR.addEventListener('change', function () { setEnabled(STATES.get(0x21F), perR.checked); });
    wheelRefs.perR = perR;
    var slotR = H('span', { class: 'badge' });
    wheelRefs.slotR = slotR;
    cardR.appendChild(H('div', { class: 'row', style: 'margin-top:10px' },
      H('label', { class: 'inline small' }, perR, ' ' + T('slot {0} ms (repeat while held)', [STATES.get(0x21F).def.period || 100])), slotR));
    cardR.appendChild(hexR);
    root.appendChild(cardR);
  }

  function syncWheelUI() {
    if (!wheelRefs.hex) return;
    var stA = STATES.get(0x0A2), stR = STATES.get(0x21F);
    if (stA) {
      wheelRefs.hex.textContent = '0x0A2: ' + bytesToHex(stA.bytes, stA.dlc);
      Object.keys(wheelRefs.counters).forEach(function (name) {
        var el = wheelRefs.counters[name], sig = getSig(0x0A2, name);
        if (el && sig) el.textContent = String(rawNumber(stA.bytes, sig));
      });
      if (wheelRefs.slotA) { wheelRefs.slotA.textContent = slotText(stA); wheelRefs.slotA.className = 'badge ' + (stA.slot >= 0 ? 'slot' : (stA.enabled ? '' : 'no')); }
      if (wheelRefs.perA && wheelRefs.perA.checked !== !!stA.enabled) wheelRefs.perA.checked = !!stA.enabled;
    }
    if (stR) {
      if (wheelRefs.radioHex) wheelRefs.radioHex.textContent = '0x21F: ' + bytesToHex(stR.bytes, stR.dlc);
      if (wheelRefs.radioVal) wheelRefs.radioVal.textContent = String(getVal(0x21F, 'SCROLL'));
      if (wheelRefs.slotR) { wheelRefs.slotR.textContent = slotText(stR); wheelRefs.slotR.className = 'badge ' + (stR.slot >= 0 ? 'slot' : (stR.enabled ? '' : 'no')); }
      if (wheelRefs.perR && wheelRefs.perR.checked !== !!stR.enabled) wheelRefs.perR.checked = !!stR.enabled;
    }
  }

  /* ======================================================================
     Bus monitor tab
     ====================================================================== */

  function buildMonitor() {
    var log = $('monLog');
    if (log) log.addEventListener('scroll', function () { ui.follow = log.scrollTop + log.clientHeight >= log.scrollHeight - 28; });
    var b = $('monClear');
    if (b) b.addEventListener('click', function () { Mon.rows.length = 0; if (log) log.textContent = ''; ui.follow = true; });
    [['monRx', 'monRx'], ['monTx', 'monTx'], ['monSys', 'monSys'], ['monPause', 'monPaused']].forEach(function (p) {
      var cb = $(p[0]);
      if (cb) cb.addEventListener('change', function () {
        ui[p[1]] = cb.checked;
        if (p[1] === 'monPaused' && !cb.checked) Mon.renderAll();
      });
    });
    var bot = $('monBottom');
    if (bot) bot.addEventListener('click', function () { ui.follow = true; if (log) log.scrollTop = log.scrollHeight; });
    var inj = $('injSend'); if (inj) inj.addEventListener('click', injectRaw);
    var dataIn = $('injData'); if (dataIn) dataIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') injectRaw(); });
  }

  function injectRaw() {
    var idStr = ($('injId').value || '').trim().replace(/^0x/i, '');
    var data = ($('injData').value || '').trim().replace(/[\s:]/g, '').toUpperCase();
    var id = parseHexInt(idStr);
    if (isNaN(id) || id < 1 || id > 0x7FF) { toast('ID must be 1-7FF (11 bits, HEX)', 'err'); return; }
    if (!/^[0-9A-F]+$/.test(data) || data.length % 2 !== 0 || data.length > 16) { toast('Data: even number of HEX digits, 1-8 bytes', 'err'); return; }
    if (!Dev.connected) { toast('No link to the board (connect or enable demo mode)', 'err'); return; }
    var bytes = hexToBytes(data);
    writeLine('T:' + idHex(id) + ':' + data);
    Dev.stats.txHost++; Win.tx++;
    Mon.addFrame('tx', id, data, bytes, DB.byId.get(id));
  }

  /* ======================================================================
     Profile & board tab
     ====================================================================== */

  function updateDevInfo() {
    var el = $('devInfo'); if (!el) return;
    var c = countEnabled();
    var lines = [];
    lines.push(T('Link: {0}', [Dev.connected ? (Dev.demo ? T('demo mode (no board)') : T('port open, 115200 8N1')) : T('not connected')]));
    if (Dev.connected && !Dev.demo && Dev.info) {
      var i = Dev.info;
      lines.push(T('Firmware: {0} · CAN: {1} · crystal: {2} MHz · RXF: {3}', [i.v || '?', i.can === '1' ? 'OK' : T('no MCP2515 link'), i.xtal || '?', i.rxf || '?']));
      lines.push(T('Slots: used {0} of {1} · RX: {2} · TX: {3} · TX errors: {4}', [i.used !== undefined ? i.used : '?', i.slots || SLOT_MAX, i.rx !== undefined ? i.rx : '?', i.tx !== undefined ? i.tx : '?', i.err !== undefined ? i.err : '?']));
    }
    lines.push(T('Profile: enabled {0} frames (slots {1}, host timer {2}, event-driven {3}) · ≈{4} frames/s · ≈{5}% bus load at 125 kbit/s', [c.en, c.slot, c.host, c.trig, c.fps.toFixed(0), c.load.toFixed(1)]));
    el.textContent = lines.join('\n');
  }

  function fillProfileText() {
    var ta = $('profText'); if (!ta) return;
    ta.value = JSON.stringify(currentProfile(), null, 1);
  }

  function refreshProfileSummary() {
    var tb = $('profSummary'); if (!tb) return;
    tb.textContent = '';
    var sigs = 0, car = 0, nac = 0, vuc = 0, per = 0, trig = 0;
    DB.frames.forEach(function (f) {
      sigs += f.sigs.length;
      if (isCarFrame(f)) car++;
      if (isNacFrame(f)) nac++;
      if (isVucFrame(f)) vuc++;
      if (f.period > 0) per++; else trig++;
    });
    var c = countEnabled();
    var rows = [
      [T('Frames in DB'), T('{0} (periodic {1}, event-driven {2})', [DB.frames.length, per, trig])],
      [T('Signals in DB'), String(sigs)],
      [T('Directions'), T('car → NAC: {0} · NAC → car: {1} · VUC: {2}', [car, nac, vuc])],
      [T('Enabled'), T('{0} (slots {1}, host timer {2}, event-driven {3})', [c.en, c.slot, c.host, c.trig])],
      [T('Frame rate'), T('{0} frames/s', [c.fps.toFixed(1)])],
      [T('Bus load (estimate)'), T('≈{0}% at 125 kbit/s', [c.load.toFixed(1)])],
      [T('Changed frames in profile'), String(Object.keys(currentProfile().frames).length)]
    ];
    rows.forEach(function (r) { tb.appendChild(H('tr', {}, H('th', { text: r[0] }), H('td', { text: r[1] }))); });
  }

  function afterBulkChange(push) {
    saveLocalNow();
    renderFrameList(true);
    if (ui.tab === 'frames') renderDetail(); else curDetail = null;
    refreshDash();
    renderPianoLabels(); updatePianoSide();
    syncWheelUI();
    updateConnUI();
    if (ui.tab === 'profile') { fillProfileText(); refreshProfileSummary(); }
    if (push) {
      if (Dev.connected) pushAll(true); else scheduleListRefresh();
    }
  }

  function applyProfileObj(p, label) {
    if (!p || typeof p !== 'object' || !p.frames) { toast('This is not a v3 profile: no frames field', 'err'); return false; }
    var n = applyProfile(Array.from(STATES.values()), p);
    if (p.pianoLabels && typeof p.pianoLabels === 'object') { ui.pianoLabels = p.pianoLabels; saveLabelsNow(); }
    if (p.pulseMs >= 30 && p.pulseMs <= 3000) {
      ui.pulseMs = p.pulseMs; saveUiPrefs();
      var sp = $('setPulse'); if (sp) sp.value = String(ui.pulseMs);
    }
    afterBulkChange(true);
    toast(T('{0}: frames affected {1}', [label || T('Profile applied'), n]), 'ok');
    return true;
  }

  async function adoptFromDevice() {
    if (!Dev.connected || Dev.demo) { toast('No link to the board', 'err'); return; }
    try {
      var r = await Dev.cmd('LOAD', 2500);
      if (r.indexOf('OK:LOAD') !== 0) { toast(T('EEPROM is empty or corrupted: {0}', [r]), 'err'); return; }
      slotDump = [];
      r = await Dev.cmd('L', 2500);
      if (r.indexOf('OK:L') !== 0) { toast(T('Slot list not received: {0}', [r]), 'err'); return; }
      var known = [0x0A0, 0x0DB, 0x329].length; /* stubs are in the DB too */
      STATES.forEach(function (st) { st.enabled = false; st.slot = -1; st.hostNext = 0; });
      var n = 0, unknown = 0;
      slotDump.forEach(function (s) {
        var st = STATES.get(s.id);
        if (!st) { unknown++; return; }
        st.enabled = true; st.period = s.period; st.slot = s.idx;
        st.bytes.set(hexToBytes(s.hex, st.dlc));
        n++;
      });
      afterBulkChange(false);
      fillProfileText(); refreshProfileSummary();
      toast(T('Loaded from EEPROM: {0} slot(s){1}', [n, unknown ? ' · ' + T('unknown IDs: {0}', [unknown]) : '']), 'ok');
      logSys('Slots received from board EEPROM: {0}', [n]);
    } catch (e) { toast(T('Loading from EEPROM: {0}', [e.message]), 'err'); }
  }

  function buildProfile() {
    var b;
    b = $('profRefresh'); if (b) b.addEventListener('click', fillProfileText);
    b = $('profApply'); if (b) b.addEventListener('click', function () {
      var p;
      try { p = JSON.parse($('profText').value); } catch (e) { toast(T('JSON parse error: {0}', [e.message]), 'err'); return; }
      applyProfileObj(p, T('Profile from text'));
    });
    b = $('profDownload'); if (b) b.addEventListener('click', function () {
      var blob = new Blob([JSON.stringify(currentProfile(), null, 1)], { type: 'application/json' });
      var a = H('a', { href: URL.createObjectURL(blob), download: 'nac_can_v3_profile.json' });
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    });
    var f = $('profFile'); if (f) f.addEventListener('change', function () {
      var file = f.files && f.files[0]; if (!file) return;
      var rd = new FileReader();
      rd.onload = function () {
        var p;
        try { p = JSON.parse(String(rd.result)); } catch (e) { toast(T('Not a JSON file: {0}', [e.message]), 'err'); return; }
        var ta = $('profText'); if (ta) ta.value = JSON.stringify(p, null, 1);
        applyProfileObj(p, T('Profile from file "{0}"', [file.name]));
      };
      rd.readAsText(file);
      f.value = '';
    });
    b = $('profDisableAll'); if (b) b.addEventListener('click', function () {
      STATES.forEach(function (st) { st.enabled = false; st.slot = -1; st.period = st.def.period || 0; st.bytes = defaultBytes(st.def); });
      afterBulkChange(true);
      toast('All frames disabled', 'ok');
    });
    b = $('profDefault'); if (b) b.addEventListener('click', function () {
      applyDefaultProfile();
      afterBulkChange(true);
      toast('Default profile: all periodic car → NAC frames', 'ok');
    });
    b = $('devPush'); if (b) b.addEventListener('click', async function () {
      if (!Dev.connected) { toast('No link to the board', 'err'); return; }
      await pushAll(true);
      toast(Dev.demo ? 'Demo mode: slots are not assigned' : 'Profile sent to the board', Dev.demo ? '' : 'ok');
    });
    b = $('devSave'); if (b) b.addEventListener('click', async function () {
      if (!Dev.connected || Dev.demo) { toast('No link to the board', 'err'); return; }
      try {
        var r = await Dev.cmd('SAVE', 2500);
        toast(r.indexOf('OK:SAVE') === 0 ? 'Slots saved to EEPROM' : T('EEPROM: {0}', [r]), r.indexOf('OK') === 0 ? 'ok' : 'err');
      } catch (e) { toast(T('SAVE: {0}', [e.message]), 'err'); }
    });
    b = $('devLoad'); if (b) b.addEventListener('click', adoptFromDevice);
    b = $('devClear'); if (b) b.addEventListener('click', async function () {
      if (!Dev.connected) { toast('No link to the board', 'err'); return; }
      if (!Dev.demo) { try { await Dev.cmd('X'); } catch (e) { toast(T('X: {0}', [e.message]), 'err'); return; } }
      STATES.forEach(function (st) { st.slot = -1; st.hostNext = 0; });
      scheduleListRefresh(); updateConnUI(); refreshDetailValues();
      toast('Board slots erased (browser profile unchanged)', 'ok');
    });
    var sp = $('setPulse');
    if (sp) {
      sp.value = String(ui.pulseMs);
      sp.addEventListener('change', function () {
        var v = parseInt(sp.value, 10); if (!isFinite(v)) v = 200;
        v = Math.max(30, Math.min(3000, v)); ui.pulseMs = v; sp.value = String(v);
        saveUiPrefs(); scheduleSave();
      });
    }
    var rxf = $('setRxf');
    if (rxf) rxf.addEventListener('change', async function () {
      var v = parseInt(rxf.value, 10);
      if (!Dev.connected) { toast('No link to the board', 'err'); return; }
      if (Dev.demo) { toast(T('Demo mode: RXF:{0} not sent', [v]), ''); return; }
      try { var r = await Dev.cmd('RXF:' + v, 1500); toast(r.indexOf('OK:RXF') === 0 ? T('RX filter: RXF:{0}', [v]) : T('RXF: {0}', [r]), r.indexOf('OK') === 0 ? 'ok' : 'err'); } catch (e) { toast(T('RXF: {0}', [e.message]), 'err'); }
      refreshInfo();
    });
    var rxlSend = $('setRxlSend');
    if (rxlSend) rxlSend.addEventListener('click', async function () {
      var raw = ($('setRxl').value || '').trim().replace(/0x/gi, '');
      if (!raw) { toast('Enter IDs separated by commas, for example: A2, 122, 21F', 'err'); return; }
      var ids = raw.split(/[\s,;]+/).filter(Boolean).map(function (x) { return x.toUpperCase(); });
      var bad = ids.filter(function (x) { var n = parseHexInt(x); return isNaN(n) || n < 1 || n > 0x7FF; });
      if (bad.length) { toast(T('Invalid IDs: {0}', [bad.join(', ')]), 'err'); return; }
      if (ids.length > 24) { toast('No more than 24 IDs', 'err'); return; }
      if (!Dev.connected) { toast('No link to the board', 'err'); return; }
      if (Dev.demo) { toast('Demo mode: RXL not sent', ''); return; }
      try { var r = await Dev.cmd('RXL:' + ids.join(','), 1500); toast(r.indexOf('OK:RXL') === 0 ? T('RX list accepted: {0} IDs', [ids.length]) : T('RXL: {0}', [r]), r.indexOf('OK') === 0 ? 'ok' : 'err'); } catch (e) { toast(T('RXL: {0}', [e.message]), 'err'); }
      refreshInfo();
    });
    var xtal = $('setXtal');
    if (xtal) xtal.addEventListener('change', async function () {
      var v = parseInt(xtal.value, 10);
      if (!Dev.connected) { toast('No link to the board', 'err'); return; }
      if (Dev.demo) { toast(T('Demo mode: XTAL:{0} not sent', [v]), ''); return; }
      try { var r = await Dev.cmd('XTAL:' + v, 2000); toast(r.indexOf('OK:XTAL') === 0 ? T('MCP2515 crystal: {0} MHz', [v]) : T('XTAL: {0}', [r]), r.indexOf('OK') === 0 ? 'ok' : 'err'); } catch (e) { toast(T('XTAL: {0}', [e.message]), 'err'); }
      refreshInfo();
    });
  }

  function syncBoardSettingsUI() {
    var inf = Dev.info || {};
    var rxf = $('setRxf'), xtal = $('setXtal');
    if (rxf && inf.rxf !== undefined && document.activeElement !== rxf) rxf.value = String(inf.rxf);
    if (xtal && inf.xtal !== undefined && document.activeElement !== xtal) xtal.value = String(inf.xtal);
  }

  /* ======================================================================
     Header, tabs, initialization
     ====================================================================== */

  function buildHeader() {
    Array.prototype.forEach.call(document.querySelectorAll('#tabs button'), function (b) {
      b.addEventListener('click', function () { switchTab(b.dataset.tab); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('#langSwitch button'), function (b) {
      b.addEventListener('click', function () { I18N.setLang(b.getAttribute('data-lang')); });
    });
    var bC = $('btnConnect'); if (bC) bC.addEventListener('click', function () { Dev.connect(); });
    var bD = $('btnDemo'); if (bD) bD.addEventListener('click', function () { Dev.connectDemo(); });
    var bX = $('btnDisconnect'); if (bX) bX.addEventListener('click', function () { Dev.disconnect(); });
    var dp = $('dashPush'); if (dp) dp.addEventListener('click', async function () {
      if (!Dev.connected) { toast('No link to the board', 'err'); return; }
      await pushAll(true);
      toast(Dev.demo ? 'Demo mode: slots are not assigned' : 'Profile sent to the board', Dev.demo ? '' : 'ok');
    });
    var ec = $('dashEnableCar'); if (ec) ec.addEventListener('click', function () {
      STATES.forEach(function (st) { st.enabled = isCarFrame(st.def) && (st.def.period || 0) > 0; st.period = st.def.period || 0; });
      afterBulkChange(true);
      toast('All periodic car → NAC frames enabled', 'ok');
    });
    var da = $('dashDisableAll'); if (da) da.addEventListener('click', function () {
      STATES.forEach(function (st) { st.enabled = false; st.slot = -1; });
      afterBulkChange(true);
      toast('All frames disabled', 'ok');
    });
  }

  function buildFramesView() {
    var s = $('frameSearch');
    if (s) s.addEventListener('input', function () { ui.search = s.value; renderFrameList(); });
    Array.prototype.forEach.call(document.querySelectorAll('#chips .chip'), function (c) {
      c.addEventListener('click', function () {
        ui.filter = c.dataset.f;
        Array.prototype.forEach.call(document.querySelectorAll('#chips .chip'), function (x) { x.classList.toggle('active', x === c); });
        renderFrameList();
      });
    });
  }

  /* Re-render dynamic views after a language switch */
  function relocalize() {
    setCoreLang(I18N.current());
    ui.dashControls = [];
    buildDashboard();
    renderPianoLabels();
    updatePianoSide();
    buildWheel();
    syncWheelUI();
    renderFrameList(true);
    if (ui.tab === 'car') refreshDash();
    else if (ui.tab === 'frames') renderDetail();
    else if (ui.tab === 'monitor') { Mon.renderAll(); updateMonitorStats(); refreshRxSummary(); }
    refreshProfileSummary();
    Scenarios.syncUI();
    updateConnUI();
  }

  function init() {
    I18N.init({ onChange: relocalize });
    setCoreLang(I18N.current());
    restoreLocal();
    buildHeader();
    buildDashboard();
    buildFramesView();
    buildPiano();
    renderPianoLabels();
    buildWheel();
    buildMonitor();
    buildProfile();
    $('setPulse').value = String(ui.pulseMs);
    switchTab('car');
    renderFrameList();
    updatePianoSide();
    syncWheelUI();
    updateConnUI();
    setInterval(rateTick, 1000);
    setInterval(function () { if (Dev.connected && !Dev.demo) refreshInfo(); }, 2500);
    setInterval(hostTick, 40);
    setInterval(scenarioTick, 100);
    if (navigator.serial && navigator.serial.addEventListener) {
      try {
        navigator.serial.addEventListener('disconnect', function (e) {
          if (Dev.port && e.target === Dev.port) Dev.disconnect();
        });
      } catch (e) {}
    }
    saveLocalNow();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

})();
