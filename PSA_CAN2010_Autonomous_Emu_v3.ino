/*
 * CANWAVE - PSA AEE2010 car emulator firmware v3
 * ============================================================================
 * Bench emulator for NAC Wave 2 / Wave 4 on the AEE2010 LS.INFO-DIV CAN bus
 * (125 kbit/s, MCP2515). Arduino UNO/Nano (ATmega328P), MCP2515 over SPI
 * (CS = D10, SCK = D13, MISO = D12, MOSI = D11), autowp/arduino-mcp2515.
 *
 * The firmware is a bridge between USB-UART and the CAN bus. The frame and
 * signal database (378 frames, ~2900 signals) lives in
 * PSA_CAN2010_Configurator_v3.html; the host builds the frame bytes and sends
 * them here. Features:
 *
 *   - periodic slots (up to MAX_SLOTS frames) with exact period by millis();
 *     slots are stored in EEPROM for standalone operation after power-up;
 *   - one-shot transmission of any frame (T:);
 *   - reception of all or selected frames, printed to Serial (R:<id>:<hex>);
 *   - auto counter and checksum for frame 0x0E6 (slot flag SLOT_FLAG_AUTO_0E6);
 *   - RX filter: none / only frames sent by NAC / all / custom list.
 *
 * Protocol (ASCII lines, \n terminated, 115200 8N1):
 *
 *   PING                                  -> OK:PONG:3.0
 *   INFO                                  -> OK:INFO:v=3.0;slots=56;used=..;xtal=..;rxf=..;can=..;rx=..;tx=..;err=..
 *   T:<idHex>:<dataHex>                   -> one-shot send (alias: RAW:<idHex>:<dataHex>)
 *   S:<idHex>:<periodMs>:<phaseMs>:<dlc>:<dataHex>[:<flags>]
 *                                         -> add/update slot; period 1..30000 ms
 *   D:<idHex>                             -> delete slot
 *   X                                     -> clear all slots
 *   L                                     -> slot list: S:<idx>:<id>:<per>:<dlc>:<hex>:<flags> ... OK:L:<n>
 *   RXF:<0|1|2|3>                         -> RX filter: 0=none, 1=only NAC-sent, 2=all, 3=custom list
 *   RXL:<id>,<id>,...                     -> custom ID list for RXF:3 (up to MAX_RX_FILTER)
 *   XTAL:<8|16>                           -> MCP2515 crystal (MHz), reinit
 *   SAVE                                  -> save settings and slots to EEPROM
 *   LOAD                                  -> load from EEPROM
 *   RESET                                 -> reset settings and slots in RAM
 *
 * Incoming frames: R:<idHex>:<dataHex> (ID and bytes in uppercase HEX, no 0x).
 */

#include <SPI.h>
#include <EEPROM.h>
#include <mcp2515.h>

#define FW_VERSION "3.0"
#define CS_PIN 10

#define MAX_SLOTS      56     // periodic slots (16 bytes each = 896 bytes SRAM)
#define MAX_RX_FILTER  24     // custom ID list for RXF:3
#define CMD_MAX        96     // max command line length
#define CFG_MAGIC      0x4133 // 'A3'
#define CFG_VERSION    3

/* Slot flags */
#define SLOT_FLAG_AUTO_0E6 0x01 // update the 0x0E6 counter and checksum every period

/* RX filter modes */
#define RXF_NONE 0
#define RXF_NAC  1
#define RXF_ALL  2
#define RXF_LIST 3

/* ------------------------------------------------------------------------- */
/*  Structures                                                               */
/* ------------------------------------------------------------------------- */

struct __attribute__((packed)) Slot {
  uint16_t id;      // 11-bit CAN ID; 0x7FF = slot is free
  uint16_t period;  // period, ms
  uint16_t next;    // next send time, low 16 bits of millis()
  uint8_t  dlc;     // data length 0..8
  uint8_t  flags;   // SLOT_FLAG_*
  uint8_t  data[8]; // frame bytes
}; // 16 bytes

#define SLOT_FREE_ID 0x7FF

struct __attribute__((packed)) Settings {
  uint16_t magic;
  uint8_t  version;
  uint8_t  xtal;                 // 8 or 16 (MHz)
  uint8_t  rxf;                  // RXF_*
  uint8_t  rxlCount;             // number of IDs in the custom list
  uint16_t rxl[MAX_RX_FILTER];   // custom ID list
  uint8_t  crc;                  // XOR of all Settings bytes (excluding crc) and all slots bytes
};

/* ------------------------------------------------------------------------- */
/*  Globals                                                                  */
/* ------------------------------------------------------------------------- */

MCP2515 mcp2515(CS_PIN);

Settings cfg;
Slot slots[MAX_SLOTS];

bool canOk = false;
uint16_t lastInitTry = 0;

char cmdbuf[CMD_MAX + 1];
uint8_t cmdlen = 0;
bool cmdOverflow = false;

/* Counter (0..15) for the 0x0E6 checksum */
uint8_t brakeCounter = 0;

/* Diagnostics */
uint32_t statRx = 0;
uint32_t statTx = 0;
uint32_t statErr = 0;

/*
 * Frames sent by the NAC head unit itself: union of g_CanFrameInfo_Table
 * (group 0) from Wave 2 and Wave 4 firmware. Used by the RXF:1 filter to
 * print only head unit frames to Serial. Stored in PROGMEM, no SRAM used.
 */
const uint16_t NAC_TX_IDS[] PROGMEM = {
  0x01C, 0x069, 0x0DB, 0x129, 0x131, 0x15B, 0x165, 0x169,
  0x19B, 0x1A5, 0x1A9, 0x1DB, 0x1E5, 0x1E9, 0x21B, 0x224,
  0x25B, 0x264, 0x29B, 0x2DB, 0x2E9, 0x329, 0x35A, 0x364,
  0x385, 0x39B, 0x3A1, 0x3A4
};
const uint8_t NAC_TX_IDS_COUNT = sizeof(NAC_TX_IDS) / sizeof(NAC_TX_IDS[0]);

/* ------------------------------------------------------------------------- */
/*  Utilities                                                                */
/* ------------------------------------------------------------------------- */

static const char HEX_DIGITS[] = "0123456789ABCDEF";

static void printHex2(uint8_t v) {
  Serial.write(HEX_DIGITS[v >> 4]);
  Serial.write(HEX_DIGITS[v & 0x0F]);
}

static void printHexId(uint16_t id) {
  if (id > 0xFF) {
    Serial.write(HEX_DIGITS[(id >> 8) & 0x0F]);
  }
  if (id > 0xF) {
    Serial.write(HEX_DIGITS[(id >> 4) & 0x0F]);
  }
  Serial.write(HEX_DIGITS[id & 0x0F]);
}

static int8_t hexVal(char c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  return -1;
}

/* Parse a HEX string without prefix; returns byte count (0..maxLen) or -1 on error */
static int8_t parseHexBytes(const char* s, uint8_t* out, uint8_t maxLen) {
  uint8_t n = 0;
  while (*s) {
    int8_t hi = hexVal(s[0]);
    if (hi < 0) return -1;
    int8_t lo = hexVal(s[1]);
    if (lo < 0) return -1;
    if (n >= maxLen) return -1;
    out[n++] = (uint8_t)((hi << 4) | lo);
    s += 2;
  }
  return (int8_t)n;
}

static bool isSpace(char c) { return c == ' ' || c == '\t' || c == '\r'; }

static char* skipSpaces(char* s) {
  while (*s && isSpace(*s)) s++;
  return s;
}

static void trimEnd(char* s) {
  size_t n = strlen(s);
  while (n > 0 && isSpace(s[n - 1])) s[--n] = '\0';
}

/* Parse a HEX number (optional 0x prefix) for IDs */
static bool parseHexId(const char* s, uint16_t* out) {
  if (!*s) return false;
  uint32_t v = 0;
  if (s[0] == '0' && (s[1] == 'x' || s[1] == 'X')) s += 2;
  if (!*s) return false;
  while (*s) {
    int8_t h = hexVal(*s++);
    if (h < 0) return false;
    v = (v << 4) | (uint32_t)h;
    if (v > 0x7FF) return false;
  }
  *out = (uint16_t)v;
  return true;
}

static bool parseDec(const char* s, uint32_t* out) {
  if (!*s) return false;
  uint32_t v = 0;
  while (*s) {
    if (*s < '0' || *s > '9') return false;
    v = v * 10 + (uint32_t)(*s - '0');
    if (v > 1000000UL) return false;
    s++;
  }
  *out = v;
  return true;
}

/* ------------------------------------------------------------------------- */
/*  MCP2515                                                                   */
/* ------------------------------------------------------------------------- */

static bool initCan() {
  CAN_CLOCK ck = (cfg.xtal == 16) ? MCP_16MHZ : MCP_8MHZ;
  mcp2515.reset();
  if (mcp2515.setBitrate(CAN_125KBPS, ck) != MCP2515::ERROR_OK) return false;
  if (mcp2515.setNormalMode() != MCP2515::ERROR_OK) return false;
  return true;
}

static bool sendCan(uint16_t id, uint8_t dlc, const uint8_t* data) {
  if (!canOk) return false;
  if (dlc > 8) dlc = 8;
  struct can_frame frame;
  frame.can_id = id & 0x7FF;
  frame.can_dlc = dlc;
  memset(frame.data, 0, 8);
  for (uint8_t i = 0; i < dlc; i++) frame.data[i] = data[i];
  if (mcp2515.sendMessage(&frame) != MCP2515::ERROR_OK) {
    statErr++;
    return false;
  }
  statTx++;
  return true;
}

/* ------------------------------------------------------------------------- */
/*  0x0E6 BRAKE_UNIT_STATUS: counter (high nibble of byte 8) and checksum     */
/*  (low nibble of byte 8). Byte 8 = counter << 4 | ((0x7FFC - sum) & 0x0F),  */
/*  where sum = counter + nibbles of bytes 1..7.                              */
/* ------------------------------------------------------------------------- */

static uint8_t chk0E6(const uint8_t* buf, uint8_t counter) {
  uint8_t sum = counter;
  for (uint8_t i = 0; i < 7; i++) {
    sum += buf[i] >> 4;
    sum += buf[i] & 0x0F;
  }
  return (uint8_t)((counter << 4) | ((0x7FFC - sum) & 0x0F));
}

static void fix0E6(uint8_t* data) {
  brakeCounter = (brakeCounter < 0x0F) ? (brakeCounter + 1) : 0;
  data[7] = chk0E6(data, brakeCounter);
}

/* ------------------------------------------------------------------------- */
/*  Slots                                                                    */
/* ------------------------------------------------------------------------- */

static void clearSlots() {
  for (uint8_t i = 0; i < MAX_SLOTS; i++) {
    slots[i].id = SLOT_FREE_ID;
    slots[i].period = 0;
    slots[i].next = 0;
    slots[i].dlc = 0;
    slots[i].flags = 0;
    memset(slots[i].data, 0, 8);
  }
}

static uint8_t countUsedSlots() {
  uint8_t n = 0;
  for (uint8_t i = 0; i < MAX_SLOTS; i++) {
    if (slots[i].period > 0 && slots[i].id != SLOT_FREE_ID) n++;
  }
  return n;
}

static int8_t findSlot(uint16_t id) {
  for (uint8_t i = 0; i < MAX_SLOTS; i++) {
    if (slots[i].period > 0 && slots[i].id == id) return (int8_t)i;
  }
  return -1;
}

static int8_t findFreeSlot() {
  for (uint8_t i = 0; i < MAX_SLOTS; i++) {
    if (slots[i].period == 0 || slots[i].id == SLOT_FREE_ID) return (int8_t)i;
  }
  return -1;
}

/* ------------------------------------------------------------------------- */
/*  EEPROM                                                                    */
/* ------------------------------------------------------------------------- */

static uint8_t calcCrc() {
  uint8_t crc = 0;
  const uint8_t* p = (const uint8_t*)&cfg;
  for (size_t i = 0; i < sizeof(Settings) - 1; i++) crc ^= p[i];
  const uint8_t* s = (const uint8_t*)slots;
  for (size_t i = 0; i < sizeof(slots); i++) crc ^= s[i];
  return crc;
}

static void defaultSettings() {
  memset(&cfg, 0, sizeof(cfg));
  cfg.magic = CFG_MAGIC;
  cfg.version = CFG_VERSION;
  cfg.xtal = 8;
  cfg.rxf = RXF_ALL;
  cfg.rxlCount = 0;
  clearSlots();
}

static void saveEeprom() {
  cfg.magic = CFG_MAGIC;
  cfg.version = CFG_VERSION;
  cfg.crc = calcCrc();
  EEPROM.put(0, cfg);
  EEPROM.put(sizeof(Settings), slots);
}

static bool loadEeprom() {
  Settings tmpCfg;
  Slot tmpSlots[MAX_SLOTS];
  EEPROM.get(0, tmpCfg);
  if (tmpCfg.magic != CFG_MAGIC || tmpCfg.version != CFG_VERSION) return false;
  if (tmpCfg.xtal != 8 && tmpCfg.xtal != 16) return false;
  if (tmpCfg.rxf > RXF_LIST) return false;
  if (tmpCfg.rxlCount > MAX_RX_FILTER) return false;
  EEPROM.get(sizeof(Settings), tmpSlots);
  /* verify CRC */
  uint8_t crc = 0;
  const uint8_t* p = (const uint8_t*)&tmpCfg;
  for (size_t i = 0; i < sizeof(Settings) - 1; i++) crc ^= p[i];
  const uint8_t* s = (const uint8_t*)tmpSlots;
  for (size_t i = 0; i < sizeof(tmpSlots); i++) crc ^= s[i];
  if (crc != tmpCfg.crc) return false;
  memcpy(&cfg, &tmpCfg, sizeof(cfg));
  memcpy(slots, tmpSlots, sizeof(slots));
  /* restore schedule */
  uint16_t now = (uint16_t)millis();
  for (uint8_t i = 0; i < MAX_SLOTS; i++) {
    if (slots[i].period == 0 || slots[i].id > 0x7FF || slots[i].dlc > 8) {
      slots[i].period = 0;
      slots[i].id = SLOT_FREE_ID;
      continue;
    }
    /* spread phases so frames are not sent in a burst */
    slots[i].next = (uint16_t)(now + (uint16_t)((uint32_t)i * 2 % slots[i].period));
  }
  return true;
}

/* ------------------------------------------------------------------------- */
/*  RX filter                                                                */
/* ------------------------------------------------------------------------- */

static bool rxAccept(uint16_t id) {
  switch (cfg.rxf) {
    case RXF_NONE:
      return false;
    case RXF_ALL:
      return true;
    case RXF_NAC: {
      for (uint8_t i = 0; i < NAC_TX_IDS_COUNT; i++) {
        if ((uint16_t)pgm_read_word(&NAC_TX_IDS[i]) == id) return true;
      }
      return false;
    }
    case RXF_LIST: {
      uint8_t n = cfg.rxlCount;
      if (n > MAX_RX_FILTER) n = MAX_RX_FILTER;
      for (uint8_t i = 0; i < n; i++) {
        if (cfg.rxl[i] == id) return true;
      }
      return false;
    }
    default:
      return false;
  }
}

/* ------------------------------------------------------------------------- */
/*  Output                                                                   */
/* ------------------------------------------------------------------------- */

static void printInfo() {
  Serial.print(F("OK:INFO:v="));
  Serial.print(F(FW_VERSION));
  Serial.print(F(";slots="));
  Serial.print(MAX_SLOTS);
  Serial.print(F(";used="));
  Serial.print(countUsedSlots());
  Serial.print(F(";xtal="));
  Serial.print(cfg.xtal);
  Serial.print(F(";rxf="));
  Serial.print(cfg.rxf);
  Serial.print(F(";can="));
  Serial.print(canOk ? 1 : 0);
  Serial.print(F(";rx="));
  Serial.print(statRx);
  Serial.print(F(";tx="));
  Serial.print(statTx);
  Serial.print(F(";err="));
  Serial.println(statErr);
}

static void printSlotLine(uint8_t idx) {
  Serial.write('S');
  Serial.write(':');
  Serial.print(idx);
  Serial.write(':');
  printHexId(slots[idx].id);
  Serial.write(':');
  Serial.print(slots[idx].period);
  Serial.write(':');
  Serial.print(slots[idx].dlc);
  Serial.write(':');
  for (uint8_t i = 0; i < slots[idx].dlc; i++) printHex2(slots[idx].data[i]);
  Serial.write(':');
  Serial.print(slots[idx].flags);
  Serial.write('\n');
}

/* ------------------------------------------------------------------------- */
/*  Commands                                                                 */
/* ------------------------------------------------------------------------- */

static void handleT(const char* args, bool quiet) {
  const char* c = strchr(args, ':');
  if (!c) { if (!quiet) Serial.println(F("ERR:T:ARGS")); return; }
  uint16_t id;
  char idbuf[8];
  size_t n = (size_t)(c - args);
  if (n == 0 || n >= sizeof(idbuf)) { if (!quiet) Serial.println(F("ERR:T:ARGS")); return; }
  memcpy(idbuf, args, n);
  idbuf[n] = '\0';
  if (!parseHexId(idbuf, &id)) { if (!quiet) Serial.println(F("ERR:T:ID")); return; }
  const char* hex = c + 1;
  uint8_t data[8];
  memset(data, 0, 8);
  int8_t dlc = parseHexBytes(hex, data, 8);
  if (dlc < 0) { if (!quiet) Serial.println(F("ERR:T:HEX")); return; }
  if (!sendCan(id, (uint8_t)dlc, data)) {
    if (!quiet) Serial.println(F("ERR:T:TX"));
  }
}

static void handleS(char* args) {
  /* S:<id>:<period>:<phase>:<dlc>:<hex>[:<flags>] */
  char* save = NULL;
  char* tok[8];
  uint8_t nt = 0;
  char* t = strtok_r(args, ":", &save);
  while (t && nt < 8) {
    tok[nt++] = t;
    t = strtok_r(NULL, ":", &save);
  }
  if (nt < 5) { Serial.println(F("ERR:S:ARGS")); return; }
  uint16_t id;
  uint32_t period, phase, dlc, flags = 0;
  if (!parseHexId(tok[0], &id) || !parseDec(tok[1], &period) || !parseDec(tok[2], &phase) ||
      !parseDec(tok[3], &dlc)) {
    Serial.println(F("ERR:S:ARGS"));
    return;
  }
  if (nt >= 6) {
    if (!parseDec(tok[5], &flags)) { Serial.println(F("ERR:S:ARGS")); return; }
  }
  if (period < 1 || period > 30000 || dlc > 8) { Serial.println(F("ERR:S:RANGE")); return; }
  uint8_t data[8];
  memset(data, 0, 8);
  int8_t n = parseHexBytes(tok[4], data, 8);
  if (n < 0 || (uint8_t)n != (uint8_t)dlc) { Serial.println(F("ERR:S:HEX")); return; }

  int8_t idx = findSlot(id);
  bool fresh = (idx < 0);
  if (fresh) {
    idx = findFreeSlot();
    if (idx < 0) { Serial.println(F("ERR:S:FULL")); return; }
  }
  Slot* s = &slots[(uint8_t)idx];
  uint16_t now = (uint16_t)millis();
  bool samePeriod = (!fresh && s->period == (uint16_t)period);
  s->id = id;
  s->period = (uint16_t)period;
  s->dlc = (uint8_t)dlc;
  s->flags = (uint8_t)flags;
  memcpy(s->data, data, 8);
  if (fresh) {
    s->next = (uint16_t)(now + (uint16_t)phase);
  } else if (!samePeriod) {
    s->next = (uint16_t)(now + (uint16_t)phase);
  }
  Serial.print(F("OK:S:"));
  Serial.print((uint8_t)idx);
  Serial.print(':');
  printHexId(id);
  Serial.println();
}

static void handleD(const char* args) {
  uint16_t id;
  if (!parseHexId(args, &id)) { Serial.println(F("ERR:D:ID")); return; }
  int8_t idx = findSlot(id);
  if (idx < 0) { Serial.println(F("ERR:D:NF")); return; }
  slots[(uint8_t)idx].id = SLOT_FREE_ID;
  slots[(uint8_t)idx].period = 0;
  slots[(uint8_t)idx].next = 0;
  Serial.print(F("OK:D:"));
  printHexId(id);
  Serial.println();
}

static void handleL() {
  uint8_t n = 0;
  for (uint8_t i = 0; i < MAX_SLOTS; i++) {
    if (slots[i].period > 0 && slots[i].id != SLOT_FREE_ID) {
      printSlotLine(i);
      n++;
    }
  }
  Serial.print(F("OK:L:"));
  Serial.println(n);
}

static void handleRXL(char* args) {
  uint8_t n = 0;
  char* save = NULL;
  char* t = strtok_r(args, ",", &save);
  uint16_t tmp[MAX_RX_FILTER];
  while (t && n < MAX_RX_FILTER) {
    uint16_t id;
    if (parseHexId(t, &id)) tmp[n++] = id;
    t = strtok_r(NULL, ",", &save);
  }
  for (uint8_t i = 0; i < n; i++) cfg.rxl[i] = tmp[i];
  cfg.rxlCount = n;
  Serial.print(F("OK:RXL:"));
  Serial.println(n);
}

static void handleLine(char* line) {
  trimEnd(line);
  char* s = skipSpaces(line);
  if (!*s) return;

  if (strcmp(s, "PING") == 0) {
    Serial.print(F("OK:PONG:"));
    Serial.println(F(FW_VERSION));
    return;
  }
  if (strcmp(s, "INFO") == 0) {
    printInfo();
    return;
  }
  if (strcmp(s, "L") == 0 || strcmp(s, "LIST") == 0) {
    handleL();
    return;
  }
  if (strcmp(s, "X") == 0) {
    clearSlots();
    Serial.println(F("OK:X"));
    return;
  }
  if (strcmp(s, "SAVE") == 0) {
    saveEeprom();
    Serial.println(F("OK:SAVE"));
    return;
  }
  if (strcmp(s, "LOAD") == 0) {
    if (loadEeprom()) Serial.println(F("OK:LOAD"));
    else Serial.println(F("ERR:LOAD"));
    return;
  }
  if (strcmp(s, "RESET") == 0) {
    defaultSettings();
    Serial.println(F("OK:RESET"));
    return;
  }
  if (strncmp(s, "T:", 2) == 0) {
    handleT(s + 2, false);
    return;
  }
  if (strncmp(s, "RAW:", 4) == 0) {
    handleT(s + 4, true);
    return;
  }
  if (strncmp(s, "S:", 2) == 0) {
    handleS(s + 2);
    return;
  }
  if (strncmp(s, "D:", 2) == 0) {
    handleD(s + 2);
    return;
  }
  if (strncmp(s, "RXF:", 4) == 0) {
    uint32_t v;
    if (parseDec(s + 4, &v) && v <= RXF_LIST) {
      cfg.rxf = (uint8_t)v;
      Serial.print(F("OK:RXF:"));
      Serial.println(cfg.rxf);
    } else {
      Serial.println(F("ERR:RXF"));
    }
    return;
  }
  if (strncmp(s, "RXL:", 4) == 0) {
    handleRXL(s + 4);
    return;
  }
  if (strncmp(s, "XTAL:", 5) == 0) {
    uint32_t v;
    if (parseDec(s + 5, &v) && (v == 8 || v == 16)) {
      cfg.xtal = (uint8_t)v;
      canOk = initCan();
      Serial.print(F("OK:XTAL:"));
      Serial.println(cfg.xtal);
    } else {
      Serial.println(F("ERR:XTAL"));
    }
    return;
  }
  Serial.print(F("ERR:CMD:"));
  Serial.println(s);
}

/* ------------------------------------------------------------------------- */
/*  Main loop                                                                */
/* ------------------------------------------------------------------------- */

static void pollSerial() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\r') continue;
    if (c == '\n') {
      cmdbuf[cmdlen] = '\0';
      if (cmdOverflow) {
        Serial.println(F("ERR:LINE"));
      } else if (cmdlen > 0) {
        handleLine(cmdbuf);
      }
      cmdlen = 0;
      cmdOverflow = false;
      continue;
    }
    if (cmdlen < CMD_MAX) {
      cmdbuf[cmdlen++] = c;
    } else {
      cmdOverflow = true;
    }
  }
}

static void pollCanRx() {
  if (!canOk) return;
  struct can_frame frame;
  /* Drain all pending frames (RXB0 and RXB1) */
  for (uint8_t guard = 0; guard < 8; guard++) {
    if (mcp2515.readMessage(&frame) != MCP2515::ERROR_OK) break;
    if (frame.can_id & 0x80000000UL) continue; /* extended frame - skip */
    uint16_t id = (uint16_t)(frame.can_id & 0x7FF);
    statRx++;
    if (!rxAccept(id)) continue;
    uint8_t dlc = frame.can_dlc;
    if (dlc > 8) dlc = 8;
    Serial.write('R');
    Serial.write(':');
    printHexId(id);
    Serial.write(':');
    for (uint8_t i = 0; i < dlc; i++) printHex2(frame.data[i]);
    Serial.write('\n');
  }
}

static void pollSlots() {
  if (!canOk) return;
  uint16_t now = (uint16_t)millis();
  for (uint8_t i = 0; i < MAX_SLOTS; i++) {
    Slot* s = &slots[i];
    if (s->period == 0 || s->id == SLOT_FREE_ID) continue;
    if ((int16_t)(now - s->next) < 0) continue; /* not due yet */
    uint8_t d[8];
    memcpy(d, s->data, 8);
    if (s->flags & SLOT_FLAG_AUTO_0E6) fix0E6(d);
    if (sendCan(s->id, s->dlc, d)) {
      s->next = (uint16_t)(now + s->period);
    } else {
      /* MCP2515 TX buffers busy - retry later */
      s->next = (uint16_t)(now + 2);
    }
  }
}

void setup() {
  Serial.begin(115200);
  cmdlen = 0;
  cmdOverflow = false;

  if (!loadEeprom()) {
    defaultSettings();
  }
  canOk = initCan();
  lastInitTry = (uint16_t)millis();

  Serial.print(F("OK:BOOT:"));
  Serial.print(F(FW_VERSION));
  Serial.print(F(":"));
  Serial.println(canOk ? F("CAN") : F("NOCAN"));
}

void loop() {
  pollSerial();
  pollSlots();
  pollCanRx();

  if (!canOk) {
    uint16_t now = (uint16_t)millis();
    if ((uint16_t)(now - lastInitTry) >= 2000) {
      lastInitTry = now;
      canOk = initCan();
    }
  }
}
