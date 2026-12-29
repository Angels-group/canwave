# CANWAVE

**PSA AEE2010 car emulator for the NAC Wave 2 / Wave 4 bench**

CANWAVE makes a PSA NAC Wave 2 / Wave 4 head unit believe it is connected to a real
car on the AEE2010 LS.INFO-DIV CAN bus (125 kbit/s). It is a pair of tools: a
self-contained browser configurator and a small Arduino + MCP2515 firmware that
puts the signals on the physical bus

![CANWAVE - Car tab](screens/car.png)

There are no hard-coded frame layouts. The built-in database contains all frames and
signals of the LS.INFO-DIV bus from the open PSA-RE project (378 frames, 2911 signals:
bits, scales, enums, English and Russian comments) and marks which frames are known to
the NAC firmware tables (`g_CanFrameInfo_Table`, Wave 2 and Wave 4). Any frame and any
signal can be edited. Everything the bus can send to or receive from the head unit is
supported, including the FMUX "piano" (0x122) and the steering wheel / radio remote
channels (0x0A2, 0x21F)

The interface is bilingual: English (default) and Russian, with an EN/RU switch in the
header. The choice is stored in `localStorage`

## Contents

- [Screenshots](#screenshots)
- [Hardware](#hardware)
- [Repository layout](#repository-layout)
- [Quick start](#quick-start)
- [How it works](#how-it-works)
- [Serial protocol](#serial-protocol)
- [Database](#database)
- [UI tabs](#ui-tabs)
- [Profiles and persistence](#profiles-and-persistence)
- [Notes on VUC and the piano](#notes-on-vuc-and-the-piano)
- [Building from source](#building-from-source)
- [Verification](#verification)
- [Limitations](#limitations)
- [Credits](#credits)

## Screenshots

**Car** - curated controls bound to real signals: ignition and power presets, engine and
gauges, lights, climate, parking, driving modes and test scenarios

![Car tab](screens/car.png)

**Frames and signals** - all 378 frames with filters and the full frame editor: bitfields,
enums, scales, HEX editor, live RX values and one-shot send

![Frames and signals tab](screens/frames-and-signals.png)

**Profile and board** - JSON profile editing, board settings, EEPROM controls and summary

![Profile and board tab](screens/profile-and-board.png)

## Hardware

CANWAVE runs on an Arduino UNO or Nano (ATmega328P) with an MCP2515 CAN controller over
SPI. The library is `autowp/arduino-mcp2515`

| Signal | Arduino pin |
|---|---|
| CS | D10 |
| SCK | D13 |
| MISO | D12 |
| MOSI | D11 |

A dedicated carrier board is provided in `pcb/`. It uses the Arduino UNO R3 outline
(68.58 x 53.34 mm) and the same four M3 mounting holes simply because UNO enclosures are
cheap, widely available and already designed for this footprint. There is no need to
invent a custom case. An Arduino Nano V3 and an MCP2515 module sit on the board, and the
CAN lines plus ground are brought to an edge connector in the UNO USB-B cutout

![CANWAVE UNO R3 board, revision v2](screens/board.png)

Revision v2 has three contacts on the edge connector: CAN-H, CAN-L and GND. A common
ground with the head unit is required. The TJA1050 transceiver has a limited common-mode
range (-2 V to +7 V), so without a shared GND the potentials of the 12 V radio supply and
the PC USB port can drift and cause bus errors or transceiver damage

Wiring to the NAC Quadlock connector:

| Board | Quadlock pin |
|---|---|
| CAN-H | 10 (section A, CAN Info-Div High) |
| CAN-L | 13 (section A, CAN Info-Div Low) |
| GND | 12 (head unit ground, minus of the 12 V supply) |

The board page `pcb/PSA_CAN2010_UNO_PCB_v2.html` (English / Russian) contains the full
bill of materials, assembly notes and fabrication parameters. Ready-to-order files:

| File | Purpose |
|---|---|
| `pcb/PSA_CAN2010_UNO_PCB_v2.html` | Board description, BOM, ordering parameters and download buttons |
| `pcb/PSA_CAN2010_UNO_PCB_v2_Gerber/` | Gerber files (7 files) for JLCPCB / PCBWay |
| `pcb/PSA_CAN2010_UNO_PCB_v2_Gerber.zip` | The same Gerber files in one archive |
| `pcb/PSA_CAN2010_UNO_PCB_v2_1to1.svg` | 1:1 scale drawing for toner transfer or photoresist |

## Repository layout

| Path | Purpose |
|---|---|
| `PSA_CAN2010_Autonomous_Emu_v3.ino` | Arduino firmware (UNO / Nano, ATmega328P, MCP2515, CS = D10) |
| `PSA_CAN2010_Configurator_v3.html` | Self-contained UI, open in Chrome or Edge |
| `db/aee2010_LS_INFO-DIV.json` | Frame and signal database (378 frames, 2911 signals) |
| `tools/web_v3/` | UI sources: `index.html`, `style.css`, `i18n.js`, `core.js`, `app.js` |
| `tools/build_html.py` | Builds the single-file HTML and validates curated signal names |
| `tools/build_db.py` | Builds the database from research sources |
| `pcb/` | Board description, Gerber files and 1:1 SVG, revision v2 |
| `screens/` | Screenshots used in this README |

## Quick start

**Demo mode, no hardware.** Open `PSA_CAN2010_Configurator_v3.html` in Chrome or Edge and
press **Demo mode**. The interface works, commands go to the TX monitor and nothing is
sent anywhere. In demo mode periodic frames are not generated and RX is not faked

**With the board.**

1. Install the `mcp2515` library by autowp in the Arduino IDE and flash
   `PSA_CAN2010_Autonomous_Emu_v3.ino` to the Arduino UNO or Nano
2. Open `PSA_CAN2010_Configurator_v3.html` in Chrome or Edge (Web Serial needs a Chromium
   browser)
3. Press **Connect Arduino** and pick the serial port. The page performs the handshake
   (`PING` then `INFO`) and uploads the enabled frames into the board slots: `X`, then `S:`
   sorted by period. The 56 most frequent frames go to the board, the remaining periodic
   frames are sent by the host with `T:`
4. The default profile enables all 83 periodic car → NAC frames plus a live car state:
   ignition on, engine running, 850 rpm, 20 °C outside, odometer 123456.7 km, 0x122 sync = 1

Serial settings: 115200 8N1. Nothing to install on the board side beyond the library

## How it works

CANWAVE is split into two parts with a clear boundary:

- **Firmware** is a small real-time engine. It keeps up to 56 periodic slots (period 1 to
  30000 ms, phase, DLC, 8 data bytes, flags), sends one-shot frames (`T:`), receives frames
  through a filter (`RXF` 0/1/2/3 or a custom list of up to 24 IDs) and updates the 0x0E6
  rolling counter and checksum on the fly. Settings and slots are stored in EEPROM with a
  CRC. It contains no signal logic at all
- **The HTML page** is the smart host. It encodes and decodes signals from the database,
  assigns slots, advances counters and pulses, draws the controls, the piano, the remotes,
  the bus monitor and the profiles

Firmware footprint on ATmega328P: 11990 bytes flash (36.6 %), 1397 bytes RAM (68.2 %)

## Serial protocol

ASCII lines, `\n` terminated, 115200 8N1. Commands are sent strictly one at a time
(stop-and-wait): the AVR receive buffer is 64 bytes, so a burst of `S:` commands cannot be
sent back to back

| Command | Response | Purpose |
|---|---|---|
| `PING` | `OK:PONG:3.0` | link check |
| `INFO` | `OK:INFO:v=3.0;slots=56;used=..;xtal=8;rxf=2;can=1;rx=..;tx=..;err=..` | board state |
| `T:<idHex>:<hex>` (alias `RAW:`) | `OK:T` / `ERR:T:*` | send a frame once |
| `S:<idHex>:<per>:<phase>:<dlc>:<hex>[:<flags>]` | `OK:S:<idx>:<id>` / `ERR:S:*` | add or update a slot, flags = 1 enables the 0x0E6 auto checksum |
| `D:<idHex>` | `OK:D:<id>` / `ERR:D:NF` | delete a slot |
| `X` | `OK:X` | erase all slots |
| `L` | `S:<idx>:<id>:<per>:<dlc>:<hex>:<flags>` lines then `OK:L:<n>` | list slots |
| `RXF:<0\|1\|2\|3>` | `OK:RXF:<n>` | receive filter: 0 none, 1 only NAC frames (42 IDs), 2 all, 3 custom list |
| `RXL:<id>,<id>,...` | `OK:RXL:<n>` | custom ID list for `RXF:3` (up to 24) |
| `XTAL:<8\|16>` | `OK:XTAL:<n>` | MCP2515 crystal, MHz (reinitializes CAN) |
| `SAVE` / `LOAD` / `RESET` | `OK:SAVE` / `OK:LOAD` / `OK:RESET` or `ERR:LOAD` | EEPROM / RAM |
| incoming frame | `R:<idHex>:<hex>` | board → host |
| board boot | `OK:BOOT:3.0:CAN\|NOCAN` | after reset |

Errors: `ERR:T:ARGS|ID|HEX|TX`, `ERR:S:ARGS|RANGE|HEX|FULL`, `ERR:D:ID|NF`, `ERR:RXF`,
`ERR:XTAL`, `ERR:LINE`, `ERR:CMD:<...>`

Board settings in the UI (Profile & board → Settings):

- Button pulse duration 30 to 3000 ms, default 200 ms
- Receive filter `RXF` and custom list `RXL`, for example `A2, 122, 21F, F6`
- MCP2515 crystal `XTAL` 8 or 16 MHz
- Buttons: Send profile to board, Save to EEPROM, Load from EEPROM, Erase slots

## Database

`db/aee2010_LS_INFO-DIV.json` has the shape `{meta, frames[]}`. A frame is
`{id,n,l,p,pr,tx,rx,w2,w4,en,ru,obs,s}`: ID, name, length, period in ms (0 = event-driven),
periodicity strings, senders and receivers, bit masks for the NAC Wave2/Wave4 tables
(bit0 = sent by NAC, bit1 = received by NAC, bit2 = USDT multiframe), EN/RU descriptions,
observations and signals. A signal is
`[name,bits,start,width,type,factor,offset,min,max,units,invalid,default,en,ru,values,mux]`,
where `start` is the absolute MSB-first bit number (bit 7 of byte 0 = 0), `type` is one of
`b|u|s|e|x`, and `values` is `[[raw,en,ru],...]` for enums

Bus statistics:

- Car → NAC (`OVIP` in rx, not in tx): 100 frames, 83 periodic, 266 frames/s
- NAC → car (`OVIP` in tx): 42 frames, 20 periodic
- VUC frames: 3 (`0x0A2`, `0x122`, `0x21F`)
- Periodic 153, event-driven 225, no overlap between directions

Database notes:

- `0x350` is named `CSS_SUSPENSION_STATUS` in the YAML but carries climate signals (zone
  temperatures, modes, fan speeds and so on). It is kept as is and labeled as climate in
  the UI
- The extended ID frame `0x10000000` (`ARTIV_AND_HYBRID_STATUS_2`) is rejected by the
  firmware (IDs above 0x7FF) and extended frames are skipped on receive. Do not enable it
- `0x122`: `KNOB_1/2_SYNC_REQUEST` has default 0 in the database (it is a sync request), so
  the default profile sets the sync bits to 1
- Three stub frames (`0x0A0`, `0x0DB`, `0x329`) exist in the firmware tables but are not
  described in PSA-RE. They are stored as `UNKNOWN_*` without signals

## UI tabs

- **Car** - curated controls grouped by topic: ignition and power (presets Off / ACC /
  Ignition / Engine running), scenarios (Engine warm-up, City drive, Reverse and parking
  sensors), engine and gauges, lights and turn signals, climate, parking and camera,
  driving modes (including massage), language and units. Every change goes to the board
  immediately as a slot or a `T:` frame, and the dashboard updates live while a scenario is
  running
- **Frames & signals** - search by ID (HEX), name, description and signal names, filters
  all / car → NAC / NAC → car / enabled / W2 / W4 / event-driven / no signals. The editor
  shows the selected frame: transmit flag, period and slot, HEX editor, live RX values
  ("Received from bus") and every signal with its editor (checkbox, enum, number with
  range, read-only bitfields)
- **Piano · FMUX 0x122** - 45 keys, BP, 2 knobs and sync. A key press sets a bit in frame
  0x122, sends `T:` immediately and repeats in a 200 ms slot while the key is held. The
  knobs are free-running 8-bit `KNOB_1/2_STEP_COUNTER` counters (step 1/5/10) with a reset
  button for counters and sync. A double click on a key edits its label (stored in
  `localStorage`). The mapping of key numbers to the `INFO_FMUX_*` menu entries in the
  firmware is not established, so the names `INFO_FMUX_*` and `INFO_HDC_*` are offered as
  suggestions
- **Wheel & radio remote** - 0x0A2: D-pad (up/down change the `STEERING_WHEEL_NAV_MENU_SCROLL`
  counter by ±1, Shift by ±5, MENU/OK/ESC are button pulses), VOICE, LEFT PUSH, MODE, PHONE,
  three counters (NAV, CMB, VOL) and separate overflow flags, CMB buttons and recirculation.
  0x21F: SEEK ±, VOL ±, SRC, LIST, VOICE, LIST ±, OK, overflow flags and the SCROLL counter
- **Bus monitor** - RX from the board, TX (one-shot `T:`, buttons, host timer), system
  messages, pause, clear, autoscroll, counters and bus load estimate, raw inject
  `T:<id>:<hex>`, and a summary of the latest RX per ID
- **Profile & board** - JSON profile (refresh, apply from text, download, load file),
  default profile, Disable all, board settings, EEPROM controls and summary
- **Help** - short notes on the architecture, protocol, VUC and triggers

## Profiles and persistence

A profile is JSON:
`{app:'nac-can-emu-v3', version:3, savedAt, frames:{ID:{e:0|1, p:period, d:'HEX'}}, pianoLabels, pulseMs}`

Only frames that differ from the database are stored (enabled flag, period or bytes).
Autosave keys in `localStorage`:

| Key | Content |
|---|---|
| `nac_can_v3_state` | current profile |
| `nac_can_v3_piano` | piano key labels |
| `nac_can_v3_ui` | UI settings |
| `nac_can_v3_lang` | interface language |

## Notes on VUC and the piano

- Frames `0x0A2`, `0x122` and `0x21F` are consumed by the VUC microcontroller (OVIP) and
  converted into `vuc_key`. They are absent from `g_CanFrameInfo_Table` (Wave 2 and Wave 4).
  `0x21F` does not reach the Linux part of the NAC over CAN (`vuc_can`)
- `0x0E6` (`BRAKE_UNIT_STATUS`): in a slot with flags = 1 the firmware inserts the counter
  (high nibble of byte 7) and the checksum (low nibble) by itself
- Steering wheel and radio remote button pulses do not generate overflow flags
  automatically. Overflow is sent with separate buttons, and the counters are free-running
  values

## Building from source

The prebuilt `PSA_CAN2010_Configurator_v3.html` and `db/aee2010_LS_INFO-DIV.json` are
already in the repository. To rebuild them:

```sh
# rebuild the HTML bundle (inlines CSS, i18n, core, app and the database, validates signal names)
python3 tools/build_html.py

# rebuild the database from research sources (requires pyyaml)
python3 tools/build_db.py
```

`build_db.py` reads PSA-RE YAML files and the Wave 2 / Wave 4 frame tables from a research
directory. It looks for `research/` next to the repository root and for
`../can_emulator/research`, and the path can be overridden with the `CANWAVE_RESEARCH`
environment variable. The research directory is not part of this repository. It contains
the `prototux/PSA-RE` files for `AEE2010.full/LS.INFO-DIV`, the `g_CanFrameInfo_Table`
dumps from Wave 2 and Wave 4 `libCanPlugIn.so`, and notes from
`morcibacsi/PSAVanCanBridge`

Firmware build: Arduino IDE or avr-gcc with the `autowp/arduino-mcp2515` library, target
Arduino UNO / Nano (ATmega328P)

## Verification

- AVR build with avr-gcc 7.3.0: 11990 bytes flash (36.6 %), 1397 bytes RAM (68.2 %)
- `node --check` on `tools/web_v3/{i18n,core,app}.js` and a Node unit run of `core.js`
  against the real database: bit maps for 0x122 / 0x0A2 / 0x21F, `S:` and `T:` commands,
  `L:` and `INFO` parsing, enums, scales, profile roundtrip, `describeFrame` for all 378
  frames and utilities for all 2911 signals
- Interactive run in headless Chrome over CDP (36 checks): page loads with no JS errors,
  English by default, EN/RU switch redraws every tab, language survives reload, demo mode,
  dashboard, JSON profile, piano and labels, 0x0A2 and 0x21F remotes, monitor and raw
  inject, frame search and editor, City drive scenario, profile apply, localStorage
- PCB page in headless Chrome, both languages: no JS errors, SVG renders, Gerber ZIP, SVG
  and CSV downloads work

## Limitations

- The firmware has been compiled but not yet tested on real hardware. On first connection
  check `INFO` (`can=1`, crystal) and switch `XTAL` between 8 and 16 MHz if needed
- In demo mode periodic frames are not sent by the host timer, only one-shot sends are
  logged to the monitor
- The board holds up to 56 slots. The remaining periodic frames (usually 500 to 1000 ms)
  are sent by the browser timer with a 40 ms tick, so timing depends on browser load and
  the USB port
- The mapping of 0x122 key numbers to NAC menu entries (`INFO_FMUX_*`) is not established.
  Key labels are assigned manually and stored in `localStorage`

## Credits

- [prototux/PSA-RE](https://github.com/prototux/PSA-RE) - AEE2010 LS.INFO-DIV frame and
  signal descriptions
- [morcibacsi/PSAVanCanBridge](https://github.com/morcibacsi/PSAVanCanBridge) - CAN bridge
  between vehicle and NAC, VUC and checksum references
- [autowp/arduino-mcp2515](https://github.com/autowp/arduino-mcp2515) - MCP2515 Arduino
  library
