import { useEffect, useState, useCallback, useRef } from 'react'
import { gasApi, isGasReady } from './utils/gasApi'
import { readCache, writeCache } from './utils/localCache'
import PlanView from './components/PlanView'
import PlanWizard from './components/PlanWizard'
import ShoppingListView, { SHOPPING_GROUP_LABEL } from './components/ShoppingListView'
import SettingsView from './components/SettingsView'
import CandidatesView from './components/CandidatesView'
import LoadingOverlay from './components/LoadingOverlay'

const REVEAL_DURATION_MS = 2500
// 生成中に通信が切れたとき、サーバーで作り終わるのを待つ間隔と上限（GASの実行上限は6分）
const GEN_POLL_INTERVAL_MS = 8000
const GEN_POLL_TIMEOUT_MS = 7 * 60 * 1000

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function newRequestId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

// 週単位の献立（WeekPlanView / getWeek / generateWeek）は画面から外した。GAS の関数とシートは残してある。

const DEFAULT_SETTINGS = {
  household_size: 2, bento_count: 1, bento_skip_newyear: true,
  default_lat: 35.6812, default_lon: 139.7671, default_place_label: '東京駅周辺',
}

const EMPTY_DATA = {
  plan: null, meals: [], dishes: [],
  favorites: [], preferences: [], styleTags: [], stock: [], settings: DEFAULT_SETTINGS, stores: [],
}

const CURRENT_CACHE_KEY = 'plan:current'
const shoppingCacheKey = (planId) => `planShopping:${planId}`
const EMPTY_SHOPPING = { categories: [], home_items: [] }

// GASのレスポンスからアプリが使うフィールドだけを取り出す（ok等のメタをキャッシュに残さない）
function pickCurrent(res) {
  return {
    plan:        res.plan || null,
    meals:       res.meals || [],
    dishes:      res.dishes || [],
    favorites:   res.favorites || [],
    preferences: res.preferences || [],
    styleTags:   res.styleTags || [],
    stock:       res.stock || [],
    settings:    { ...DEFAULT_SETTINGS, ...(res.settings || {}) },
    stores:      res.stores || [],
  }
}

const TABS = [
  { id: 'plan', label: '献立' },
  { id: 'shopping', label: '買い物' },
  { id: 'candidates', label: 'マイメニュー' },
  { id: 'settings', label: '設定' },
]

export default function App() {
  const [tab, setTab] = useState('plan')
  // 初回描画は前回のキャッシュから。ネットワークを待たずに画面が出る。
  const [data, setData] = useState(() => ({ ...EMPTY_DATA, ...(readCache(CURRENT_CACHE_KEY) || {}) }))
  const [shopping, setShopping] = useState(EMPTY_SHOPPING)
  const [checkedShoppingItems, setCheckedShoppingItems] = useState(new Set())
  const [loadedShoppingPlanId, setLoadedShoppingPlanId] = useState(null)
  const [loading, setLoading] = useState(false)
  const [shoppingLoading, setShoppingLoading] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [showReveal, setShowReveal] = useState(false)
  const [wizardOpen, setWizardOpen] = useState(false)
  const [error, setError] = useState('')

  const planId = data.plan ? data.plan.plan_id : null
  const planIdRef = useRef(planId)
  planIdRef.current = planId

  // 楽観更新もレスポンス反映も、キャッシュへ書き戻して次回起動時に最新が出るようにする
  const updateData = useCallback((updater) => {
    setData((prev) => {
      const next = updater(prev)
      writeCache(CURRENT_CACHE_KEY, next)
      return next
    })
  }, [])

  const loadCurrent = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await gasApi.getCurrentPlan()
      updateData(() => pickCurrent(res))
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [updateData])

  const loadShoppingList = useCallback(async (id) => {
    if (!id) return
    const cached = readCache(shoppingCacheKey(id))
    if (cached) {
      setShopping({ categories: cached.categories || [], home_items: cached.home_items || [] })
      setCheckedShoppingItems(new Set(cached.checked || []))
    }
    setShoppingLoading(true)
    try {
      const res = await gasApi.getPlanShoppingList(id)
      if (planIdRef.current !== id) return
      const next = { categories: res.categories || [], home_items: res.home_items || [] }
      const checked = res.checked || []
      setShopping(next)
      setCheckedShoppingItems(new Set(checked))
      setLoadedShoppingPlanId(id)
      writeCache(shoppingCacheKey(id), { ...next, checked })
    } catch (e) {
      setError(e.message)
    } finally {
      setShoppingLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!isGasReady()) return
    loadCurrent()
  }, [loadCurrent])

  useEffect(() => {
    if (!isGasReady() || tab !== 'shopping' || !planId) return
    if (loadedShoppingPlanId === planId) return
    loadShoppingList(planId)
  }, [tab, planId, loadedShoppingPlanId, loadShoppingList])

  // ── 3日間プラン ──

  // 使いたい食材の候補に前回（＝今の）プランの買い物リストを使うので、開くときに読み込んでおく
  const handleOpenWizard = () => {
    setWizardOpen(true)
    if (planId && loadedShoppingPlanId !== planId) loadShoppingList(planId)
  }

  // 生成のリクエストが途中で切れても、サーバー側の処理は続いている。
  // 生成の状態（gen_status）を見に行き、同じ request_id の完了・エラーを待つ。
  const waitForGeneratedPlan = async (requestId) => {
    const deadline = Date.now() + GEN_POLL_TIMEOUT_MS
    while (Date.now() < deadline) {
      await sleep(GEN_POLL_INTERVAL_MS)
      let res
      try {
        res = await gasApi.getCurrentPlan()
      } catch (e) {
        continue // 電波が戻るまで待つ
      }
      const st = res.gen_status
      if (!st || st.request_id !== requestId) continue
      if (st.state === 'done') return res
      if (st.state === 'error') throw new Error(st.message || '献立を作れませんでした')
    }
    throw new Error('献立の作成に時間がかかっています。しばらくしてからアプリを開き直してください。')
  }

  const handleGeneratePlan = async (params) => {
    setWizardOpen(false)
    setGenerating(true)
    setError('')
    const requestId = newRequestId()
    try {
      let res
      try {
        res = await gasApi.generatePlan({ ...params, requestId })
      } catch (e) {
        if (!e.network) throw e
        res = await waitForGeneratedPlan(requestId)
      }
      updateData(() => pickCurrent(res))
      setShopping(EMPTY_SHOPPING)
      setCheckedShoppingItems(new Set())
      setLoadedShoppingPlanId(null)
      setGenerating(false)
      setShowReveal(true)
      setTimeout(() => setShowReveal(false), REVEAL_DURATION_MS)
    } catch (e) {
      setError(e.message)
      setGenerating(false)
    }
  }

  const handleToggleInclude = async (dish, include) => {
    updateData((prev) => ({
      ...prev,
      dishes: prev.dishes.map((d) => (d.dish_id === dish.dish_id ? { ...d, include } : d)),
    }))
    setLoadedShoppingPlanId(null)
    try {
      await gasApi.setDishInclude(dish.dish_id, include)
    } catch (e) {
      setError(e.message)
    }
  }

  const handleSaveToMyBook = async (dish) => {
    try {
      const res = await gasApi.saveDishToMyBook(dish.dish_id)
      updateData((prev) => ({
        ...prev,
        favorites: res.favorites || prev.favorites,
        dishes: prev.dishes.map((d) => (d.dish_id === dish.dish_id ? { ...d, fav_id: res.fav_id } : d)),
      }))
    } catch (e) {
      setError(e.message)
    }
  }

  const handleSetPreference = async (dish, preference) => {
    const ingredients = (dish.ingredients || []).map((ing) => ({ name: ing.name, amount: ing.amount }))
    updateData((prev) => ({
      ...prev,
      preferences: [...prev.preferences.filter((p) => p.dish_name !== dish.name), { dish_name: dish.name, preference }],
    }))
    try {
      // 既存の setPreference をそのまま使う（week_id に plan_id、day_label に「日付 昼夜」を入れる）
      const res = await gasApi.setPreference(
        dish.name, preference, planId, `${dish.date} ${dish.meal}`, dish.dish_id, dish.kind, dish.recipe, ingredients,
      )
      updateData((prev) => ({ ...prev, favorites: res.favorites || prev.favorites }))
    } catch (e) {
      setError(e.message)
    }
  }

  // ── 買い物リスト・手持ちの食材 ──

  const setStock = (ingredients) => updateData((prev) => ({ ...prev, stock: ingredients }))

  const handleAddStock = async (name, quantity) => {
    try {
      const res = await gasApi.addStockIngredient(name, quantity)
      setStock(res.ingredients || [])
    } catch (e) {
      setError(e.message)
    }
  }

  const handleSubtractStock = async (name, quantity) => {
    try {
      const res = await gasApi.subtractStockIngredient(name, quantity)
      setStock(res.ingredients || [])
    } catch (e) {
      setError(e.message)
    }
  }

  const handleCheckShoppingItem = (item) => {
    if (!planId) return
    const key = `${SHOPPING_GROUP_LABEL}__${item.ingredient_name}`
    const wasChecked = checkedShoppingItems.has(key)
    if (wasChecked) {
      setCheckedShoppingItems((prev) => {
        const next = new Set(prev)
        next.delete(key)
        return next
      })
      handleSubtractStock(item.ingredient_name, item.amount)
      gasApi.uncheckShoppingItem(planId, SHOPPING_GROUP_LABEL, item.ingredient_name).catch((e) => setError(e.message))
    } else {
      setCheckedShoppingItems((prev) => new Set(prev).add(key))
      handleAddStock(item.ingredient_name, item.amount)
      gasApi.checkShoppingItem(planId, SHOPPING_GROUP_LABEL, item.ingredient_name).catch((e) => setError(e.message))
    }
  }

  const handleStockQuantityChange = (id, quantity) => {
    updateData((prev) => ({ ...prev, stock: prev.stock.map((i) => (i.id === id ? { ...i, quantity } : i)) }))
  }

  const handleStockQuantityCommit = async (id, quantity) => {
    try {
      await gasApi.updateStockIngredientQuantity(id, quantity)
    } catch (e) {
      setError(e.message)
    }
  }

  const handleRemoveStock = async (id) => {
    updateData((prev) => ({ ...prev, stock: prev.stock.filter((i) => i.id !== id) }))
    try {
      await gasApi.removeStockIngredient(id)
    } catch (e) {
      setError(e.message)
    }
  }

  // ── 設定 ──

  const handleUpdateSettings = async (values) => {
    updateData((prev) => ({ ...prev, settings: { ...prev.settings, ...values } }))
    try {
      const res = await gasApi.updateSettings(values)
      if (res.settings) updateData((prev) => ({ ...prev, settings: { ...DEFAULT_SETTINGS, ...res.settings } }))
    } catch (e) {
      setError(e.message)
    }
  }

  const runStoreAction = async (fn) => {
    try {
      const res = await fn()
      updateData((prev) => ({ ...prev, stores: res.stores || prev.stores }))
    } catch (e) {
      setError(e.message)
    }
  }

  const handleAddStore = (store) => runStoreAction(() => gasApi.addStore(store))
  const handleUpdateStore = (storeId, store) => runStoreAction(() => gasApi.updateStore(storeId, store))
  const handleRemoveStore = (storeId) => runStoreAction(() => gasApi.removeStore(storeId))

  const handleAddTag = async (label) => {
    try {
      await gasApi.addTag(label)
      loadCurrent()
    } catch (e) {
      setError(e.message)
    }
  }

  const handleRemoveTag = async (tagId) => {
    try {
      await gasApi.removeTag(tagId)
      loadCurrent()
    } catch (e) {
      setError(e.message)
    }
  }

  // ── マイメニューブック ──

  const handleExtractDishFromImage = async (images) => {
    try {
      return await gasApi.extractDishFromImage(images)
    } catch (e) {
      setError(e.message)
      throw e
    }
  }

  const handleExtractDishFromText = async (text) => {
    try {
      return await gasApi.extractDishFromText(text)
    } catch (e) {
      setError(e.message)
      throw e
    }
  }

  const runFavoriteAction = async (fn, rethrow = true) => {
    try {
      const res = await fn()
      updateData((prev) => ({ ...prev, favorites: res.favorites || prev.favorites }))
    } catch (e) {
      setError(e.message)
      if (rethrow) throw e
    }
  }

  const handleAddCandidate = (main, recipe, ingredients, category, thumbnail) =>
    runFavoriteAction(() => gasApi.addCandidate(main, recipe, ingredients, category, thumbnail))

  const handleUpdateCandidate = (favId, main, recipe, ingredients, category, thumbnail, removeImage) =>
    runFavoriteAction(() => gasApi.updateCandidate(favId, main, recipe, ingredients, category, thumbnail, removeImage))

  const handleRemoveCandidate = (favId) => runFavoriteAction(() => gasApi.removeCandidate(favId), false)

  // キャッシュ済みの内容が既に出ているときは全画面オーバーレイで隠さず、控えめな「更新中」表示にする
  const hasContent = Boolean(data.plan) || data.favorites.length > 0
  const blockingLoad = loading && !hasContent
  const hasShopping = shopping.categories.length > 0 || shopping.home_items.length > 0
  const refreshing = (loading && hasContent) || (shoppingLoading && hasShopping)

  const overlayPhase = showReveal ? 'reveal' : generating ? 'generating' : blockingLoad ? 'loading' : null

  return (
    <div className="app">
      <LoadingOverlay phase={overlayPhase} />

      <header className="app-header">
        <img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" className="app-header__icon" width="72" height="72" />
        <h1>料理の鉄人</h1>
        {refreshing && <span className="refresh-chip" role="status">更新中…</span>}
      </header>

      {!isGasReady() && (
        <p className="empty-msg">VITE_GAS_URLが設定されていません（.env.localを確認してください）</p>
      )}

      {error && <p className="error-msg">{error}</p>}

      <nav className="tab-bar">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`tab-btn${tab === t.id ? ' tab-btn--active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <main className="app-main">
        {tab === 'plan' && (
          <PlanView
            plan={data.plan}
            meals={data.meals}
            dishes={data.dishes}
            stores={data.stores}
            favorites={data.favorites}
            preferences={data.preferences}
            loading={blockingLoad || generating}
            onOpenWizard={handleOpenWizard}
            onToggleInclude={handleToggleInclude}
            onSaveToMyBook={handleSaveToMyBook}
            onSetPreference={handleSetPreference}
          />
        )}
        {tab === 'shopping' && (
          <ShoppingListView
            categories={shopping.categories}
            homeItems={shopping.home_items}
            checkedItems={checkedShoppingItems}
            loading={shoppingLoading && !hasShopping}
            stock={data.stock}
            stockLoading={blockingLoad}
            onCheckItem={handleCheckShoppingItem}
            onAddStock={handleAddStock}
            onQuantityChange={handleStockQuantityChange}
            onQuantityCommit={handleStockQuantityCommit}
            onRemoveStock={handleRemoveStock}
            onRegenerate={() => loadShoppingList(planId)}
          />
        )}
        {tab === 'candidates' && (
          <CandidatesView
            favorites={data.favorites}
            onExtract={handleExtractDishFromImage}
            onExtractText={handleExtractDishFromText}
            onAddCandidate={handleAddCandidate}
            onUpdateCandidate={handleUpdateCandidate}
            onRemoveCandidate={handleRemoveCandidate}
          />
        )}
        {tab === 'settings' && (
          <SettingsView
            settings={data.settings}
            stores={data.stores}
            styleTags={data.styleTags}
            onUpdateSettings={handleUpdateSettings}
            onAddStore={handleAddStore}
            onUpdateStore={handleUpdateStore}
            onRemoveStore={handleRemoveStore}
            onAddTag={handleAddTag}
            onRemoveTag={handleRemoveTag}
          />
        )}
      </main>

      {wizardOpen && (
        <PlanWizard
          stores={data.stores}
          prevShoppingCategories={planId ? shopping.categories : []}
          prevShoppingLoading={shoppingLoading}
          settings={data.settings}
          onClose={() => setWizardOpen(false)}
          onSubmit={handleGeneratePlan}
        />
      )}
    </div>
  )
}
