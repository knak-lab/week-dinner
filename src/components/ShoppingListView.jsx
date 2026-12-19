import { useState, useMemo } from 'react'

const STOCK_CATEGORY_ORDER = ['肉', '野菜', '調味料', 'その他']

export const SHOPPING_GROUP_LABEL = 'all'

export default function ShoppingListView({
  categories, homeItems, checkedItems, loading, stock, stockLoading,
  onCheckItem, onAddStock, onQuantityChange, onQuantityCommit, onRemoveStock, onRegenerate,
}) {
  const [newName, setNewName] = useState('')
  const [newQty, setNewQty] = useState('')
  // 閉じているカテゴリのキーだけを持つ（3日分なので既定では開いておく）
  const [closedCategories, setClosedCategories] = useState(() => new Set())
  const [openStockCategories, setOpenStockCategories] = useState(() => new Set())

  const toggleInSet = (setter) => (key) => {
    setter((prev) => {
      const next = new Set(prev)
      next.has(key) ? next.delete(key) : next.add(key)
      return next
    })
  }

  const toggleCategory = toggleInSet(setClosedCategories)
  const toggleStockCategory = toggleInSet(setOpenStockCategories)

  const submitAdd = (e) => {
    e.preventDefault()
    const name = newName.trim()
    if (!name) return
    onAddStock(name, newQty.trim())
    setNewName('')
    setNewQty('')
  }

  const stockByCategory = useMemo(() => {
    return STOCK_CATEGORY_ORDER
      .map((category) => ({ category, items: stock.filter((item) => item.category === category) }))
      .filter((g) => g.items.length > 0)
  }, [stock])

  const renderItem = (item) => {
    const key = `${SHOPPING_GROUP_LABEL}__${item.ingredient_name}`
    const isChecked = checkedItems.has(key)
    return (
      <li key={key} className={isChecked ? 'shopping-item--checked' : ''}>
        <label className="shopping-item__label">
          <input type="checkbox" checked={isChecked} onChange={() => onCheckItem(item)} />
          <span className="shopping-item__name">{item.ingredient_name}</span>
        </label>
        <span className="shopping-item__amount">{item.amount}</span>
      </li>
    )
  }

  const isEmpty = categories.length === 0 && homeItems.length === 0

  return (
    <div className="shopping-view">
      <section>
        <div className="shopping-list-header">
          <h3 className="section-title">買い物リスト（3日分）</h3>
          <button className="regenerate-btn" onClick={onRegenerate} disabled={loading}>
            買い物リストを再作成
          </button>
        </div>
        {loading ? (
          <p className="empty-msg">読み込み中…</p>
        ) : isEmpty ? (
          <p className="empty-msg">買い物リストはまだありません。3日間のプランを作ると自動で作られます。</p>
        ) : (
          <div className="shopping-groups">
            {categories.map((c) => {
              const catOpen = !closedCategories.has(c.category)
              return (
                <div key={c.category} className="shopping-category">
                  <button
                    type="button"
                    className="shopping-category__header"
                    onClick={() => toggleCategory(c.category)}
                    aria-expanded={catOpen}
                  >
                    <span className={`shopping-caret ${catOpen ? 'shopping-caret--open' : ''}`}>▸</span>
                    <h5 className="shopping-category__label">{c.category}</h5>
                  </button>
                  {catOpen && <ul className="shopping-group__items">{c.items.map(renderItem)}</ul>}
                </div>
              )
            })}
            {homeItems.length > 0 && (
              <div className="shopping-category shopping-category--home">
                <h5 className="shopping-category__label">🏠 家にあるもの（使いたい食材）</h5>
                <ul className="shopping-group__items shopping-home-items">
                  {homeItems.map((item) => (
                    <li key={item.ingredient_name}>
                      <span className="shopping-item__name">{item.ingredient_name}</span>
                      <span className="shopping-item__amount">{item.amount}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>

      <section>
        <h3 className="section-title">手持ちの食材</h3>
        <form onSubmit={submitAdd} className="stock-form">
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="食材名"
            className="stock-form__name"
          />
          <input
            value={newQty}
            onChange={(e) => setNewQty(e.target.value)}
            placeholder="数量（任意）"
            className="stock-form__qty"
          />
          <button type="submit">追加</button>
        </form>

        {stockLoading ? (
          <p className="empty-msg">読み込み中…</p>
        ) : stock.length === 0 ? (
          <p className="empty-msg">手持ちの食材はまだありません。</p>
        ) : (
          <div className="stock-groups">
            {stockByCategory.map((g) => {
              const catOpen = openStockCategories.has(g.category)
              return (
                <div key={g.category} className="stock-category">
                  <button
                    type="button"
                    className="shopping-category__header"
                    onClick={() => toggleStockCategory(g.category)}
                    aria-expanded={catOpen}
                  >
                    <span className={`shopping-caret ${catOpen ? 'shopping-caret--open' : ''}`}>▸</span>
                    <h5 className="shopping-category__label">{g.category}</h5>
                  </button>
                  {catOpen && (
                    <ul className="stock-list">
                      {g.items.map((item) => (
                        <li key={item.id} className="stock-item">
                          <label className="stock-item__label">
                            <input type="checkbox" onChange={() => onRemoveStock(item.id)} />
                            <span className="stock-item__name">{item.name}</span>
                          </label>
                          <input
                            className="stock-item__qty"
                            value={item.quantity}
                            onChange={(e) => onQuantityChange(item.id, e.target.value)}
                            onBlur={(e) => onQuantityCommit(item.id, e.target.value)}
                            placeholder="数量"
                          />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
