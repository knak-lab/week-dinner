// Open-Meteo の天気コード（WMO）を、画面表示用の短いラベルにする。絵文字は表示の装飾だけに使う。
export function weatherLabel(code) {
  const c = Number(code)
  if (code === null || code === undefined || Number.isNaN(c)) return ''
  if (c === 0) return '☀️ 晴れ'
  if (c <= 2) return '🌤 晴れ時々くもり'
  if (c === 3) return '☁️ くもり'
  if (c <= 48) return '🌫 霧'
  if (c <= 57) return '🌦 霧雨'
  if (c <= 67) return '🌧 雨'
  if (c <= 77) return '❄️ 雪'
  if (c <= 82) return '🌧 にわか雨'
  if (c <= 86) return '🌨 にわか雪'
  return '⛈ 雷雨'
}

export function formatTemps(w) {
  if (!w) return ''
  const parts = []
  if (w.temp_max !== null && w.temp_max !== undefined) parts.push(`${Math.round(w.temp_max)}℃`)
  if (w.temp_min !== null && w.temp_min !== undefined) parts.push(`${Math.round(w.temp_min)}℃`)
  const temps = parts.join(' / ')
  const hum = w.humidity !== null && w.humidity !== undefined ? ` 湿度${Math.round(w.humidity)}%` : ''
  return temps + hum
}
