// =============================================================
//  3日間 × 昼夜の献立プラン（docs/3day-plan-brief.md 第1段階）
//  Code.gs の共通ユーティリティ（openOrCreateSheet_ / sheetToObjs_ / callClaude_ など）を使う。
//  旧来の週単位の献立（WeekPlan / WeekDishes / Ingredients）には一切書き込まない。
// =============================================================

const PLAN_SHEET      = 'Plans'
const PLAN_HDR        = ['plan_id', 'start_date', 'start_meal', 'store_id', 'deals_memo', 'use_items_json', 'weather_json', 'created_at']
const PLAN_MEAL_SHEET = 'PlanMeals'
const PLAN_MEAL_HDR   = ['plan_id', 'date', 'meal', 'mode', 'note']
const PLAN_DISH_SHEET = 'PlanDishes'
const PLAN_DISH_HDR   = ['plan_id', 'date', 'meal', 'dish_id', 'order', 'kind', 'name', 'recipe', 'source', 'source_url', 'fav_id', 'include', 'servings']
const PLAN_ING_SHEET  = 'PlanIngredients'
const PLAN_ING_HDR    = ['plan_id', 'dish_id', 'ingredient_name', 'amount', 'note']
const STORE_SHEET     = 'Stores'
const STORE_HDR       = ['store_id', 'name', 'type', 'flyer_url', 'memo', 'created_at']
const SETTINGS_SHEET  = 'Settings'
const SETTINGS_HDR    = ['key', 'value']

const PLAN_TZ = 'Asia/Tokyo'
const PLAN_DAYS = 3
const MEAL_ORDER = ['lunch', 'dinner']
const WEEKDAY_JA = ['日', '月', '火', '水', '木', '金', '土']
const JP_HOLIDAY_CALENDAR_ID = 'ja.japanese#holiday@group.v.calendar.google.com'
// このカレンダーには祝日でない記念日（クリスマス・大晦日・節分など）も入っている。
// 説明欄の文言では見分けられなかったため、祝日法の「国民の祝日」と休日の名前に一致するものだけを祝日とする。
// 臨時の祝日（即位礼正殿の儀など）ができたときはここに足す。
const JP_NATIONAL_HOLIDAY_NAMES = [
  '元日', '成人の日', '建国記念の日', '天皇誕生日', '春分の日', '昭和の日', '憲法記念日', 'みどりの日',
  'こどもの日', '海の日', '山の日', '敬老の日', '秋分の日', 'スポーツの日', '体育の日', '文化の日', '勤労感謝の日',
  '振替休日', '国民の休日', '休日',
]

function isNationalHolidayTitle_(title) {
  const t = String(title || '').replace(/[\s　]/g, '')
  return JP_NATIONAL_HOLIDAY_NAMES.some(name => t.indexOf(name) !== -1)
}

const SETTINGS_DEFAULTS = {
  household_size: 2,
  bento_count: 1,
  bento_skip_newyear: true,
  default_lat: 35.6812,
  default_lon: 139.7671,
  default_place_label: '東京駅周辺',
}
const SETTINGS_NUMBER_KEYS = ['household_size', 'bento_count', 'default_lat', 'default_lon']
const SETTINGS_BOOL_KEYS   = ['bento_skip_newyear']

const BENTO_DAY_NOTE    = 'お弁当（前日の夕食から）'
const BENTO_SOURCE_NOTE = '翌日のお弁当分を含む'

// Web検索込みの1回呼び出し。時間がかかりすぎるようなら、検索と献立作成の2回に分ける（ブリーフ §5.3）
const PLAN_WEB_SEARCH_MAX_USES = 5
const PLAN_MAX_CONTINUATIONS   = 2
const PLAN_FAVORITES_LIMIT     = 30

// ─────────────────────────────────────────
//  日付ユーティリティ（'yyyy-MM-dd' 文字列で扱う。タイムゾーンの影響を受けないよう UTC で計算）
// ─────────────────────────────────────────

function parseYmd_(ymd) {
  const p = String(ymd).split('-').map(Number)
  return new Date(Date.UTC(p[0], p[1] - 1, p[2]))
}

function formatYmdUtc_(d) {
  return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0')
}

function addDaysYmd_(ymd, n) {
  const d = parseYmd_(ymd)
  d.setUTCDate(d.getUTCDate() + n)
  return formatYmdUtc_(d)
}

function weekdayOfYmd_(ymd) {
  return parseYmd_(ymd).getUTCDay() // 0=日 ... 6=土
}

function todayYmd_() {
  return Utilities.formatDate(new Date(), PLAN_TZ, 'yyyy-MM-dd')
}

function isValidYmd_(ymd) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(ymd || ''))
}

// ─────────────────────────────────────────
//  祝日（Googleカレンダーの日本の祝日カレンダー）
// ─────────────────────────────────────────

// startYmd から days 日分の祝日を { 'yyyy-MM-dd': true } で返す。
// カレンダーが取れないときは空（＝祝日なし扱い）にして、プラン作成自体は止めない。
function getJapaneseHolidays_(startYmd, days) {
  const cacheKey = 'jp_holidays_v3_' + startYmd + '_' + days
  const cache = CacheService.getScriptCache()
  const cached = cache.get(cacheKey)
  if (cached) return JSON.parse(cached)

  const set = {}
  const cal = CalendarApp.getCalendarById(JP_HOLIDAY_CALENDAR_ID)
  if (!cal) {
    console.warn('日本の祝日カレンダーを取得できませんでした。祝日なしとして扱います: ' + JP_HOLIDAY_CALENDAR_ID)
    return set
  }
  const p = startYmd.split('-').map(Number)
  // スクリプトのタイムゾーン（Asia/Tokyo）の 0:00 を起点にする
  const start = new Date(p[0], p[1] - 1, p[2])
  const end = new Date(p[0], p[1] - 1, p[2] + days)
  cal.getEvents(start, end).forEach(ev => {
    const s = ev.isAllDayEvent() ? ev.getAllDayStartDate() : ev.getStartTime()
    const ymd = Utilities.formatDate(s, PLAN_TZ, 'yyyy-MM-dd')
    if (!isNationalHolidayTitle_(ev.getTitle())) {
      console.log('祝日ではないので除外: ' + ymd + ' ' + ev.getTitle())
      return
    }
    set[ymd] = ev.getTitle() || true
  })
  cache.put(cacheKey, JSON.stringify(set), 21600)
  return set
}

// ─────────────────────────────────────────
//  §3 昼夜・お弁当のルール
// ─────────────────────────────────────────

function isNewYearHoliday_(ymd) {
  const md = ymd.slice(5)
  return md >= '12-29' || md <= '01-03'
}

// お弁当の日：お弁当1個以上、平日（月〜金）、祝日でない、（設定ONなら）年末年始でない
function isBentoDay_(ymd, settings, holidays) {
  if (!(Number(settings.bento_count) > 0)) return false
  const wd = weekdayOfYmd_(ymd)
  if (wd === 0 || wd === 6) return false
  if (holidays[ymd]) return false
  if (settings.bento_skip_newyear && isNewYearHoliday_(ymd)) return false
  return true
}

// 3日分の食事の枠を作る。holidays は startYmd から4日分（3日目の夜の判定に4日目が要る）
function buildPlanSlots_(startYmd, startMeal, settings, holidays) {
  const household = Math.max(1, Number(settings.household_size) || 1)
  const bentoCount = Math.max(0, Number(settings.bento_count) || 0)
  const slots = []
  for (let i = 0; i < PLAN_DAYS; i++) {
    const date = addDaysYmd_(startYmd, i)
    if (!(i === 0 && startMeal === 'dinner')) {
      const bentoDay = isBentoDay_(date, settings, holidays)
      slots.push({
        date, meal: 'lunch',
        mode: bentoDay ? 'bento_day' : 'normal',
        servings: bentoDay ? 0 : household,
      })
    }
    const nextIsBento = isBentoDay_(addDaysYmd_(date, 1), settings, holidays)
    slots.push({
      date, meal: 'dinner',
      mode: nextIsBento ? 'bento_source' : 'normal',
      servings: nextIsBento ? household + bentoCount : household,
    })
  }
  return slots
}

// §3 のテストケースを Logger に出す。GASエディタからは runTestPlanSlots() を実行する
// （名前が _ で終わる関数はエディタの実行メニューに出ないため）。
function testPlanSlots_() {
  const base = { household_size: 2, bento_count: 1, bento_skip_newyear: true }
  const cases = [
    {
      title: '2026-12-24（木）開始・お弁当1個',
      start: '2026-12-24', startMeal: 'lunch', settings: base,
      expected: [
        ['2026-12-24', 'lunch', 'bento_day', 0], ['2026-12-24', 'dinner', 'bento_source', 3],
        ['2026-12-25', 'lunch', 'bento_day', 0], ['2026-12-25', 'dinner', 'normal', 2],
        ['2026-12-26', 'lunch', 'normal', 2],    ['2026-12-26', 'dinner', 'normal', 2],
      ],
    },
    {
      title: '2027-01-10（日）開始・お弁当1個（1/11 成人の日）',
      start: '2027-01-10', startMeal: 'lunch', settings: base,
      expected: [
        ['2027-01-10', 'lunch', 'normal', 2],    ['2027-01-10', 'dinner', 'normal', 2],
        ['2027-01-11', 'lunch', 'normal', 2],    ['2027-01-11', 'dinner', 'bento_source', 3],
        ['2027-01-12', 'lunch', 'bento_day', 0], ['2027-01-12', 'dinner', 'bento_source', 3],
      ],
    },
    {
      title: 'お弁当0個（2026-12-24 開始）',
      start: '2026-12-24', startMeal: 'lunch', settings: Object.assign({}, base, { bento_count: 0 }),
      expected: [
        ['2026-12-24', 'lunch', 'normal', 2], ['2026-12-24', 'dinner', 'normal', 2],
        ['2026-12-25', 'lunch', 'normal', 2], ['2026-12-25', 'dinner', 'normal', 2],
        ['2026-12-26', 'lunch', 'normal', 2], ['2026-12-26', 'dinner', 'normal', 2],
      ],
    },
    {
      title: '（追加）夜から開始：2026-12-24 夜〜',
      start: '2026-12-24', startMeal: 'dinner', settings: base,
      expected: [
        ['2026-12-24', 'dinner', 'bento_source', 3],
        ['2026-12-25', 'lunch', 'bento_day', 0], ['2026-12-25', 'dinner', 'normal', 2],
        ['2026-12-26', 'lunch', 'normal', 2],    ['2026-12-26', 'dinner', 'normal', 2],
      ],
    },
    {
      title: '（追加）年末年始：2026-12-28（月）開始・年末年始はお弁当なし',
      start: '2026-12-28', startMeal: 'lunch', settings: base,
      expected: [
        ['2026-12-28', 'lunch', 'bento_day', 0], ['2026-12-28', 'dinner', 'normal', 2],
        ['2026-12-29', 'lunch', 'normal', 2],    ['2026-12-29', 'dinner', 'normal', 2],
        ['2026-12-30', 'lunch', 'normal', 2],    ['2026-12-30', 'dinner', 'normal', 2],
      ],
    },
    {
      title: '（追加）年末年始の扱いOFF：2026-12-28（月）開始',
      start: '2026-12-28', startMeal: 'lunch', settings: Object.assign({}, base, { bento_skip_newyear: false }),
      expected: [
        ['2026-12-28', 'lunch', 'bento_day', 0], ['2026-12-28', 'dinner', 'bento_source', 3],
        ['2026-12-29', 'lunch', 'bento_day', 0], ['2026-12-29', 'dinner', 'bento_source', 3],
        ['2026-12-30', 'lunch', 'bento_day', 0], ['2026-12-30', 'dinner', 'bento_source', 3],
      ],
    },
  ]

  let pass = 0
  let fail = 0
  cases.forEach(c => {
    Logger.log('■ ' + c.title)
    const holidays = getJapaneseHolidays_(c.start, PLAN_DAYS + 1)
    Logger.log('  祝日: ' + (Object.keys(holidays).map(d => d + ' ' + holidays[d]).join(', ') || 'なし'))
    const slots = buildPlanSlots_(c.start, c.startMeal, c.settings, holidays)
    const n = Math.max(slots.length, c.expected.length)
    for (let i = 0; i < n; i++) {
      const s = slots[i]
      const e = c.expected[i]
      const got = s ? [s.date, s.meal, s.mode, s.servings].join(' ') : '(なし)'
      const want = e ? e.join(' ') : '(なし)'
      const okRow = got === want
      if (okRow) pass++; else fail++
      Logger.log('  ' + (okRow ? 'PASS' : 'FAIL') + '  ' + got + (okRow ? '' : '   ← 期待値: ' + want))
    }
  })
  Logger.log('結果: PASS ' + pass + ' / FAIL ' + fail)
  return { pass, fail }
}

function runTestPlanSlots() {
  return testPlanSlots_()
}

// ─────────────────────────────────────────
//  Settings（key-value）
// ─────────────────────────────────────────

function getSettings_() {
  const out = Object.assign({}, SETTINGS_DEFAULTS)
  readSheetObjs_(SETTINGS_SHEET).forEach(r => {
    if (!(r.key in SETTINGS_DEFAULTS)) return
    if (SETTINGS_NUMBER_KEYS.indexOf(r.key) !== -1) {
      const n = Number(r.value)
      if (r.value !== '' && !isNaN(n)) out[r.key] = n
    } else if (SETTINGS_BOOL_KEYS.indexOf(r.key) !== -1) {
      out[r.key] = String(r.value).toLowerCase() === 'true'
    } else {
      out[r.key] = r.value
    }
  })
  return out
}

function updateSettings(values) {
  if (!values || typeof values !== 'object') return { error: 'values is required' }
  const sheet = openOrCreateSheet_(SETTINGS_SHEET, SETTINGS_HDR)
  const data = sheet.getDataRange().getValues()
  const rowByKey = {}
  for (let i = 1; i < data.length; i++) rowByKey[String(data[i][0])] = i + 1
  Object.keys(values).forEach(key => {
    if (!(key in SETTINGS_DEFAULTS)) return
    let v = values[key]
    if (SETTINGS_NUMBER_KEYS.indexOf(key) !== -1) {
      v = Number(v)
      if (isNaN(v)) return
      if (key === 'household_size') v = Math.max(1, Math.round(v))
      if (key === 'bento_count') v = Math.max(0, Math.round(v))
    } else if (SETTINGS_BOOL_KEYS.indexOf(key) !== -1) {
      v = v === true || String(v).toLowerCase() === 'true' ? 'true' : 'false'
    } else {
      v = String(v == null ? '' : v)
    }
    if (rowByKey[key]) {
      sheet.getRange(rowByKey[key], 2).setValue(v)
    } else {
      sheet.appendRow([key, v])
      rowByKey[key] = sheet.getLastRow()
    }
  })
  return { settings: getSettings_() }
}

// ─────────────────────────────────────────
//  Stores（よく行くスーパー）
// ─────────────────────────────────────────

function normalizeStoreType_(type) {
  return type === 'bulk' ? 'bulk' : 'daily'
}

function getStores() {
  return readSheetObjs_(STORE_SHEET)
}

function addStore(name, type, flyerUrl, memo) {
  const n = String(name || '').trim()
  if (!n) return { error: 'name is required' }
  const sheet = openOrCreateSheet_(STORE_SHEET, STORE_HDR)
  appendRow_(sheet, STORE_HDR, {
    store_id: Utilities.getUuid(), name: n, type: normalizeStoreType_(type),
    flyer_url: String(flyerUrl || '').trim(), memo: String(memo || '').trim(), created_at: nowStr_(),
  })
  return { stores: getStores() }
}

function updateStore(storeId, name, type, flyerUrl, memo) {
  if (!storeId) return { error: 'store_id is required' }
  const n = String(name || '').trim()
  if (!n) return { error: 'name is required' }
  const sheet = openOrCreateSheet_(STORE_SHEET, STORE_HDR)
  const row = findRowIndex_(sheet, STORE_HDR, 'store_id', storeId)
  if (row > 0) {
    setRowFields_(sheet, STORE_HDR, row, {
      name: n, type: normalizeStoreType_(type), flyer_url: String(flyerUrl || '').trim(), memo: String(memo || '').trim(),
    })
  }
  return { stores: getStores() }
}

function removeStore(storeId) {
  if (!storeId) return { error: 'store_id is required' }
  const sheet = openOrCreateSheet_(STORE_SHEET, STORE_HDR)
  const row = findRowIndex_(sheet, STORE_HDR, 'store_id', storeId)
  if (row > 0) sheet.deleteRow(row)
  return { stores: getStores() }
}

// 物理シートの列位置をヘッダー名から引いて、1行目を除いた行番号（1始まり）を返す。無ければ -1
function findRowIndex_(sheet, hdr, keyCol, keyVal) {
  const data = sheet.getDataRange().getValues()
  const idx = data[0].indexOf(keyCol)
  if (idx === -1) return -1
  for (let i = 1; i < data.length; i++) {
    if (cellToStr(data[i][idx]) === String(keyVal)) return i + 1
  }
  return -1
}

function setRowFields_(sheet, hdr, row, fields) {
  const lastCol = sheet.getLastColumn()
  const physical = sheet.getRange(1, 1, 1, lastCol).getValues()[0]
  Object.keys(fields).forEach(k => {
    const idx = physical.indexOf(k)
    if (idx !== -1) sheet.getRange(row, idx + 1).setValue(fields[k])
  })
}

// 複数行をまとめて追記する（1行ずつ appendRow するより速い）
function appendRows_(sheet, hdr, objs) {
  if (!objs.length) return
  const rows = objs.map(o => hdr.map(col => (o[col] !== undefined && o[col] !== null ? o[col] : '')))
  sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, hdr.length).setValues(rows)
}

// ─────────────────────────────────────────
//  天気（Open-Meteo・APIキー不要）。緯度・経度はシートに保存しない
// ─────────────────────────────────────────

function getWeather(lat, lon, startYmd) {
  const la = Number(lat)
  const lo = Number(lon)
  if (lat === undefined || lat === '' || lon === undefined || lon === '' || isNaN(la) || isNaN(lo)) {
    return []
  }
  const start = isValidYmd_(startYmd) ? startYmd : todayYmd_()
  const url = 'https://api.open-meteo.com/v1/forecast'
    + '?latitude=' + la.toFixed(3) + '&longitude=' + lo.toFixed(3)
    + '&daily=temperature_2m_max,temperature_2m_min,relative_humidity_2m_mean,weather_code,precipitation_probability_max'
    + '&timezone=Asia%2FTokyo&start_date=' + start + '&end_date=' + addDaysYmd_(start, PLAN_DAYS - 1)
  try {
    const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true })
    if (res.getResponseCode() !== 200) return []
    const d = JSON.parse(res.getContentText()).daily || {}
    return (d.time || []).map((date, i) => ({
      date,
      temp_max: pick_(d.temperature_2m_max, i),
      temp_min: pick_(d.temperature_2m_min, i),
      humidity: pick_(d.relative_humidity_2m_mean, i),
      weather_code: pick_(d.weather_code, i),
      precip_prob: pick_(d.precipitation_probability_max, i),
    }))
  } catch (ex) {
    console.warn('天気の取得に失敗: ' + ex.message)
    return []
  }
}

function pick_(arr, i) {
  return arr && arr[i] !== undefined ? arr[i] : null
}

// ─────────────────────────────────────────
//  プランの読み出し
// ─────────────────────────────────────────

function parseJsonSafe_(text, fallback) {
  try { return text ? JSON.parse(text) : fallback } catch (ex) { return fallback }
}

function sortedPlans_() {
  return readSheetObjs_(PLAN_SHEET).sort((a, b) => (a.plan_id < b.plan_id ? 1 : a.plan_id > b.plan_id ? -1 : 0))
}

function mealSortKey_(date, meal) {
  return date + '_' + MEAL_ORDER.indexOf(meal)
}

const DISH_KIND_ORDER = ['main', 'side', 'soup']

function loadPlanBundle_(planId) {
  const planRow = readSheetObjs_(PLAN_SHEET).find(p => p.plan_id === planId)
  if (!planRow) return { plan: null, meals: [], dishes: [] }
  const meals = readSheetObjs_(PLAN_MEAL_SHEET)
    .filter(m => m.plan_id === planId)
    .sort((a, b) => (mealSortKey_(a.date, a.meal) < mealSortKey_(b.date, b.meal) ? -1 : 1))
  const ingByDish = {}
  readSheetObjs_(PLAN_ING_SHEET).filter(r => r.plan_id === planId).forEach(r => {
    (ingByDish[r.dish_id] = ingByDish[r.dish_id] || []).push({ name: r.ingredient_name, amount: r.amount, note: r.note })
  })
  const dishes = readSheetObjs_(PLAN_DISH_SHEET)
    .filter(d => d.plan_id === planId)
    .map(d => Object.assign({}, d, {
      include: d.include === 'true',
      servings: Number(d.servings) || 0,
      ingredients: ingByDish[d.dish_id] || [],
    }))
    .sort((a, b) => {
      const ka = mealSortKey_(a.date, a.meal)
      const kb = mealSortKey_(b.date, b.meal)
      if (ka !== kb) return ka < kb ? -1 : 1
      const kd = DISH_KIND_ORDER.indexOf(a.kind) - DISH_KIND_ORDER.indexOf(b.kind)
      return kd !== 0 ? kd : Number(a.order) - Number(b.order)
    })
  const plan = {
    plan_id: planRow.plan_id,
    start_date: planRow.start_date,
    start_meal: planRow.start_meal,
    store_id: planRow.store_id,
    deals_memo: planRow.deals_memo,
    use_items: parseJsonSafe_(planRow.use_items_json, []),
    weather: parseJsonSafe_(planRow.weather_json, []),
    created_at: planRow.created_at,
  }
  return { plan, meals, dishes }
}

// 起動時はこれ1本で画面に必要なものをまとめて返す（旧 getWeek と同じ考え方）
function getCurrentPlan() {
  const latest = sortedPlans_()[0]
  const bundle = latest ? loadPlanBundle_(latest.plan_id) : { plan: null, meals: [], dishes: [] }
  return Object.assign(bundle, {
    favorites:   readSheetObjs_(FAV_SHEET),
    preferences: latestPreferences_(),
    styleTags:   readSheetObjs_(TAG_SHEET),
    stock:       readSheetObjs_(STOCK_SHEET).map(r => Object.assign({}, r, { category: categorizeIngredient_(r.name) })),
    settings:    getSettings_(),
    stores:      getStores(),
    gen_status:  getPlanGenStatus_(),
  })
}

// ─────────────────────────────────────────
//  献立生成（Claude API ＋ Web検索）
// ─────────────────────────────────────────

function compactFavorite_(f) {
  const ings = parseJsonSafe_(f.ingredients_json, [])
  return {
    fav_id: f.fav_id,
    name: f.main,
    category: f.category || 'main',
    main_ingredients: (ings || []).map(i => i && i.name).filter(Boolean).slice(0, 6),
  }
}

function recentDishNames_(limit) {
  const ids = sortedPlans_().slice(0, limit).map(p => p.plan_id)
  if (!ids.length) return []
  const names = readSheetObjs_(PLAN_DISH_SHEET)
    .filter(d => ids.indexOf(d.plan_id) !== -1 && d.kind !== 'soup')
    .map(d => d.name)
    .filter(Boolean)
  return Array.from(new Set(names))
}

function describeWeather_(w) {
  if (!w) return '天気不明'
  const parts = []
  if (w.temp_max !== null) parts.push('最高' + w.temp_max + '℃')
  if (w.temp_min !== null) parts.push('最低' + w.temp_min + '℃')
  if (w.humidity !== null) parts.push('湿度' + w.humidity + '%')
  if (w.precip_prob !== null) parts.push('降水確率' + w.precip_prob + '%')
  if (w.weather_code !== null) parts.push('天気コード' + w.weather_code)
  return parts.join(' / ') || '天気不明'
}

function buildPlanPrompt_(ctx) {
  const slotLines = ctx.slots
    .filter(s => s.mode !== 'bento_day')
    .map(s => {
      const w = ctx.weatherByDate[s.date]
      return '- date=' + s.date + '（' + WEEKDAY_JA[weekdayOfYmd_(s.date)] + '）, meal=' + s.meal
        + ', mode=' + s.mode + ', servings=' + s.servings + '人分, 天気: ' + describeWeather_(w)
    })
  const store = ctx.store ? ctx.store.name + '（' + ctx.store.type + '）' : '未定'
  return [
    'あなたは家庭料理の献立プランナーです。以下の条件で、食事の枠ごとに献立を作ってください。',
    '',
    '# 枠',
    slotLines.join('\n'),
    '',
    '# ルール',
    '- mode=bento_source の夕食：翌日のお弁当にも詰める。冷めてもおいしく、汁気が少なく、傷みにくい主菜・副菜にする。',
    '  鍋・カレーのように汁気の多いもの、生もの、半熟卵は主菜・副菜にしない。材料は servings 人分。',
    '- mode=normal：普通の献立。鍋なども可。',
    '- 昼食（meal=lunch）は軽め（主菜1品＋副菜0〜1品、丼・麺もOK）。',
    '- 夕食は主菜1品＋副菜1品。全枠に汁物（kind=soup）の提案を1品つける（作るかどうかは家族が選ぶ）。',
    '- 気温を反映する：最高気温25℃以上なら、さっぱり・冷たいもの・火を使う時間が短いものを多めにする。',
    '  最高気温10℃以下なら、温まるもの・煮込みを多めにする。湿度が高い日は傷みやすさにも気を付ける（お弁当は特に）。',
    '- 使いたい食材を優先して使い切る。お得品メモに書かれた食材は多めに使う。',
    '- スーパーの種別が bulk（まとめ買い）なら、大容量の食材を3日間で使い回す前提で組む。',
    '- 3日間で同じ主菜・同じメイン食材が続かないようにする。直近に作った料理は避ける。',
    '- 嫌いな料理は使わない。家族の好みスタイルがあれば尊重する。',
    '- 出典の割合（目安）：主菜・副菜のうち、マイメニューブックから約半分、Web検索で見つけたレシピから約1/3、残りはあなたの提案。',
    '  マイメニューブックが少ない・空のときは、その分を Web とあなたの提案で埋める。Web のレシピは必ず1品以上入れる。',
    '  Webのレシピは日本語の家庭料理サイトから探し、source_url に出典URLを入れる。',
    '  レシピの手順は原文をそのまま写さず、自分の言葉で短く（5手順以内に）要約する。',
    '- 材料の分量は servings 人分で書く。調味料も含める。',
    '- マイメニューブック由来（source=mybook）の料理は fav_id を必ず入れる。レシピと材料は保存済みのものを使うので、',
    '  recipe と ingredients は省略してよい。代わりに、保存済みの分量を servings 人分にするための倍率を scale に数値で入れる（分からなければ 1）。',
    '- 料理名・材料名に絵文字を使わない。',
    '',
    '# 入力',
    'マイメニューブック: ' + JSON.stringify(ctx.favorites),
    '直近に作った料理: ' + JSON.stringify(ctx.recentNames),
    '使いたい食材: ' + JSON.stringify(ctx.useItems),
    'スーパー: ' + store + ' / お得品メモ: ' + (ctx.dealsMemo || 'なし'),
    '嫌いな料理: ' + JSON.stringify(ctx.dislikes),
    '家族の好みスタイル: ' + JSON.stringify(ctx.styleTags),
    '',
    '# 出力（JSONのみ。前後に文章を付けない。コードブロックも不要）',
    '{',
    '  "meals": [',
    '    {',
    '      "date": "yyyy-MM-dd", "meal": "lunch|dinner",',
    '      "dishes": [',
    '        {',
    '          "kind": "main|side|soup",',
    '          "name": "料理名",',
    '          "source": "mybook|web|ai",',
    '          "fav_id": "マイメニューブック由来のときだけ",',
    '          "scale": 1,',
    '          "source_url": "web由来のときだけ",',
    '          "recipe": "1. 〜する\\n2. 〜する",',
    '          "ingredients": [{ "name": "鶏もも肉", "amount": "400g" }]',
    '        }',
    '      ]',
    '    }',
    '  ]',
    '}',
  ].join('\n')
}

// Web検索ツール付きで呼ぶ。サーバー側ツールのループが上限に達すると stop_reason=pause_turn で返るので、
// その応答をそのまま assistant として付けて続きを依頼する。
function callClaudeWithWebSearch_(prompt) {
  const messages = [{ role: 'user', content: prompt }]
  const tools = [{ type: 'web_search_20260209', name: 'web_search', max_uses: PLAN_WEB_SEARCH_MAX_USES }]
  let result = null
  for (let i = 0; i <= PLAN_MAX_CONTINUATIONS; i++) {
    result = callClaude_({ max_tokens: 16000, tools, messages })
    if (result.stop_reason !== 'pause_turn') break
    messages.push({ role: 'assistant', content: result.content })
  }
  if (result.stop_reason === 'pause_turn') throw new Error('Web検索に時間がかかりすぎました。もう一度お試しください。')
  if (result.stop_reason === 'refusal') throw new Error('AIが献立の作成を断りました。条件を変えてもう一度お試しください。')
  if (result.stop_reason === 'max_tokens') throw new Error('AIの応答が長すぎて途中で切れました。もう一度お試しください。')
  return result
}

function parseJsonFromText_(text) {
  const cleaned = String(text).replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim()
  try {
    return JSON.parse(cleaned)
  } catch (ex) {
    const s = cleaned.indexOf('{')
    const e = cleaned.lastIndexOf('}')
    if (s !== -1 && e > s) return JSON.parse(cleaned.slice(s, e + 1))
    throw ex
  }
}

// 「200g」×1.5 → 「300g」。数値で始まらない分量（少々・適量など）はそのまま
function scaleAmount_(amount, scale) {
  if (!amount || !scale || scale === 1) return amount || ''
  const parsed = parseAmount_(amount)
  if (!parsed) return amount
  return formatAmount_(parsed.value * scale, parsed.unit)
}

function cleanText_(v) {
  return stripEmojiAndSpecialChars_(String(v == null ? '' : v)).trim()
}

function normalizeAiIngredients_(list) {
  return (Array.isArray(list) ? list : [])
    .map(i => ({ name: cleanText_(i && i.name), amount: cleanText_(i && i.amount), note: cleanText_(i && i.note) }))
    .filter(i => i.name)
}

// ─────────────────────────────────────────
//  生成の状態（作成中／完了／エラー）
//  生成には時間がかかり、スマホでは途中で通信が切れることがある（サーバー側の処理は続く）。
//  画面はこの状態を getCurrentPlan で見に来て、完了やエラーを知る。
// ─────────────────────────────────────────

const PLAN_GEN_STATUS_KEY = 'plan_gen_status'
const PLAN_GEN_STATUS_TTL_SEC = 3600

function setPlanGenStatus_(status) {
  CacheService.getScriptCache().put(PLAN_GEN_STATUS_KEY, JSON.stringify(status), PLAN_GEN_STATUS_TTL_SEC)
}

function getPlanGenStatus_() {
  return parseJsonSafe_(CacheService.getScriptCache().get(PLAN_GEN_STATUS_KEY), null)
}

// params: { start_meal, store_id, deals_memo, use_items[], lat, lon, start_date(任意・テスト用), request_id }
function generatePlan(params) {
  const requestId = String((params && params.request_id) || '')
  setPlanGenStatus_({ state: 'running', request_id: requestId, at: Date.now() })
  try {
    const result = generatePlanInner_(params)
    setPlanGenStatus_({ state: 'done', request_id: requestId, plan_id: result.plan ? result.plan.plan_id : '', at: Date.now() })
    return result
  } catch (ex) {
    setPlanGenStatus_({ state: 'error', request_id: requestId, message: ex.message, at: Date.now() })
    throw ex
  }
}

function generatePlanInner_(params) {
  const p = params || {}
  const startYmd = isValidYmd_(p.start_date) ? p.start_date : todayYmd_()
  const startMeal = p.start_meal === 'dinner' ? 'dinner' : 'lunch'
  const settings = getSettings_()

  // 1. 枠
  const holidays = getJapaneseHolidays_(startYmd, PLAN_DAYS + 1)
  const slots = buildPlanSlots_(startYmd, startMeal, settings, holidays)

  // 2. 材料集め
  const lat = p.lat !== undefined && p.lat !== null && p.lat !== '' ? p.lat : settings.default_lat
  const lon = p.lon !== undefined && p.lon !== null && p.lon !== '' ? p.lon : settings.default_lon
  const weather = getWeather(lat, lon, startYmd)
  const weatherByDate = {}
  weather.forEach(w => { weatherByDate[w.date] = w })

  const dislikes = getDislikedDishNames_()
  const allFavorites = readSheetObjs_(FAV_SHEET)
  const favById = {}
  allFavorites.forEach(f => { favById[f.fav_id] = f })
  const favorites = shuffle_(allFavorites.filter(f =>
    f.main && dislikes.indexOf(f.main) === -1 && ['main', 'side', 'soup'].indexOf(f.category || 'main') !== -1
  )).slice(0, PLAN_FAVORITES_LIMIT).map(compactFavorite_)

  const store = p.store_id ? getStores().find(s => s.store_id === p.store_id) : null
  const useItems = (Array.isArray(p.use_items) ? p.use_items : []).map(cleanText_).filter(Boolean)
  const dealsMemo = cleanText_(p.deals_memo)

  const prompt = buildPlanPrompt_({
    slots, weatherByDate, favorites, store, useItems, dealsMemo, dislikes,
    recentNames: recentDishNames_(2),
    styleTags: readSheetObjs_(TAG_SHEET).map(t => t.label).filter(Boolean),
  })

  // 3. 生成
  const result = callClaudeWithWebSearch_(prompt)
  const parsed = parseJsonFromText_(extractTextFromClaudeResponse_(result))
  const aiMeals = Array.isArray(parsed && parsed.meals) ? parsed.meals : []

  // 4. 検証して保存
  const now = new Date()
  const planId = Utilities.formatDate(now, PLAN_TZ, 'yyyyMMddHHmmss')
  const createdAt = Utilities.formatDate(now, PLAN_TZ, 'yyyy-MM-dd HH:mm:ss')

  const mealRows = []
  const dishRows = []
  const ingRows = []

  slots.forEach(slot => {
    if (slot.mode === 'bento_day') {
      mealRows.push({ plan_id: planId, date: slot.date, meal: slot.meal, mode: slot.mode, note: BENTO_DAY_NOTE })
      return
    }
    const ai = aiMeals.find(m => m && m.date === slot.date && m.meal === slot.meal)
    const aiDishes = ai && Array.isArray(ai.dishes) ? ai.dishes : []
    const seenKinds = {}
    let order = 0
    aiDishes.forEach(d => {
      const kind = DISH_KIND_ORDER.indexOf(d && d.kind) !== -1 ? d.kind : null
      if (!kind || seenKinds[kind]) return // 1枠につき各種類1品まで
      let source = ['mybook', 'web', 'ai'].indexOf(d.source) !== -1 ? d.source : 'ai'
      let name = cleanText_(d.name)
      let recipe = cleanText_(d.recipe)
      let ingredients = normalizeAiIngredients_(d.ingredients)
      let favId = ''
      let sourceUrl = ''

      const fav = source === 'mybook' && d.fav_id ? favById[d.fav_id] : null
      if (source === 'mybook' && fav) {
        // マイメニューブックの中身を正とする（分量だけ倍率で合わせる）
        const scale = Number(d.scale) > 0 ? Number(d.scale) : 1
        favId = fav.fav_id
        name = fav.main
        recipe = fav.recipe || recipe
        const saved = normalizeAiIngredients_(parseJsonSafe_(fav.ingredients_json, []))
        if (saved.length) ingredients = saved.map(i => ({ name: i.name, amount: scaleAmount_(i.amount, scale), note: i.note }))
        sourceUrl = fav.source_url || ''
      } else if (source === 'mybook') {
        source = 'ai' // fav_id が見つからない＝マイメニューの料理ではない
      }
      if (source === 'web') {
        sourceUrl = String(d.source_url || '').trim()
        if (!/^https?:\/\//i.test(sourceUrl)) { source = 'ai'; sourceUrl = '' }
      }
      if (!name || dislikes.indexOf(name) !== -1) return

      seenKinds[kind] = true
      const dishId = Utilities.getUuid()
      dishRows.push({
        plan_id: planId, date: slot.date, meal: slot.meal, dish_id: dishId, order: order++,
        kind, name, recipe, source, source_url: sourceUrl, fav_id: favId,
        include: kind === 'soup' ? 'false' : 'true', servings: slot.servings,
      })
      ingredients.forEach(i => ingRows.push({ plan_id: planId, dish_id: dishId, ingredient_name: i.name, amount: i.amount, note: i.note }))
    })
    let note = slot.mode === 'bento_source' ? BENTO_SOURCE_NOTE : ''
    if (!seenKinds.main) note = (note ? note + ' / ' : '') + 'AIが主菜を返しませんでした'
    mealRows.push({ plan_id: planId, date: slot.date, meal: slot.meal, mode: slot.mode, note })
  })

  if (!dishRows.length) throw new Error('AIから献立を受け取れませんでした。もう一度お試しください。')

  // シートへの保存だけをロックする（Claude の呼び出し中はほかの保存を止めない）
  withScriptLock_(() => savePlanRows_(planId, startYmd, startMeal, store, dealsMemo, useItems, weather, createdAt, mealRows, dishRows, ingRows))

  // 5. 返す
  return getCurrentPlan()
}

function savePlanRows_(planId, startYmd, startMeal, store, dealsMemo, useItems, weather, createdAt, mealRows, dishRows, ingRows) {
  // weather_json には天気の数値だけを残す（位置情報は保存しない）
  appendRow_(openOrCreateSheet_(PLAN_SHEET, PLAN_HDR), PLAN_HDR, {
    plan_id: planId, start_date: startYmd, start_meal: startMeal, store_id: store ? store.store_id : '',
    deals_memo: dealsMemo, use_items_json: JSON.stringify(useItems), weather_json: JSON.stringify(weather),
    created_at: createdAt,
  })
  appendRows_(openOrCreateSheet_(PLAN_MEAL_SHEET, PLAN_MEAL_HDR), PLAN_MEAL_HDR, mealRows)
  appendRows_(openOrCreateSheet_(PLAN_DISH_SHEET, PLAN_DISH_HDR), PLAN_DISH_HDR, dishRows)
  appendRows_(openOrCreateSheet_(PLAN_ING_SHEET, PLAN_ING_HDR), PLAN_ING_HDR, ingRows)
}

// ─────────────────────────────────────────
//  汁物のつくる／つくらない・マイメニューブックへの保存
// ─────────────────────────────────────────

function setDishInclude(dishId, include) {
  if (!dishId) return { error: 'dish_id is required' }
  const sheet = openOrCreateSheet_(PLAN_DISH_SHEET, PLAN_DISH_HDR)
  const row = findRowIndex_(sheet, PLAN_DISH_HDR, 'dish_id', dishId)
  if (row < 0) return { error: 'dish not found' }
  const value = include === true || String(include) === 'true'
  const kindIdx = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].indexOf('kind')
  const kind = cellToStr(sheet.getRange(row, kindIdx + 1).getValue())
  // 主菜・副菜は常に作る（汁物だけ切り替えられる）
  setRowFields_(sheet, PLAN_DISH_HDR, row, { include: kind === 'soup' ? String(value) : 'true' })
  return { saved: true }
}

function saveDishToMyBook(dishId) {
  if (!dishId) return { error: 'dish_id is required' }
  const dishSheet = openOrCreateSheet_(PLAN_DISH_SHEET, PLAN_DISH_HDR)
  const dish = sheetToObjs_(dishSheet).find(d => d.dish_id === dishId)
  if (!dish) return { error: 'dish not found' }

  const favSheet = openOrCreateSheet_(FAV_SHEET, FAV_HDR)
  const existing = sheetToObjs_(favSheet).find(f => f.main === dish.name)
  let favId
  if (existing) {
    favId = existing.fav_id
  } else {
    const ingredients = readSheetObjs_(PLAN_ING_SHEET)
      .filter(r => r.plan_id === dish.plan_id && r.dish_id === dishId)
      .map(r => ({ name: r.ingredient_name, amount: r.amount, note: r.note }))
    favId = Utilities.getUuid()
    appendRow_(favSheet, FAV_HDR, {
      fav_id: favId, main: dish.name, side: '', recipe: dish.recipe || '',
      ingredients_json: JSON.stringify(ingredients), created_at: nowStr_(),
      category: normalizeCandidateCategory_(dish.kind), source_url: dish.source_url || '',
    })
  }
  const row = findRowIndex_(dishSheet, PLAN_DISH_HDR, 'dish_id', dishId)
  if (row > 0) setRowFields_(dishSheet, PLAN_DISH_HDR, row, { fav_id: favId })
  return { fav_id: favId, favorites: readSheetObjs_(FAV_SHEET) }
}

// ─────────────────────────────────────────
//  買い物リスト（3日分まとめて・include=true の料理だけ）
// ─────────────────────────────────────────

// 「ブロッコリー 3本」→「ブロッコリー」
function useItemName_(item) {
  return normalizeIngredientName_(String(item || '').split(/[\s　]+/)[0])
}

function getPlanShoppingList(planId) {
  if (!planId) return { categories: [], home_items: [], checked: [] }
  const planRow = readSheetObjs_(PLAN_SHEET).find(p => p.plan_id === planId)
  const homeNames = (planRow ? parseJsonSafe_(planRow.use_items_json, []) : []).map(useItemName_).filter(Boolean)
  const includedIds = {}
  readSheetObjs_(PLAN_DISH_SHEET)
    .filter(d => d.plan_id === planId && d.include === 'true')
    .forEach(d => { includedIds[d.dish_id] = true })

  const itemMap = {}
  const itemOrder = []
  readSheetObjs_(PLAN_ING_SHEET)
    .filter(r => r.plan_id === planId && includedIds[r.dish_id])
    .forEach(r => {
      if (!itemMap[r.ingredient_name]) { itemMap[r.ingredient_name] = []; itemOrder.push(r.ingredient_name) }
      if (r.amount) itemMap[r.ingredient_name].push(r.amount)
    })

  const isHome = name => {
    const n = normalizeIngredientName_(name)
    return homeNames.some(h => n.indexOf(h) !== -1 || h.indexOf(n) !== -1)
  }
  const homeItems = []
  const byCategory = {}
  itemOrder.forEach(name => {
    const item = { ingredient_name: name, amount: sumAmounts_(itemMap[name]) }
    if (isHome(name)) { homeItems.push(item); return }
    const cat = categorizeIngredient_(name)
    ;(byCategory[cat] = byCategory[cat] || []).push(item)
  })
  const categories = INGREDIENT_CATEGORY_ORDER
    .filter(cat => byCategory[cat] && byCategory[cat].length)
    .map(cat => ({ category: cat, items: byCategory[cat] }))

  return { categories, home_items: homeItems, checked: getCheckedShoppingItems_(planId) }
}
