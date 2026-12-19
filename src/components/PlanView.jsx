import { useMemo } from 'react'
import MealCard from './MealCard'
import { formatMonthDayWeek } from '../utils/weekUtils'
import { weatherLabel, formatTemps } from '../utils/weather'

export default function PlanView({
  plan, meals, dishes, stores, favorites, preferences, loading,
  onOpenWizard, onToggleInclude, onSaveToMyBook, onSetPreference,
}) {
  const days = useMemo(() => {
    const byDate = {}
    meals.forEach((m) => { (byDate[m.date] = byDate[m.date] || []).push(m) })
    return Object.keys(byDate).sort().map((date) => ({ date, meals: byDate[date] }))
  }, [meals])

  const dishesByMeal = useMemo(() => {
    const map = {}
    dishes.forEach((d) => { (map[`${d.date}_${d.meal}`] = map[`${d.date}_${d.meal}`] || []).push(d) })
    return map
  }, [dishes])

  const weatherByDate = useMemo(() => {
    const map = {}
    ;((plan && plan.weather) || []).forEach((w) => { map[w.date] = w })
    return map
  }, [plan])

  const prefMap = useMemo(() => {
    const map = {}
    preferences.forEach((p) => { map[p.dish_name] = p.preference })
    return map
  }, [preferences])

  const favNames = useMemo(() => new Set(favorites.map((f) => f.main)), [favorites])
  const favIds = useMemo(() => new Set(favorites.map((f) => f.fav_id)), [favorites])

  const isSaved = (dish) => (dish.fav_id && favIds.has(dish.fav_id)) || favNames.has(dish.name)
  const store = plan && stores.find((s) => s.store_id === plan.store_id)

  return (
    <div className="plan-view">
      <button className="generate-btn" onClick={onOpenWizard} disabled={loading}>
        新しい3日間をつくる
      </button>

      {!plan && !loading && (
        <p className="empty-msg">まだプランがありません。「新しい3日間をつくる」を押してください。</p>
      )}

      {plan && (
        <>
          <div className="plan-summary">
            <p className="plan-summary__range">
              {days.length > 0 && `${formatMonthDayWeek(days[0].date)} 〜 ${formatMonthDayWeek(days[days.length - 1].date)}`}
            </p>
            <p className="plan-summary__meta">
              {store ? `🛒 ${store.name}` : '🛒 スーパー未定'}
              {plan.deals_memo && ` ／ お得品：${plan.deals_memo}`}
            </p>
            {plan.use_items && plan.use_items.length > 0 && (
              <p className="plan-summary__meta">使いたい食材：{plan.use_items.join('、')}</p>
            )}
          </div>

          <div className="plan-days">
            {days.map((day) => {
              const w = weatherByDate[day.date]
              return (
                <section key={day.date} className="plan-day">
                  <div className="plan-day__header">
                    <h3 className="plan-day__date">{formatMonthDayWeek(day.date)}</h3>
                    {w && (
                      <span className="plan-day__weather">
                        {weatherLabel(w.weather_code)} {formatTemps(w)}
                      </span>
                    )}
                  </div>
                  {day.meals.map((m) => (
                    <MealCard
                      key={`${m.date}_${m.meal}`}
                      meal={m}
                      dishes={dishesByMeal[`${m.date}_${m.meal}`] || []}
                      preferenceOf={(name) => prefMap[name]}
                      isSaved={isSaved}
                      onToggleInclude={onToggleInclude}
                      onSaveToMyBook={onSaveToMyBook}
                      onSetPreference={onSetPreference}
                    />
                  ))}
                </section>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
