const pad = (n) => String(n).padStart(2, '0')

export function formatDate(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function mondayOf(date) {
  const d = new Date(date)
  const day = d.getDay() // 0=日 ... 6=土
  const diff = day === 0 ? -6 : 1 - day
  d.setDate(d.getDate() + diff)
  return d
}

export function shiftWeekId(weekId, weeks) {
  const [y, m, d] = weekId.split('-').map(Number)
  const base = new Date(y, m - 1, d)
  base.setDate(base.getDate() + weeks * 7)
  return formatDate(mondayOf(base))
}

export function currentWeekId() {
  return formatDate(mondayOf(new Date()))
}

// ── 3日間プラン ──

const WEEKDAY_JA = ['日', '月', '火', '水', '木', '金', '土']

function parseYmd(ymd) {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(y, m - 1, d)
}

// 開始日から3日分の 'yyyy-MM-dd'
export function planDates(startDate, days = 3) {
  const base = parseYmd(startDate)
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(base)
    d.setDate(d.getDate() + i)
    return formatDate(d)
  })
}

export function todayYmd() {
  return formatDate(new Date())
}

// '2026-12-24' → '12/24(木)'
export function formatMonthDayWeek(ymd) {
  const d = parseYmd(ymd)
  return `${d.getMonth() + 1}/${d.getDate()}(${WEEKDAY_JA[d.getDay()]})`
}

// 14時より前なら昼から、それ以降は夜から
export function defaultStartMeal(now = new Date()) {
  return now.getHours() < 14 ? 'lunch' : 'dinner'
}
