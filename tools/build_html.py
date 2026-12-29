#!/usr/bin/env python3
"""Build PSA_CAN2010_Configurator_v3.html.

Takes the template tools/web_v3/index.html and inlines style.css, i18n.js,
core.js, app.js and db/aee2010_LS_INFO-DIV.json into a single self-contained
HTML file. Also checks that every signal name referenced by the curated lists
(dashboard, piano, steering remotes, scenarios) exists in the database.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / 'tools' / 'web_v3'
DB_PATH = ROOT / 'db' / 'aee2010_LS_INFO-DIV.json'
OUT = ROOT / 'PSA_CAN2010_Configurator_v3.html'


def read(p):
    return p.read_text(encoding='utf-8')


def escape_json_in_script(text):
    # inside <script> the sequence "</" closes the tag -> escape the slash
    return text.replace('</', '<\\/')


def check_signals(db, app_js, core_js):
    by_id = {f['id']: f for f in db['frames']}
    names = {fid: {s[0] for s in f['s']} for fid, f in by_id.items()}
    missing = []

    # 1) dashboard string items like '0F6:MAIN_STATUS'
    for m in re.finditer(r"'([0-9A-F]{3}):([A-Z0-9_]+)'", app_js + core_js):
        fid = int(m.group(1), 16)
        sig = m.group(2)
        if fid not in by_id:
            missing.append((m.group(1), sig, 'frame not found'))
        elif sig not in names[fid]:
            missing.append((m.group(1), sig, 'signal not found'))

    # 2) direct calls like foo(0x0F6, 'SIGNAL')
    call_re = re.compile(r"(?:setRawSilent|setVal|setPhys|getVal|stepCounter|pulseSignal)\(0x([0-9A-Fa-f]+), '([A-Z0-9_]+)'")
    for m in call_re.finditer(app_js):
        fid = int(m.group(1), 16)
        sig = m.group(2)
        if fid not in by_id:
            missing.append(('0x%X' % fid, sig, 'frame not found'))
        elif sig not in names[fid]:
            missing.append((('0x%X' % fid), sig, 'signal not found'))

    # 3) [fid, 'SIGNAL'] lists in WHEEL_FLAGS/RADIO_FLAGS/WHEEL_COUNTERS/RADIO_FLAGS
    for m in re.finditer(r"rbtn\(0x([0-9A-Fa-f]+), '([A-Z0-9_]+)'", app_js):
        fid = int(m.group(1), 16)
        sig = m.group(2)
        if sig not in names.get(fid, set()):
            missing.append(('0x%X' % fid, sig, 'signal not found (rbtn)'))
    return missing


def main():
    index = read(WEB / 'index.html')
    css = read(WEB / 'style.css')
    i18n = read(WEB / 'i18n.js')
    core = read(WEB / 'core.js')
    app = read(WEB / 'app.js')
    db_text = read(DB_PATH).strip()
    db = json.loads(db_text)

    for name, js in (('i18n.js', i18n), ('core.js', core), ('app.js', app)):
        if '</script' in js.lower():
            print('ERROR: %s contains </script' % name)
            return 1

    missing = check_signals(db, app, core)
    if missing:
        print('ERROR: curated lists reference signals missing from the database:')
        for fid, sig, why in missing:
            print('  %s:%s - %s' % (fid, sig, why))
        return 1

    out = index
    out = out.replace('/*__CSS__*/', css)
    out = out.replace('/*__DB__*/', escape_json_in_script(db_text))
    out = out.replace('/*__I18N__*/', i18n)
    out = out.replace('/*__CORE__*/', core)
    out = out.replace('/*__APP__*/', app)

    for ph in ('/*__CSS__*/', '/*__DB__*/', '/*__I18N__*/', '/*__CORE__*/', '/*__APP__*/'):
        if ph in out:
            print('ERROR: placeholder not replaced', ph)
            return 1

    OUT.write_text(out, encoding='utf-8')
    print('Done: %s' % OUT)
    print('  frames: %d, signals: %d' % (len(db['frames']), sum(len(f['s']) for f in db['frames'])))
    print('  size: %.1f KB (css %.1f, i18n %.1f, core %.1f, app %.1f, db %.1f)' % (
        len(out.encode('utf-8')) / 1024, len(css) / 1024, len(i18n) / 1024, len(core) / 1024, len(app) / 1024, len(db_text) / 1024))
    print('  curated-list signal check: OK')
    return 0


if __name__ == '__main__':
    sys.exit(main())
