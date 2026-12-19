import { useState } from 'react'

const MEAL_LABEL = { lunch: '昼', dinner: '夜' }
const KIND_LABEL = { main: '主菜', side: '副菜', soup: '汁物' }
const SOURCE_LABEL = { mybook: 'マイメニュー', web: 'Web', ai: 'AI' }

function DishItem({ dish, preference, savedToBook, onToggleInclude, onSaveToMyBook, onSetPreference }) {
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const isSoup = dish.kind === 'soup'
  const canSave = dish.source !== 'mybook'

  const handleSave = async () => {
    setSaving(true)
    try {
      await onSaveToMyBook(dish)
    } finally {
      setSaving(false)
    }
  }

  return (
    <li className={`plan-dish${isSoup && !dish.include ? ' plan-dish--off' : ''}`}>
      <div className="plan-dish__row">
        <span className="plan-dish__kind">{KIND_LABEL[dish.kind] || ''}</span>
        <button type="button" className="plan-dish__name" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {dish.name}
        </button>
        <span className={`source-chip source-chip--${dish.source}`}>{SOURCE_LABEL[dish.source] || dish.source}</span>
      </div>

      {isSoup && (
        <label className="plan-dish__include">
          <input type="checkbox" checked={Boolean(dish.include)} onChange={(e) => onToggleInclude(dish, e.target.checked)} />
          つくる（買い物リストに入れる）
        </label>
      )}

      {open && (
        <div className="plan-dish__detail">
          {dish.servings > 0 && <p className="plan-dish__servings">材料は{dish.servings}人分</p>}
          {dish.ingredients && dish.ingredients.length > 0 && (
            <ul className="recipe-modal__ingredient-list">
              {dish.ingredients.map((ing, idx) => (
                <li key={idx}>
                  <span>
                    {ing.name}
                    {ing.note && <span className="recipe-modal__ingredient-note">（{ing.note}）</span>}
                  </span>
                  <span className="recipe-modal__ingredient-amount">{ing.amount}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="recipe-modal__body">{dish.recipe || 'レシピがありません。'}</div>
          {dish.source_url && (
            <a className="plan-dish__link" href={dish.source_url} target="_blank" rel="noopener noreferrer">
              出典のレシピを開く ↗
            </a>
          )}
        </div>
      )}

      <div className="plan-dish__actions">
        <button
          type="button"
          className={`pref-btn${preference === 'like' ? ' pref-btn--active' : ''}`}
          onClick={() => onSetPreference(dish, 'like')}
          aria-label="好き"
        >👍</button>
        <button
          type="button"
          className={`pref-btn${preference === 'dislike' ? ' pref-btn--active' : ''}`}
          onClick={() => onSetPreference(dish, 'dislike')}
          aria-label="苦手"
        >👎</button>
        {canSave && (
          savedToBook
            ? <span className="plan-dish__saved">マイメニューに保存済み</span>
            : (
              <button type="button" className="plan-dish__save" onClick={handleSave} disabled={saving}>
                {saving ? '保存中…' : 'マイメニューブックに保存'}
              </button>
            )
        )}
      </div>
    </li>
  )
}

export default function MealCard({ meal, dishes, preferenceOf, isSaved, onToggleInclude, onSaveToMyBook, onSetPreference }) {
  if (meal.mode === 'bento_day') {
    return (
      <div className="meal-card meal-card--bento-day">
        <div className="meal-card__header">
          <span className="meal-card__label">{MEAL_LABEL[meal.meal]}</span>
        </div>
        <p className="meal-card__bento-day">🍱 {meal.note || 'お弁当（前日の夕食から）'}</p>
      </div>
    )
  }

  const notes = (meal.note || '').split(' / ').filter((n) => n && n !== '翌日のお弁当分を含む')

  return (
    <div className="meal-card">
      <div className="meal-card__header">
        <span className="meal-card__label">{MEAL_LABEL[meal.meal]}</span>
        {meal.mode === 'bento_source' && <span className="bento-badge">🍱 翌日のお弁当分を含む</span>}
      </div>
      {notes.map((n) => <p key={n} className="meal-card__note">{n}</p>)}
      <ul className="plan-dish-list">
        {dishes.map((dish) => (
          <DishItem
            key={dish.dish_id}
            dish={dish}
            preference={preferenceOf(dish.name)}
            savedToBook={isSaved(dish)}
            onToggleInclude={onToggleInclude}
            onSaveToMyBook={onSaveToMyBook}
            onSetPreference={onSetPreference}
          />
        ))}
      </ul>
    </div>
  )
}
