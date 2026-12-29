#!/usr/bin/env python3
"""Build the compact AEE2010 LS.INFO-DIV frame database for the CAN emulator (v3).

Sources (research directory, see CANWAVE_RESEARCH):
  psare/buses/AEE2010.full/LS.INFO-DIV/*.yml   - prototux/PSA-RE database (bits, scales, enums, comments)
  wave2_table.json / wave4_table.json          - g_CanFrameInfo_Table from libCanPlugIn.so (Wave 2 / Wave 4)
                                                  (group 0 = sent by NAC, group 1 = received by NAC, groups 2/3 = USDT)

Output: db/aee2010_LS_INFO-DIV.json

Run: python3 tools/build_db.py (requires pyyaml)
"""
import glob
import json
import os
import re
import sys

import yaml

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def find_research():
    """Research directory: research/ next to the repo root or ../can_emulator/research. Override with CANWAVE_RESEARCH."""
    env = os.environ.get('CANWAVE_RESEARCH')
    if env and os.path.isdir(env):
        return env
    for cand in (os.path.join(ROOT, 'research'),
                 os.path.join(ROOT, '..', 'can_emulator', 'research')):
        if os.path.isdir(cand):
            return os.path.abspath(cand)
    return os.path.join(ROOT, 'research')


RES = find_research()
SRC = os.path.join(RES, 'psare', 'buses', 'AEE2010.full', 'LS.INFO-DIV')
OUT = os.path.join(ROOT, 'db', 'aee2010_LS_INFO-DIV.json')

BITS_RE = re.compile(r'^\s*([1-9][0-9]*)\.([0-7])(?:\s*-\s*(?:([1-9][0-9]*)\.([0-7])|(n)))?\s*$')


def bit_index(byte, bit):
    return (byte - 1) * 8 + (7 - bit)


def parse_bits(text):
    """(start, width, to_end) in transmission order; start is the absolute bit index (0 = MSB of byte 1)."""
    m = BITS_RE.match(str(text))
    if not m:
        return None
    start = bit_index(int(m.group(1)), int(m.group(2)))
    if m.group(5):
        return start, None, True
    if m.group(3):
        end = bit_index(int(m.group(3)), int(m.group(4)))
    else:
        end = start
    if end < start:
        raise ValueError('end before start: %r' % text)
    return start, end - start + 1, False


STD_PERIODS = {10, 20, 25, 40, 50, 80, 100, 125, 200, 250, 500, 1000, 2000, 5000, 10000, 20000, 60000}


def parse_period(pr, alternatives=None):
    """Nominal period in ms from periodicity (0 = event-driven / trigger).

    PSA-RE sometimes concatenates nominal and spread: '1000960ms' = 1000±960,
    '5020ms' = 50±20, '50040ms' = 500±40. Such frames usually have a note in
    alternatives: 'Also observed with a period of NNNms' - take NNN from there."""
    for p in pr or []:
        m = re.match(r'^(\d+)ms$', str(p))
        if not m:
            continue
        v = int(m.group(1))
        if v in STD_PERIODS:
            return v
        # note in alternatives
        for a in alternatives or []:
            note = ml(a.get('note'), 'en')
            mm = re.search(r'period of (\d+)\s*ms', note)
            if mm:
                return int(mm.group(1))
        # heuristic: strip the spread (nominal 1000/500/200/100/50/80)
        s = m.group(1)
        for pref in ('1000', '500', '200', '100', '80', '50'):
            if s.startswith(pref) and len(s) > len(pref):
                return int(pref)
        return v
    return 0


def clean(s):
    if not isinstance(s, str):
        return ''
    # unified text style: ASCII hyphen only, no long dashes
    s = s.replace('\u2014', '-').replace('\u2013', '-').replace('\u2212', '-')
    return re.sub(r'\s+', ' ', s).strip()


def ml(d, key='en'):
    if isinstance(d, dict):
        return clean(d.get(key, ''))
    return clean(d) if isinstance(d, str) else ''


def raw_int(v):
    if isinstance(v, bool):
        return int(v)
    if isinstance(v, int):
        return v
    if isinstance(v, str):
        try:
            return int(v, 0)
        except ValueError:
            return 0
    return 0


def load_table(name):
    data = json.load(open(os.path.join(RES, name)))
    out = {}
    for grp, ids in data.items():
        g = int(grp)
        for i in ids:
            if i in (0, 0xFFFF):
                continue
            e = out.setdefault(int(i), {'tx': False, 'rx': False, 'mf': False})
            if g == 0:
                e['tx'] = True
            elif g == 1:
                e['rx'] = True
            else:
                e['rx'] = True
                e['mf'] = True
    return out


def main():
    w2 = load_table('wave2_table.json')
    w4 = load_table('wave4_table.json')

    files = sorted(glob.glob(os.path.join(SRC, '*.yml')))
    frames = []
    seen_ids = {}
    errors = []
    for path in files:
        d = yaml.safe_load(open(path))
        fid = int(d['id'])
        stem = os.path.splitext(os.path.basename(path))[0]
        if fid in seen_ids:
            # duplicate IDs are diagnostic only (0x641/0x741): keep the one with more signals
            old = seen_ids[fid]
            if len(d.get('signals') or {}) <= len(old.get('signals') or {}):
                continue
            frames.remove(next(f for f in frames if f['id'] == fid))
        seen_ids[fid] = d

        length = d.get('length')
        if length is None:
            length = 8
        length = int(length)
        per = parse_period(d.get('periodicity'), d.get('alternatives'))
        pr = [str(x) for x in (d.get('periodicity') or [])]

        t2 = w2.get(fid, {})
        t4 = w4.get(fid, {})

        sigs = []
        for name, sv in (d.get('signals') or {}).items():
            if not isinstance(sv, dict):
                continue
            if sv.get('unused'):
                continue
            try:
                pb = parse_bits(sv.get('bits'))
            except ValueError as ex:
                errors.append((hex(fid), name, str(ex)))
                continue
            if pb is None:
                errors.append((hex(fid), name, 'bad bits %r' % sv.get('bits')))
                continue
            start, width, to_end = pb
            if to_end:
                width = max(length * 8 - start, 1)
            if start + width > length * 8:
                errors.append((hex(fid), name, 'outside payload: %s (len %d)' % (sv.get('bits'), length)))
                start, width = start, max(length * 8 - start, 0)
                if width <= 0:
                    continue
            typ = sv.get('type')
            values = sv.get('values') or {}
            if typ == 'bool':
                t = 'b'
            elif typ == 'uint':
                t = 'u'
            elif typ == 'sint':
                t = 's'
            elif typ == 'enum' or (typ is None and values):
                t = 'e'
            else:
                t = 'x'
            factor = sv.get('factor')
            offset = sv.get('offset')
            vals = None
            if values:
                vals = []
                for k, v in values.items():
                    rv = raw_int(k)
                    if isinstance(v, dict) and v.get('unused'):
                        continue
                    vals.append([rv, ml(v, 'en'), ml(v, 'ru')])
                vals.sort(key=lambda x: x[0])
                if not vals:
                    vals = None
            if t == 'b' and not vals:
                vals = [[0, 'Command not activated', 'Команда не активирована'],
                        [1, 'Command activated', 'Команда активирована']]
            # compact signal record (positions are fixed, see README)
            sigs.append([
                name,                      # 0 name
                str(sv.get('bits')),       # 1 original PSA-RE bits string
                start,                     # 2 absolute start (0 = MSB of byte 1)
                width,                     # 3 width in bits
                t,                         # 4 type: b/u/s/e/x
                factor if factor is not None else 1,   # 5 factor
                offset if offset is not None else 0,   # 6 offset
                sv.get('min'),             # 7 min (physical)
                sv.get('max'),             # 8 max (physical)
                sv.get('units'),           # 9 units
                sv.get('invalid'),         # 10 invalid (raw)
                raw_int(sv['default']) if 'default' in sv else None,  # 11 default (raw)
                ml(sv.get('comment'), 'en'),  # 12 comment EN
                ml(sv.get('comment'), 'ru'),  # 13 comment RU
                vals,                      # 14 enum values: [[raw, en, ru], ...]
                sv.get('mux') if sv.get('mux') is not None else None,  # 15 mux index (info)
            ])

        def bits(t):
            if not t:
                return 0
            return (1 if t.get('tx') else 0) | (2 if t.get('rx') else 0) | (4 if t.get('mf') else 0)

        frames.append({
            'id': fid,
            'n': d.get('name') or ('UNKNOWN_%03X' % fid),
            'l': length,
            'p': per,
            'pr': pr,
            'tx': d.get('senders') or [],
            'rx': d.get('receivers') or [],
            'w2': bits(t2),
            'w4': bits(t4),
            'en': ml(d.get('comment'), 'en'),
            'ru': ml(d.get('comment'), 'ru'),
            'obs': ml(d.get('observations'), 'en'),
            's': sigs,
        })

    # frames known to the NAC firmware but missing from PSA-RE (0x0A0, 0x0DB, 0x329)
    have = {f['id'] for f in frames}
    for fid in sorted(set(w2) | set(w4)):
        if fid in have:
            continue
        t2 = w2.get(fid, {})
        t4 = w4.get(fid, {})
        frames.append({
            'id': fid, 'n': 'UNKNOWN_%03X' % fid, 'l': 8, 'p': 0, 'pr': ['trigger'], 'tx': [], 'rx': [],
            'w2': bits(t2), 'w4': bits(t4),
            'en': 'Frame present in g_CanFrameInfo_Table of libCanPlugIn.so but not described in PSA-RE.',
            'ru': 'Кадр есть в таблице g_CanFrameInfo_Table (libCanPlugIn.so), но не описан в PSA-RE.',
            'obs': '', 's': [],
        })

    frames.sort(key=lambda f: f['id'])
    db = {
        'meta': {
            'source': 'prototux/PSA-RE buses/AEE2010.full/LS.INFO-DIV + g_CanFrameInfo_Table wave2/wave4',
            'frames': len(frames),
            'signals': sum(len(f['s']) for f in frames),
        },
        'frames': frames,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as fh:
        json.dump(db, fh, ensure_ascii=False, separators=(',', ':'))

    # stats
    nbytes = os.path.getsize(OUT)
    print('frames=%d signals=%d size=%.1f KB errors=%d' % (len(frames), db['meta']['signals'], nbytes / 1024.0, len(errors)))
    for e in errors[:40]:
        print('  ERR', e)
    # NAC frame summary
    w2set = {f['id'] for f in frames if f['w2'] & 3}
    w4set = {f['id'] for f in frames if f['w4'] & 3}
    union = w2set | w4set
    print('wave2 ids=%d wave4 ids=%d union=%d' % (len(w2set), len(w4set), len(union)))
    diffs = [f for f in frames if (f['w2'] & 3) != (f['w4'] & 3)]
    print('differ wave2/wave4:', len(diffs))
    missing = [f for f in frames if not f['s'] and (f['w2'] | f['w4'])]
    print('frames without signals in union:', [(hex(f['id']), f['n']) for f in missing])
    print('periods sample:', [(hex(f['id']), f['pr'], f['p']) for f in frames if f['p'] and len(f['pr'][0]) > 5][:8])
    return 0


if __name__ == '__main__':
    sys.exit(main())
