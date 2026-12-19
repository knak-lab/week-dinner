import { useEffect, useState } from 'react'

const EMPTY_STORE = { name: '', type: 'daily', flyerUrl: '', memo: '' }
const STORE_TYPE_LABEL = { daily: '普段使い', bulk: 'まとめ買い' }

function StoreForm({ initial, submitLabel, onSubmit, onCancel }) {
  const [form, setForm] = useState(initial)
  const set = (k) => (e) => setForm((prev) => ({ ...prev, [k]: e.target.value }))
  const submit = (e) => {
    e.preventDefault()
    if (!form.name.trim()) return
    onSubmit({ ...form, name: form.name.trim(), flyerUrl: form.flyerUrl.trim(), memo: form.memo.trim() })
  }
  return (
    <form className="store-form" onSubmit={submit}>
      <input value={form.name} onChange={set('name')} placeholder="スーパーの名前" required />
      <select value={form.type} onChange={set('type')}>
        <option value="daily">普段使い</option>
        <option value="bulk">まとめ買い（業務スーパー・コストコなど）</option>
      </select>
      <input value={form.flyerUrl} onChange={set('flyerUrl')} placeholder="チラシのURL（任意）" inputMode="url" />
      <input value={form.memo} onChange={set('memo')} placeholder="メモ（任意）" />
      <div className="store-form__actions">
        {onCancel && <button type="button" className="candidate-review-form__cancel" onClick={onCancel}>キャンセル</button>}
        <button type="submit">{submitLabel}</button>
      </div>
    </form>
  )
}

function NumberSetting({ label, value, min, onCommit }) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => { setDraft(String(value)) }, [value])
  const commit = () => {
    const n = Number(draft)
    if (draft === '' || Number.isNaN(n) || n < min) { setDraft(String(value)); return }
    if (n !== value) onCommit(Math.round(n))
  }
  return (
    <label className="settings-row">
      <span>{label}</span>
      <input
        type="number"
        inputMode="numeric"
        min={min}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        className="settings-row__number"
      />
    </label>
  )
}

export default function SettingsView({
  settings, stores, styleTags,
  onUpdateSettings, onAddStore, onUpdateStore, onRemoveStore, onAddTag, onRemoveTag,
}) {
  const [newTag, setNewTag] = useState('')
  const [editingStoreId, setEditingStoreId] = useState(null)
  const [addingStore, setAddingStore] = useState(false)
  const [locating, setLocating] = useState(false)
  const [locateMsg, setLocateMsg] = useState('')
  const [placeLabel, setPlaceLabel] = useState(settings.default_place_label || '')
  useEffect(() => { setPlaceLabel(settings.default_place_label || '') }, [settings.default_place_label])

  const submitTag = (e) => {
    e.preventDefault()
    const label = newTag.trim()
    if (!label) return
    onAddTag(label)
    setNewTag('')
  }

  const useCurrentLocation = () => {
    if (!navigator.geolocation) { setLocateMsg('この端末では位置情報が使えません'); return }
    setLocating(true)
    setLocateMsg('')
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false)
        onUpdateSettings({
          default_lat: Math.round(pos.coords.latitude * 1000) / 1000,
          default_lon: Math.round(pos.coords.longitude * 1000) / 1000,
          default_place_label: placeLabel.trim() || '自宅付近',
        })
        setLocateMsg('現在地を既定の場所にしました')
      },
      () => {
        setLocating(false)
        setLocateMsg('位置情報を取得できませんでした（ブラウザの許可を確認してください）')
      },
      { timeout: 10000 },
    )
  }

  const removeStore = (s) => {
    if (window.confirm(`「${s.name}」を削除しますか？`)) onRemoveStore(s.store_id)
  }

  return (
    <div className="settings-view">
      <section className="settings-section">
        <h3>家族とお弁当</h3>
        <NumberSetting
          label="食べる人数"
          value={Number(settings.household_size) || 1}
          min={1}
          onCommit={(v) => onUpdateSettings({ household_size: v })}
        />
        <NumberSetting
          label="お弁当の個数（0でお弁当なし）"
          value={Number(settings.bento_count) || 0}
          min={0}
          onCommit={(v) => onUpdateSettings({ bento_count: v })}
        />
        <label className="settings-row">
          <span>年末年始（12/29〜1/3）はお弁当なし</span>
          <input
            type="checkbox"
            checked={Boolean(settings.bento_skip_newyear)}
            onChange={(e) => onUpdateSettings({ bento_skip_newyear: e.target.checked })}
          />
        </label>
      </section>

      <section className="settings-section">
        <h3>よく行くスーパー</h3>
        {stores.length === 0 && <p className="empty-msg">まだ登録がありません</p>}
        <ul className="store-list">
          {stores.map((s) => (
            <li key={s.store_id} className="store-list__item">
              {editingStoreId === s.store_id ? (
                <StoreForm
                  initial={{ name: s.name, type: s.type || 'daily', flyerUrl: s.flyer_url || '', memo: s.memo || '' }}
                  submitLabel="保存"
                  onSubmit={(v) => { onUpdateStore(s.store_id, v); setEditingStoreId(null) }}
                  onCancel={() => setEditingStoreId(null)}
                />
              ) : (
                <>
                  <div className="store-list__main">
                    <span className="store-list__name">{s.name}</span>
                    <span className="wizard__choice-sub">{STORE_TYPE_LABEL[s.type] || '普段使い'}</span>
                    {s.flyer_url && (
                      <a href={s.flyer_url} target="_blank" rel="noopener noreferrer" className="store-list__link">チラシ ↗</a>
                    )}
                    {s.memo && <span className="store-list__memo">{s.memo}</span>}
                  </div>
                  <div className="store-list__actions">
                    <button type="button" className="candidate-list__edit" onClick={() => setEditingStoreId(s.store_id)}>編集</button>
                    <button type="button" className="candidate-list__remove" onClick={() => removeStore(s)}>削除</button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
        {addingStore ? (
          <StoreForm
            initial={EMPTY_STORE}
            submitLabel="追加"
            onSubmit={(v) => { onAddStore(v); setAddingStore(false) }}
            onCancel={() => setAddingStore(false)}
          />
        ) : (
          <button type="button" className="manual-form__add-ing" onClick={() => setAddingStore(true)}>+ スーパーを追加</button>
        )}
      </section>

      <section className="settings-section">
        <h3>天気の既定の場所</h3>
        <p className="wizard__hint">位置情報が使えないときに、この場所の天気で献立を作ります。</p>
        <label className="settings-row">
          <span>場所の名前</span>
          <input
            value={placeLabel}
            onChange={(e) => setPlaceLabel(e.target.value)}
            onBlur={() => {
              if (placeLabel.trim() !== (settings.default_place_label || '')) {
                onUpdateSettings({ default_place_label: placeLabel.trim() })
              }
            }}
            placeholder="例：自宅付近"
          />
        </label>
        <button type="button" className="regenerate-btn" onClick={useCurrentLocation} disabled={locating}>
          {locating ? '取得中…' : '現在地を既定にする'}
        </button>
        {locateMsg && <p className="wizard__hint">{locateMsg}</p>}
      </section>

      <section className="settings-section">
        <h3>基本スタイル</h3>
        <p className="wizard__hint">献立づくりのときにAIへ伝える家族の好みです。</p>
        <form onSubmit={submitTag} className="tag-form">
          <input
            value={newTag}
            onChange={(e) => setNewTag(e.target.value)}
            placeholder="例：油控えめ"
          />
          <button type="submit">追加</button>
        </form>
        <div className="tag-list">
          {styleTags.map((t) => (
            <span key={t.tag_id} className="tag-chip">
              {t.label}
              <button className="tag-chip__remove" onClick={() => onRemoveTag(t.tag_id)}>×</button>
            </span>
          ))}
          {styleTags.length === 0 && <span className="empty-msg">まだタグがありません</span>}
        </div>
      </section>
    </div>
  )
}
