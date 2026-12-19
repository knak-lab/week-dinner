import { useEffect, useRef, useState } from 'react'
import { gasApi } from '../utils/gasApi'
import { defaultStartMeal, formatMonthDayWeek, todayYmd } from '../utils/weekUtils'
import { weatherLabel, formatTemps } from '../utils/weather'

const STEPS = 3
// 使いたい食材の候補から外すもの（調味料カテゴリに入らないが、買い物の対象ではないもの）
const EXCLUDED_ITEM_NAMES = ['水', 'お湯', '湯', '氷']

// 前回の買い物リストから、使いたい食材の候補を作る（調味料と水は除く）
function candidateItems_(categories) {
  const seen = new Set()
  const out = []
  ;(categories || []).forEach((c) => {
    if (c.category === '調味料') return
    c.items.forEach((item) => {
      const name = String(item.ingredient_name || '').trim()
      if (!name || EXCLUDED_ITEM_NAMES.includes(name) || seen.has(name)) return
      seen.add(name)
      out.push({ name, category: c.category })
    })
  })
  return out
}

// 端末の位置情報。拒否・失敗・非対応のときは null を返す（呼び出し側で既定の場所にする）
function getCurrentPosition_() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) { resolve(null); return }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({
        lat: Math.round(pos.coords.latitude * 1000) / 1000,
        lon: Math.round(pos.coords.longitude * 1000) / 1000,
      }),
      () => resolve(null),
      { timeout: 8000, maximumAge: 30 * 60 * 1000 },
    )
  })
}

export default function PlanWizard({ stores, prevShoppingCategories, prevShoppingLoading, settings, onClose, onSubmit }) {
  const [step, setStep] = useState(1)
  const [storeId, setStoreId] = useState('')
  const [dealsMemo, setDealsMemo] = useState('')
  const [selectedItems, setSelectedItems] = useState(() => new Set())
  const [extraItems, setExtraItems] = useState([])
  const [extraInput, setExtraInput] = useState('')
  const [startMeal, setStartMeal] = useState(defaultStartMeal)
  const [location, setLocation] = useState(null) // { lat, lon, label, isDefault }
  const [weather, setWeather] = useState(null)
  const [weatherState, setWeatherState] = useState('idle') // idle | loading | done | error
  const weatherStartedRef = useRef(false)
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    if (step !== 3 || weatherStartedRef.current) return
    weatherStartedRef.current = true
    ;(async () => {
      setWeatherState('loading')
      const pos = await getCurrentPosition_()
      const loc = pos
        ? { ...pos, label: '現在地', isDefault: false }
        : { lat: settings.default_lat, lon: settings.default_lon, label: settings.default_place_label || '既定の場所', isDefault: true }
      if (!mountedRef.current) return
      setLocation(loc)
      try {
        const res = await gasApi.getWeather(loc.lat, loc.lon, todayYmd())
        if (!mountedRef.current) return
        setWeather(res.daily || [])
        setWeatherState('done')
      } catch (e) {
        if (!mountedRef.current) return
        setWeather([])
        setWeatherState('error')
      }
    })()
  }, [step, settings])

  const candidates = candidateItems_(prevShoppingCategories)

  const toggleItem = (name) => {
    setSelectedItems((prev) => {
      const next = new Set(prev)
      next.has(name) ? next.delete(name) : next.add(name)
      return next
    })
  }

  const addExtra = (e) => {
    e.preventDefault()
    const v = extraInput.trim()
    if (!v) return
    setExtraItems((prev) => (prev.includes(v) ? prev : [...prev, v]))
    setExtraInput('')
  }

  const submit = () => {
    const useItems = [
      ...candidates.filter((c) => selectedItems.has(c.name)).map((c) => c.name),
      ...extraItems.filter((v) => !selectedItems.has(v)),
    ]
    onSubmit({
      startMeal,
      storeId,
      dealsMemo: dealsMemo.trim(),
      useItems,
      lat: location ? location.lat : '',
      lon: location ? location.lon : '',
    })
  }

  return (
    <div className="recipe-modal-backdrop" onClick={onClose}>
      <div className="recipe-modal wizard" onClick={(e) => e.stopPropagation()}>
        <div className="recipe-modal__header">
          <h3 className="recipe-modal__title">新しい3日間をつくる（{step}/{STEPS}）</h3>
          <button className="recipe-modal__close" onClick={onClose} aria-label="閉じる">×</button>
        </div>

        {step === 1 && (
          <div className="wizard__step">
            <h4 className="wizard__question">どのスーパーに行く？</h4>
            <div className="wizard__choices">
              {stores.map((s) => (
                <button
                  key={s.store_id}
                  type="button"
                  className={`wizard__choice${storeId === s.store_id ? ' wizard__choice--active' : ''}`}
                  onClick={() => setStoreId(s.store_id)}
                >
                  {s.name}
                  <span className="wizard__choice-sub">{s.type === 'bulk' ? 'まとめ買い' : '普段使い'}</span>
                </button>
              ))}
              <button
                type="button"
                className={`wizard__choice${storeId === '' ? ' wizard__choice--active' : ''}`}
                onClick={() => setStoreId('')}
              >
                決めていない
              </button>
            </div>
            {stores.length === 0 && <p className="wizard__hint">スーパーは「設定」で登録できます。</p>}
            <label className="manual-form__label" htmlFor="deals-memo">今回のお得品メモ（任意）</label>
            <textarea
              id="deals-memo"
              className="wizard__textarea"
              value={dealsMemo}
              onChange={(e) => setDealsMemo(e.target.value)}
              placeholder="例：鶏むね 特売、白菜 1/4 98円"
              rows={3}
            />
          </div>
        )}

        {step === 2 && (
          <div className="wizard__step">
            <h4 className="wizard__question">使いたい食材は？</h4>
            <p className="wizard__hint">前回の買い物リストから、残っているものを選んでください（調味料は除いています）。</p>
            {prevShoppingLoading && candidates.length === 0 ? (
              <p className="wizard__hint">前回の買い物リストを読み込み中…</p>
            ) : candidates.length === 0 ? (
              <p className="wizard__hint">前回の買い物リストがありません。下から自由に追加できます。</p>
            ) : (
              <ul className="wizard__stock">
                {candidates.map((c) => (
                  <li key={c.name}>
                    <label className="wizard__stock-item">
                      <input type="checkbox" checked={selectedItems.has(c.name)} onChange={() => toggleItem(c.name)} />
                      <span>{c.name}</span>
                      <span className="wizard__choice-sub">{c.category}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <form className="tag-form" onSubmit={addExtra}>
              <input
                value={extraInput}
                onChange={(e) => setExtraInput(e.target.value)}
                placeholder="例：ブロッコリー 3本"
              />
              <button type="submit">追加</button>
            </form>
            {extraItems.length > 0 && (
              <div className="tag-list">
                {extraItems.map((v) => (
                  <span key={v} className="tag-chip">
                    {v}
                    <button
                      type="button"
                      className="tag-chip__remove"
                      onClick={() => setExtraItems((prev) => prev.filter((x) => x !== v))}
                      aria-label={`${v}を外す`}
                    >×</button>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {step === 3 && (
          <div className="wizard__step">
            <h4 className="wizard__question">いつから？</h4>
            <div className="wizard__choices wizard__choices--row">
              <button
                type="button"
                className={`wizard__choice${startMeal === 'lunch' ? ' wizard__choice--active' : ''}`}
                onClick={() => setStartMeal('lunch')}
              >今日の昼から</button>
              <button
                type="button"
                className={`wizard__choice${startMeal === 'dinner' ? ' wizard__choice--active' : ''}`}
                onClick={() => setStartMeal('dinner')}
              >今日の夜から</button>
            </div>

            <h4 className="wizard__question">3日間の天気</h4>
            {weatherState === 'loading' && <p className="wizard__hint">天気を取得中…</p>}
            {location && (
              <p className="wizard__hint">
                {location.isDefault ? `位置情報が使えないため「${location.label}」の天気です` : '現在地の天気です'}
              </p>
            )}
            {weatherState === 'error' && <p className="wizard__hint">天気を取得できませんでした（天気なしで作成します）</p>}
            {weather && weather.length > 0 && (
              <ul className="wizard__weather">
                {weather.map((w) => (
                  <li key={w.date}>
                    <span className="wizard__weather-date">{formatMonthDayWeek(w.date)}</span>
                    <span>{weatherLabel(w.weather_code)}</span>
                    <span className="wizard__choice-sub">{formatTemps(w)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="wizard__nav">
          {step > 1
            ? <button type="button" className="wizard__back" onClick={() => setStep(step - 1)}>戻る</button>
            : <span />}
          {step < STEPS
            ? <button type="button" className="wizard__next" onClick={() => setStep(step + 1)}>次へ</button>
            : (
              <button type="button" className="wizard__next" onClick={submit} disabled={weatherState === 'loading'}>
                作成
              </button>
            )}
        </div>
      </div>
    </div>
  )
}
