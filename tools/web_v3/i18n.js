'use strict';
/* ==========================================================================
   CANWAVE i18n
   English is the source language of the UI. The dictionaries below map
   English source strings to Russian. Language default: English (en).
   ========================================================================== */

var I18N_RU = {
  /* --- title / static page --- */
  "CANWAVE - AEE2010 car emulator for NAC Wave 2 / Wave 4": "CANWAVE - эмулятор автомобиля AEE2010 для NAC Wave 2 / Wave 4",
  "· AEE2010 EMULATOR": "· ЭМУЛЯТОР AEE2010",
  "PSA AEE2010 · LS.INFO-DIV · 125 kbit/s · MCP2515: full PSA-RE frame and signal database, FMUX piano, steering wheel remotes, bus monitor": "PSA AEE2010 · LS.INFO-DIV · 125 кбит/с · MCP2515: полная база кадров и сигналов PSA-RE, пианино FMUX, пульты руля, монитор шины",
  "Connect Arduino": "Подключить Arduino",
  "Car": "Автомобиль",
  "Frames & signals": "Кадры и сигналы",
  "Piano · FMUX 0x122": "Пианино · FMUX 0x122",
  "Wheel & radio remote": "Руль и радиоруль",
  "Bus monitor": "Монитор шины",
  "Profile & board": "Профиль и плата",
  "Help": "Справка",
  "Send profile to board": "Передать профиль на плату",
  "Enable all periodic car → NAC frames": "Включить все периодические кадры авто → NAC",
  "Disable all": "Выключить всё",
  "The same actions are available on the Profile & board tab": "Эти же действия есть на вкладке «Профиль и плата»",
  "Search: 0F6, COOLANT, climate, 122...": "Поиск: 0F6, COOLANT, климат, 122…",
  "All": "Все",
  "car → NAC": "авто → NAC",
  "NAC → car": "NAC → авто",
  "enabled": "включены",
  "no signals": "без сигналов",
  "Keys 1-45": "Клавиши 1-45",
  "0x122 · bytes 1…6": "0x122 · байты 1…6",
  "Frame 0x122": "Кадр 0x122",
  "slot 200 ms (repeat while held)": "слот 200 мс (повтор при удержании)",
  "Key label:": "Подпись клавиши:",
  "double-click a key...": "двойной клик по клавише…",
  "Reset": "Сброс",
  "Send 0x122 now": "Отправить 0x122 сейчас",
  "Knobs and BP": "Ручки и BP",
  "Knob 1 · byte 7": "Ручка 1 · байт 7",
  "Knob 2 · byte 8": "Ручка 2 · байт 8",
  "knob step": "шаг ручки",
  "Reset counters and sync": "Сбросить счётчики и синхронизацию",
  "Clear": "Очистить",
  "Reception (RX)": "Приём (RX)",
  "Transmission (TX)": "Передача (TX)",
  "System": "Система",
  "Pause": "Пауза",
  "▼ Bottom": "▼ Вниз",
  "Manual inject": "Ручной инжект",
  "data (hex)": "данные (hex)",
  "Send T:": "Отправить T:",
  "- sent to the bus once, without the signal database": "- уходит в шину один раз, без базы сигналов",
  "Received from NAC / car - latest values": "Принято от NAC / автомобиля - последние значения",
  "Profile JSON": "Профиль JSON",
  "Refresh from state": "Обновить из состояния",
  "Apply from text": "Применить из текста",
  "Download .json": "Скачать .json",
  "Load file...": "Загрузить файл…",
  "Default profile (car → NAC)": "Профиль по умолчанию (авто → NAC)",
  "Board and EEPROM": "Плата и EEPROM",
  "Save to EEPROM": "Сохранить в EEPROM",
  "Load from EEPROM": "Загрузить из EEPROM",
  "Erase slots": "Стереть слоты",
  "Settings": "Настройки",
  "Button pulse duration": "Длительность импульса кнопок",
  "piano, wheel, radio remote": "пианино, руль, радиоруль",
  "ms": "мс",
  "Frame receive filter": "Фильтр приёма кадров",
  "RXF: what the board prints as R:ID:hex": "RXF: что плата печатает как R:ID:hex",
  "0 - receive nothing": "0 - ничего не принимать",
  "1 - NAC frames only (42 IDs)": "1 - только кадры NAC (42 ID)",
  "2 - everything (default)": "2 - всё (по умолчанию)",
  "3 - custom ID list": "3 - свой список ID",
  "Custom ID list for filter 3": "Свой список ID для фильтра 3",
  "up to 24 IDs separated by commas, HEX": "до 24 ID через запятую, HEX",
  "Send RXL": "Отправить RXL",
  "MCP2515 crystal": "Кварц MCP2515",
  "XTAL: 8 or 16 MHz (reinitializes CAN)": "XTAL: 8 или 16 МГц (переинициализация CAN)",
  "8 MHz": "8 МГц",
  "16 MHz": "16 МГц",
  "Summary": "Сводка",
  "ID (hex)": "ID (hex)",
  "SCROLL -1 (Shift = -5)": "SCROLL -1 (Shift = -5)",
  "SCROLL +1 (Shift = +5)": "SCROLL +1 (Shift = +5)",
  "RXF: {0}": "RXF: {0}",
  "RXL: {0}": "RXL: {0}",
  "XTAL: {0}": "XTAL: {0}",
  "SAVE: {0}": "SAVE: {0}",
  "X: {0}": "X: {0}",
  "Key 1 = byte 1 bit 7 … key 44 = byte 6 bit 4, key 45 = byte 6 bit 3, BP = byte 6 bit 2. Knob synchronization = byte 6 bits 1-0 (1 = synchronization not requested). The mapping of key numbers to NAC menu items (INFO_FMUX_*) was not found in the firmware, so label the keys yourself: double-click a key, then type a label on the right": "Клавиша 1 = байт 1 бит 7 … клавиша 44 = байт 6 бит 4, клавиша 45 = байт 6 бит 3, BP = байт 6 бит 2. Синхронизация ручек = байт 6 биты 1-0 (1 = синхронизация не запрошена). Соответствие номеров клавиш пунктам меню NAC (INFO_FMUX_*) в прошивке не найдено, поэтому подпишите клавиши сами: двойной клик по клавише, затем ввод подписи справа",

  /* --- help static --- */
  "What is this": "Что это",
  "Architecture": "Архитектура",
  "Connection": "Подключение",
  "Protocol (115200 8N1, ASCII lines, \\n delimiter)": "Протокол (115200 8N1, ASCII-строки, разделитель \\n)",
  "Command": "Команда",
  "Response": "Ответ",
  "Purpose": "Назначение",
  "link check": "проверка связи",
  "board state": "состояние платы",
  "- or": "- или",
  "one-shot frame send (alias": "разовая отправка кадра (синоним",
  "add/update slot, flag 1 = auto counter + checksum 0x0E6": "добавить/обновить слот, flag 1 = авто-счётчик + чексумма 0x0E6",
  "delete slot": "удалить слот",
  "clear all slots": "очистить все слоты",
  "slot list": "список слотов",
  "receive filter: 0 nothing, 1 NAC frames only, 2 everything, 3 custom list": "фильтр приёма: 0 ничего, 1 только кадры NAC, 2 всё, 3 свой список",
  "custom ID list (up to 24)": "свой список ID (до 24)",
  "MCP2515 crystal, MHz (8 by default)": "кварц MCP2515, МГц (по умолчанию 8)",
  "EEPROM: save / load / reset RAM": "EEPROM: сохранить / загрузить / сбросить RAM",
  "What is important to know": "Что важно знать",

  /* --- monitor / transport --- */
  "Connection lost (port closed)": "Соединение потеряно (порт закрылся)",
  "port closed": "порт закрыт",
  "Web Serial API is not supported by this browser. Open the file in Chrome or Edge, or enable demo mode": "Web Serial API не поддерживается этим браузером. Откройте файл в Chrome или Edge, либо включите демо-режим",
  "Connecting...": "Подключение…",
  "Port opened (115200 8N1). Waiting for board response...": "Порт открыт (115200 8N1). Ждём ответа платы…",
  "Board does not respond to PING. Check firmware v3, port and 115200 baud rate": "Плата не отвечает на PING. Проверьте прошивку v3, порт и скорость 115200",
  "No response to PING": "Нет ответа на PING",
  "Firmware {0}, expected {1}": "Прошивка {0}, ожидалась {1}",
  "NO MCP2515 LINK": "НЕТ СВЯЗИ С MCP2515",
  "Board online: firmware {0} · CAN {1} · slots {2}": "Плата на связи: прошивка {0} · CAN {1} · слотов {2}",
  "MCP2515 does not respond (can=0). Check the module, power and crystal (XTAL:8|16)": "MCP2515 не отвечает (can=0). Проверьте модуль, питание и кварц (XTAL:8|16)",
  "Port selection cancelled": "Выбор порта отменён",
  "Failed to open port: {0}": "Не удалось открыть порт: {0}",
  "Port: {0}": "Порт: {0}",
  "disconnected": "отключено",
  "Connection closed": "Соединение закрыто",
  "Demo mode: commands are not sent to the board, TX is written to the monitor log": "Демо-режим: команды на плату не уходят, TX пишется в лог монитора",
  "Demo mode enabled": "Демо-режим включён",
  "no connection": "нет соединения",
  "timeout: {0}": "таймаут: {0}",
  "Port write: {0}": "Запись в порт: {0}",
  "Board booted: {0}": "Плата загрузилась: {0}",
  "Board: {0}": "Плата: {0}",
  "Firmware slots: {0} of {1} · host timer: {2} frame(s)": "Слоты прошивки: {0} из {1} · хост-таймер: {2} кадр(ов)",

  /* --- scenarios --- */
  "Engine warm-up": "Прогрев двигателя",
  "Coolant 20 → 90 °C in 70 s, RPM 1250 → 800, oil = coolant - 10 °C": "ОЖ 20 → 90 °C за 70 с, обороты 1250 → 800, масло = ОЖ - 10 °C",
  "City drive": "Городская поездка",
  "36 s cycle: acceleration 0-75 km/h, cruise, braking, stop · gears 1-5 → N": "цикл 36 с: разгон 0-75 км/ч, крейсер, торможение, стоянка · передачи 1-5 → N",
  "Reverse + parking sensors": "Задний ход + парктроник",
  "Reverse gear, rear camera, parking sensor zones 8 → 1, beeper · 10 s": "ЗХ, камера заднего вида, зоны парктроника 8 → 1, звук · 10 с",
  "starting...": "запуск…",
  "Stop": "Остановить",
  "Start": "Запустить",
  "Warm-up complete: coolant 90 °C": "Прогрев завершён: ОЖ 90 °C",
  "Coolant {0} °C · {1} rpm": "ОЖ {0} °C · {1} об/мин",
  "{0} km/h · {1} rpm · {2}": "{0} км/ч · {1} об/мин · {2}",
  "gear {0}": "передача {0}",
  "zone {0} · interval {1} ms": "зона {0} · интервал {1} мс",
  "Parking scenario complete": "Сценарий парковки завершён",

  /* --- header / status --- */
  "No connection": "Нет связи",
  "Demo mode": "Демо-режим",
  "Connected": "Подключено",
  "Exit demo": "Выйти из демо",
  "Disconnect": "Отключить",
  "Link": "Связь",
  "demo mode": "демо-режим",
  "board v{0}": "плата v{0}",
  "none": "нет",
  "Enabled": "Включено",
  "{0} frames": "{0} кадров",
  "{0} event-driven": "{0} по событию",
  "Firmware slots": "Слоты прошивки",
  "Host timer": "Хост-таймер",
  "Rate": "Периодичность",
  "{0} frames/s · ≈{1}% bus load": "{0} кадр/с · ≈{1}% шины",
  "RX": "Приём",
  "{0} frames/s": "{0} кадр/с",
  "TX (host)": "Передача (хост)",
  "RX total": "RX всего",
  "Host TX": "TX хост",
  "Board": "Плата",
  "demo": "демо",
  "v{0} · CAN {1}": "v{0} · CAN {1}",
  "no": "нет",
  "Slots": "Слоты",
  "Board TX": "TX платы",
  "Board RX": "RX платы",
  "TX errors": "Ошибок TX",
  "Frames in DB": "Кадров в базе",
  "offline": "не подключена",
  "Nothing received yet": "Пока ничего не принято",
  "Frame": "Кадр",
  "Bytes": "Байты",
  "Count": "Счётчик",
  "Last seen, s ago": "Было, с назад",

  /* --- signal controls --- */
  "1 (yes)": "1 (да)",
  "0 (no)": "0 (нет)",
  "bits {0}": "биты {0}",
  "{0} bits": "{0} бит",
  "⚠ no signal {0} · {1}": "⚠ нет сигнала {0} · {1}",

  /* --- dashboard --- */
  "Ignition and power": "Зажигание и питание",
  "Radio on/off button (pulse)": "Кнопка радио вкл/выкл (импульс)",
  "Scenarios": "Сценарии",
  "Engine and gauges": "Двигатель и приборы",
  "Lights, turn signals, instrument cluster": "Свет, поворотники, приборная панель",
  "Climate": "Климат",
  "Parking, camera, parking sensors": "Парковка, камера, парктроник",
  "Driving modes and options": "Режимы движения и опции",
  "Driver massage button (pulse)": "Кнопка массажа водителя (импульс)",
  "Passenger massage button (pulse)": "Кнопка массажа пассажира (импульс)",
  "Language, units, personalization": "Язык, единицы, персонализация",
  "Off": "Стоп",
  "Ignition": "Зажигание",
  "Engine running": "Двигатель запущен",
  "Parking off": "Выключить парковку",
  "Press": "Нажать",

  /* --- frames tab --- */
  "firmware slot #{0}": "слот прошивки #{0}",
  "host timer": "хост-таймер",
  "event-driven": "по событию",
  "Sent by the car, received by NAC (OVIP)": "Шлёт автомобиль, принимает NAC (OVIP)",
  "Sent by NAC (OVIP)": "Шлёт NAC (OVIP)",
  "Consumed by VUC (vuc_key), not by the Linux part of NAC": "Потребляется VUC (vuc_key), а не Linux-частью NAC",
  "Present in g_CanFrameInfo_Table of Wave 2": "Есть в g_CanFrameInfo_Table Wave 2",
  "Present in g_CanFrameInfo_Table of Wave 4": "Есть в g_CanFrameInfo_Table Wave 4",
  "Shown: {0} of {1}": "Показано: {0} из {1}",
  "not transmitted": "не передаётся",
  "on change (T: on edit)": "по изменению (T: при правке)",
  "slot #{0} · {1} ms": "слот #{0} · {1} мс",
  "host timer · {0} ms": "хост-таймер · {0} мс",
  "demo · {0} ms": "демо · {0} мс",
  "no link · {0} ms": "нет связи · {0} мс",
  "Observations: {0}": "Наблюдения: {0}",
  "sends": "шлёт",
  "receives": "принимает",
  "Periodicity (DB)": "Периодичность (БД)",
  "{0} ms": "{0} мс",
  "Senders": "Отправители",
  "Receivers": "Получатели",
  "Length": "Длина",
  "{0} bytes": "{0} байт",
  "NAC table": "Таблица NAC",
  "consumed by the VUC controller (vuc_key), not by the Linux part of NAC": "потребляется VUC-контроллером (vuc_key), не Linux-частью NAC",
  "Send now (T:)": "Отправить сейчас (T:)",
  "No link to the board (connect or enable demo mode)": "Нет связи с платой (подключитесь или включите демо-режим)",
  "Transmit": "Передавать",
  "period, ms:": "период, мс:",
  "(0 = on change)": "(0 = по изменению)",
  "Piano 0x122 →": "Пианино 0x122 →",
  "Steering wheel remote →": "Пульт руля →",
  "need 1-{0} HEX digits": "нужно 1-{0} HEX-цифр",
  "Bytes ({0}):": "Байты ({0}):",
  "edit:": "изменить:",
  "Reset to default": "Сброс к default",
  "Received from bus": "Принято из шины",
  "Signal": "Сигнал",
  "Value (editor)": "Значение (редактор)",
  "Parameters · current": "Параметры · текущее",
  "The PSA-RE database has no signal description for this frame - edit the bytes manually (HEX) and send via T: / slot": "В базе PSA-RE для этого кадра нет описания сигналов - редактируйте байты вручную (HEX) и отправляйте T: / слот",
  "No frame from NAC received yet (board connection required)": "Кадр от NAC ещё не принимался (нужно подключение к плате)",
  "Not seen on the bus yet": "В шине пока не наблюдался",
  "just now": "только что",
  "{0} s ago": "{0} с назад",
  "total {0}": "всего {0}",

  /* --- piano --- */
  "Pressed: {0}": "Нажато: {0}",
  "No keys pressed": "Нажатых клавиш нет",
  "key {0} · {1}": "клавиша {0} · {1}",
  "service key": "служебная клавиша",

  /* --- wheel --- */
  "Voice": "Голос",
  "Phone": "ТЕЛЕФОН",
  "NAV: overflow +": "NAV: переполнение +",
  "NAV: overflow -": "NAV: переполнение -",
  "CMB: overflow +": "CMB: переполнение +",
  "CMB: overflow -": "CMB: переполнение -",
  "Recirculation (AC)": "Рециркуляция (AC)",
  "Volume: overflow +": "Громкость: переполнение +",
  "Volume: overflow -": "Громкость: переполнение -",
  "Navigation joystick (byte 1, sint8)": "Джойстик навигации (байт 1, sint8)",
  "CMB counter (byte 4, sint8)": "Счётчик CMB (байт 4, sint8)",
  "Volume knob (byte 6, sint8)": "Ручка громкости (байт 6, sint8)",
  "OK / ENTER": "OK / ВВОД",
  "overflow +": "переполнение +",
  "overflow -": "переполнение -",
  "Steering wheel": "Руль",
  "step -1 (Shift = -5)": "шаг -1 (Shift = -5)",
  "step +1 (Shift = +5)": "шаг +1 (Shift = +5)",
  "Separate 0x0A2 flags/buttons (pulses):": "Отдельные флаги/кнопки 0x0A2 (импульсы):",
  "slot {0} ms (repeat while held)": "слот {0} мс (повтор при удержании)",
  "Joystick: ▲/▼ move the STEERING_WHEEL_NAV_MENU_SCROLL counter (±1, Shift ±5), MENU/ESC/OK send pulses of the corresponding buttons. The volume knob and CMB counter work the same way, overflow flags are sent by separate buttons. Byte 3 bit 7 - TELEPHONE, bytes 5-6 - CMB/volume": "Джойстик: ▲/▼ двигают счётчик STEERING_WHEEL_NAV_MENU_SCROLL (±1, Shift ±5), MENU/ESC/OK - импульсы одноимённых кнопок. Ручка громкости и счётчик CMB двигаются так же, флаги переполнения отправляются отдельными кнопками. Байт 3 бит 7 - TELEPHONE, байты 5-6 - CMB/громкость",
  "Radio remote": "Радиоруль",
  "Frame BSI → OVIP (3 bytes), consumed by VUC and converted into radio presses: SEEK/VOL/SRC/LIST (byte 1), SCROLL counter (byte 2, sint8), VALIDATION and buttons (byte 3)": "Кадр BSI → OVIP (3 байта), потребляется VUC и превращается в нажатия магнитолы: SEEK/VOL/SRC/LIST (байт 1), счётчик SCROLL (байт 2, sint8), VALIDATION и кнопки (байт 3)",
  "SCROLL · scroll counter (byte 2)": "SCROLL · счётчик прокрутки (байт 2)",
  "free-running sint8 value": "свободно идущее значение sint8",

  /* --- monitor inject --- */
  "ID must be 1-7FF (11 bits, HEX)": "ID должен быть 1-7FF (11 бит, HEX)",
  "Data: even number of HEX digits, 1-8 bytes": "Данные: чётное число HEX-цифр, 1-8 байт",

  /* --- profile / board --- */
  "Link: {0}": "Связь: {0}",
  "demo mode (no board)": "демо-режим (без платы)",
  "port open, 115200 8N1": "порт открыт, 115200 8N1",
  "not connected": "не подключено",
  "Firmware: {0} · CAN: {1} · crystal: {2} MHz · RXF: {3}": "Прошивка: {0} · CAN: {1} · кварц: {2} МГц · RXF: {3}",
  "no MCP2515 link": "нет связи с MCP2515",
  "Slots: used {0} of {1} · RX: {2} · TX: {3} · TX errors: {4}": "Слоты: занято {0} из {1} · RX: {2} · TX: {3} · ошибок TX: {4}",
  "Profile: enabled {0} frames (slots {1}, host timer {2}, event-driven {3}) · ≈{4} frames/s · ≈{5}% bus load at 125 kbit/s": "Профиль: включено {0} кадров (слоты {1}, хост-таймер {2}, по событию {3}) · ≈{4} кадр/с · ≈{5}% шины при 125 кбит/с",
  "Signals in DB": "Сигналов в базе",
  "Directions": "Направления",
  "car → NAC: {0} · NAC → car: {1} · VUC: {2}": "авто → NAC: {0} · NAC → авто: {1} · VUC: {2}",
  "{0} (periodic {1}, event-driven {2})": "{0} (периодических {1}, по событию {2})",
  "{0} (slots {1}, host timer {2}, event-driven {3})": "{0} (слоты {1}, хост-таймер {2}, по событию {3})",
  "Frame rate": "Периодичность",
  "Bus load (estimate)": "Нагрузка шины (оценка)",
  "≈{0}% at 125 kbit/s": "≈{0} % при 125 кбит/с",
  "Changed frames in profile": "Изменено кадров в профиле",
  "This is not a v3 profile: no frames field": "Это не профиль v3: нет поля frames",
  "Profile applied": "Профиль применён",
  "{0}: frames affected {1}": "{0}: затронуто кадров {1}",
  "No link to the board": "Нет связи с платой",
  "EEPROM is empty or corrupted: {0}": "EEPROM пуста или повреждена: {0}",
  "Slot list not received: {0}": "Список слотов не получен: {0}",
  "Loaded from EEPROM: {0} slot(s){1}": "Загружено из EEPROM: {0} слот(ов){1}",
  "unknown IDs: {0}": "неизвестных ID: {0}",
  "Slots received from board EEPROM: {0}": "Из EEPROM платы принято слотов: {0}",
  "Loading from EEPROM: {0}": "Загрузка из EEPROM: {0}",
  "JSON parse error: {0}": "JSON не разобран: {0}",
  "Profile from text": "Профиль из текста",
  "Not a JSON file: {0}": "Файл не JSON: {0}",
  "Profile from file \"{0}\"": "Профиль из файла «{0}»",
  "All frames disabled": "Все кадры выключены",
  "Default profile: all periodic car → NAC frames": "Профиль по умолчанию: все периодические кадры авто → NAC",
  "Demo mode: slots are not assigned": "Демо-режим: слоты не назначаются",
  "Profile sent to the board": "Профиль передан на плату",
  "Slots saved to EEPROM": "Слоты сохранены в EEPROM",
  "EEPROM: {0}": "EEPROM: {0}",
  "Board slots erased (browser profile unchanged)": "Слоты на плате стёрты (профиль в браузере не изменён)",
  "Demo mode: RXF:{0} not sent": "Демо-режим: RXF:{0} не отправлен",
  "RX filter: RXF:{0}": "Фильтр приёма: RXF:{0}",
  "Enter IDs separated by commas, for example: A2, 122, 21F": "Укажите ID через запятую, например: A2, 122, 21F",
  "Invalid IDs: {0}": "Некорректные ID: {0}",
  "No more than 24 IDs": "Не больше 24 ID",
  "Demo mode: RXL not sent": "Демо-режим: RXL не отправлен",
  "RX list accepted: {0} IDs": "Список RX принят: {0} ID",
  "Demo mode: XTAL:{0} not sent": "Демо-режим: XTAL:{0} не отправлен",
  "MCP2515 crystal: {0} MHz": "Кварц MCP2515: {0} МГц",
  "All periodic car → NAC frames enabled": "Включены все периодические кадры авто → NAC"
};

var I18N_RU_HTML = {
  car_sub: "Курируемые органы управления, привязанные к настоящим сигналам AEE2010 LS.INFO-DIV. Каждое изменение сразу уходит в прошивку (слот или разовый кадр <code>T:</code>). Полный доступ ко всем кадрам и сигналам - на вкладке «Кадры и сигналы»",
  frames_sub: "Все кадры AEE2010 LS.INFO-DIV из базы PSA-RE: биты, шкалы, enum'ы, комментарии. Слева - список с фильтрами, справа - редактор выбранного кадра. Бейджи: <span class=\"badge car\">авто → NAC</span> кадр шлёт автомобиль и принимает магнитола, <span class=\"badge nac\">NAC → авто</span> шлёт сама магнитола (OVIP), <span class=\"badge vuc\">VUC</span> кадр потребляет VUC (0x0A2, 0x122, 0x21F), <span class=\"badge w2\">W2</span>/<span class=\"badge w4\">W4</span> - кадр есть в таблице <code>g_CanFrameInfo_Table</code> прошивки Wave 2 / Wave 4",
  piano_sub: "Центральная консоль (FMUX) шлёт 8 байт: клавиши 1-45, служебная клавиша BP и счётчики шагов двух ручек. Нажатие = бит 1 в кадре 0x122, кадр уходит сразу (<code>T:122:…</code>), а при включённом слоте повторяется каждые 200 мс, пока клавиша удерживается. Двойной клик по клавише - задать подпись (хранится в браузере)",
  wheel_sub: "<code>0x0A2</code> - команды рулевого джойстика и кнопок (ICSV/BSI → NAC, VUC превращает их в <code>vuc_key</code>). <code>0x21F</code> - команды радиоручки (BSI → OVIP, 3 байта, тоже через VUC). Кнопки - импульсы, счётчики - свободно идущие значения (шаг ±1, Shift = ±5)",
  monitor_sub: "Приём (<code>R:</code>) и передача, ручной инжект произвольного кадра. Слоты прошивки передаются без уведомления, поэтому в лог TX попадают только разовые <code>T:</code>, кнопки и кадры хост-таймера",
  profile_sub: "Профиль - это JSON: для каждого изменённого кадра хранятся включённость, период и байты. Профиль автоматически сохраняется в localStorage браузера, здесь его можно скачать, загрузить или перенести на другую плату",
  help_what1: "<b>CANWAVE</b> - новая версия связки «конфигуратор + прошивка» для стенда NAC Wave 2 / Wave 4 на шине AEE2010 <b>LS.INFO-DIV</b> (125 кбит/с, MCP2515). Это единственная актуальная версия, прошлые конфигураторы v1/v2 больше не поддерживаются",
  help_what2: "В отличие от v1/v2, здесь нет «зашитых» раскладок кадров: встроенная база содержит <b>все кадры и сигналы AEE2010 LS.INFO-DIV</b> из открытой базы <a href=\"https://github.com/prototux/PSA-RE\" target=\"_blank\" rel=\"noopener\">prototux/PSA-RE</a> (378 записей, ~2900 сигналов: биты, шкалы, enum'ы, комментарии RU/EN). Кадры, которые знает прошивка NAC, помечены бейджами W2/W4 (таблица <code>g_CanFrameInfo_Table</code> из <code>libCanPlugIn.so</code>)",
  help_arch1: "<b>Прошивка</b> (<code>PSA_CAN2010_Autonomous_Emu_v3.ino</code>) - быстрый real-time движок: до 56 периодических слотов, разовая отправка, приём с фильтром, авто-чексумма 0x0E6, хранение слотов в EEPROM. Никакой логики сигналов в ней нет",
  help_arch2: "<b>Этот HTML</b> - «умный хост»: собирает байты кадров из сигналов, назначает слоты (сначала самые частые кадры), остальные периодические кадры (обычно 500-1000 мс) досылает по своему таймеру командой <code>T:</code>, рисует органы управления, пианино и монитор",
  help_conn1: "Arduino UNO/Nano (ATmega328P), MCP2515 по SPI: CS = D10 (SCK D13, MISO D12, MOSI D11). Питание 5 В, линия CAN - к шине автомобиля/стенда (CAN-H, CAN-L, терминаторы 120 Ом по концам)",
  help_conn2: "Открыть HTML в <b>Chrome или Edge</b> (Web Serial API), нажать «Подключить Arduino» и выбрать порт. Плата отвечает <code>OK:PONG:3.0</code>, HTML сам заливает включённые кадры в слоты",
  help_conn3: "Кнопка «Демо-режим» позволяет осмотреть интерфейс без платы (команды никуда не уходят)",
  help_proto_note: "Входящие кадры: <code>R:&lt;idHex&gt;:&lt;dataHex&gt;</code>. После включения плата без хоста сама шлёт слоты, сохранённые в EEPROM. При подключении браузер очищает слоты (<code>X</code>) и заливает свой профиль - если профиль хранился только в EEPROM платы, нажмите «Загрузить из EEPROM» до перезаписи (или подключитесь и сразу загрузите)",
  help_note1: "<b>0x122 (FMUX, пианино)</b> - 8 байт по изменению: байты 1-6 клавиши (45 + BP), байт 6 биты 1-0 - синхронизация ручек (1 = не запрашивать), байты 7-8 - счётчики шагов ручек. Потребляется VUC, поэтому его нет в таблице <code>libCanPlugIn.so</code> (бейджа W2/W4 нет). Соответствие номеров клавиш пунктам <code>INFO_FMUX_*</code> в rootfs не найдено - подписывайте клавиши вручную",
  help_note2: "<b>0x0A2 (руль)</b> - 6 байт: байт 1 - счётчик навигации (sint8), байт 2 - voice/left_push/mode/menu/escape/validation/underflow/overflow, байт 3 - телефон, байт 4 - счётчик CMB, байт 5 - кнопки/флаги CMB и громкости, байт 6 - счётчик громкости",
  help_note3: "<b>0x21F (радиоруль)</b> - 3 байта BSI → OVIP: SEEK/VOL/SRC/LIST и др. (байт 1), счётчик SCROLL (байт 2), RADIO_COMMAND_VALIDATION и кнопки (байт 3)",
  help_note4: "<b>0x0E6 (BRAKE_UNIT_STATUS)</b> - в прошивке для него включён флаг авто-чексуммы: каждый период счётчик 0..15 в старшем ниббле байта 8 и контрольная сумма в младшем (алгоритм PSAVanCanBridge). Старый <code>BTN:</code>/<code>WHL:</code> из v2 не поддерживается - его кодировки были неверны",
  help_note5: "<b>Триггерные кадры</b> (periodicity = trigger) по умолчанию выключены: включайте их вручную (галочка «Передавать»), тогда кадр уходит при каждом изменении сигнала, либо жмите «Отправить сейчас»",
  help_note6: "Часть кадров PSA-RE не описывает (0x0A0, 0x0DB, 0x329) - они есть в таблице NAC и показаны без сигналов (hex можно править вручную)"
};

var I18N = (function () {
  var LS_LANG = 'nac_can_v3_lang';
  var lang = 'en';
  var titleEn = '';
  var staticNodes = [];
  var staticAttrs = [];
  var staticHtml = [];
  var onChange = null;
  var DYN_IDS = {
    connPill: 1, btnDisconnect: 1, liveBar: 1, dashCards: 1, frameList: 1, listCount: 1,
    detail: 1, pianoKeys: 1, bpKey: 1, pianoHex: 1, pianoPressed: 1, pianoSlot: 1,
    pianoLabelFor: 1, knob1Val: 1, knob2Val: 1, wheelRoot: 1, monStats: 1, monLog: 1,
    rxSummary: 1, devInfo: 1, profSummary: 1, toasts: 1, jsErrors: 1
  };

  function norm(s) { return String(s).replace(/\s+/g, ' ').trim(); }
  function has(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }

  function t(s, vars) {
    var key = norm(s);
    var out = (lang === 'ru' && has(I18N_RU, key)) ? I18N_RU[key] : String(s);
    if (vars !== undefined && vars !== null) {
      if (Array.isArray(vars)) {
        out = out.replace(/\{(\d+)\}/g, function (m, i) {
          var v = vars[+i];
          return (v !== undefined && v !== null) ? String(v) : m;
        });
      } else {
        out = out.replace(/\{(\w+)\}/g, function (m, k) {
          var v = vars[k];
          return (v !== undefined && v !== null) ? String(v) : m;
        });
      }
    }
    return out;
  }

  function pick(en, ru) { return (lang === 'ru') ? (ru || en || '') : (en || ru || ''); }

  function skipEl(el) {
    while (el && el !== document.body) {
      if (el.id && DYN_IDS[el.id]) return true;
      if (el.hasAttribute && el.hasAttribute('data-i18n-html')) return true;
      var tag = el.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA' || tag === 'DATALIST' || tag === 'NOSCRIPT') return true;
      el = el.parentElement;
    }
    return false;
  }

  function capture() {
    titleEn = document.title;
    staticHtml = Array.prototype.map.call(document.querySelectorAll('[data-i18n-html]'), function (el) {
      return { el: el, key: el.getAttribute('data-i18n-html'), en: el.innerHTML };
    });
    var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    var n;
    while ((n = w.nextNode())) {
      if (skipEl(n.parentElement)) continue;
      var raw = n.nodeValue;
      if (!raw || !raw.trim()) continue;
      var key = norm(raw);
      if (!has(I18N_RU, key)) continue;
      staticNodes.push({ node: n, raw: raw, key: key });
    }
    Array.prototype.forEach.call(document.querySelectorAll('[placeholder], [title], [aria-label]'), function (el) {
      if (skipEl(el)) return;
      ['placeholder', 'title', 'aria-label'].forEach(function (a) {
        if (!el.hasAttribute(a)) return;
        var v = el.getAttribute(a);
        var key = norm(v);
        if (!has(I18N_RU, key)) return;
        staticAttrs.push({ el: el, attr: a, raw: v, key: key });
      });
    });
  }

  function applyStatic() {
    staticHtml.forEach(function (it) {
      if (lang === 'ru' && has(I18N_RU_HTML, it.key)) it.el.innerHTML = I18N_RU_HTML[it.key];
      else it.el.innerHTML = it.en;
    });
    staticNodes.forEach(function (it) {
      var tr = (lang === 'ru') ? I18N_RU[it.key] : it.key;
      it.node.nodeValue = it.raw.replace(it.key, tr);
    });
    staticAttrs.forEach(function (it) {
      var tr = (lang === 'ru') ? I18N_RU[it.key] : it.key;
      it.el.setAttribute(it.attr, it.raw.replace(it.key, tr));
    });
  }

  function applyTitle() {
    var key = norm(titleEn);
    document.title = (lang === 'ru' && has(I18N_RU, key)) ? I18N_RU[key] : titleEn;
  }

  function updateSwitch() {
    Array.prototype.forEach.call(document.querySelectorAll('#langSwitch button'), function (b) {
      b.classList.toggle('active', b.getAttribute('data-lang') === lang);
    });
  }

  function init(opts) {
    onChange = opts && opts.onChange;
    var saved = null;
    try { saved = localStorage.getItem(LS_LANG); } catch (e) {}
    capture();
    lang = (saved === 'ru') ? 'ru' : 'en';
    document.documentElement.lang = lang;
    applyStatic();
    applyTitle();
    updateSwitch();
    return lang;
  }

  function setLang(l) {
    l = (l === 'ru') ? 'ru' : 'en';
    if (l === lang) { updateSwitch(); return; }
    lang = l;
    try { localStorage.setItem(LS_LANG, lang); } catch (e) {}
    document.documentElement.lang = lang;
    applyStatic();
    applyTitle();
    updateSwitch();
    if (onChange) onChange(lang);
  }

  return {
    init: init,
    setLang: setLang,
    t: t,
    pick: pick,
    current: function () { return lang; },
    ru: I18N_RU,
    ruHtml: I18N_RU_HTML
  };
})();

function T(s, vars) { return I18N.t(s, vars); }
