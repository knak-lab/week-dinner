import { useRef, useState } from 'react'

const MAX_DIMENSION = 1600
const JPEG_QUALITY = 0.85

function resizeImageToBase64_(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('画像の読み込みに失敗しました'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('画像の読み込みに失敗しました'))
      img.onload = () => {
        const scale = Math.min(1, MAX_DIMENSION / Math.max(img.width, img.height))
        const w = Math.round(img.width * scale)
        const h = Math.round(img.height * scale)
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        canvas.getContext('2d').drawImage(img, 0, 0, w, h)
        const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY)
        resolve({ dataUrl, base64: dataUrl.split(',')[1] })
      }
      img.src = reader.result
    }
    reader.readAsDataURL(file)
  })
}

const CATEGORIES = [
  { value: 'main', label: 'メイン' },
  { value: 'side', label: '副菜' },
  { value: 'soup', label: 'スープ' },
  { value: 'makeahead', label: '作り置き' },
  { value: 'seasoning', label: '調味料' },
  { value: 'drink', label: '飲み物' },
  { value: 'sweets', label: 'お菓子' },
]

function candidateCategory_(f) {
  return CATEGORIES.some((c) => c.value === f.category) ? f.category : 'main'
}

function parseIngredientsJson_(json) {
  try {
    const parsed = JSON.parse(json || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch (e) {
    return []
  }
}

function CandidateForm({ mode, initialValues, onSave, onCancel }) {
  const [category, setCategory] = useState(candidateCategory_(initialValues))
  const [main, setMain] = useState(initialValues.main || '')
  const [recipe, setRecipe] = useState(initialValues.recipe || '')
  const [ingredientRows, setIngredientRows] = useState(
    initialValues.ingredients && initialValues.ingredients.length > 0
      ? initialValues.ingredients.map((ing) => ({ name: ing.name || '', amount: ing.amount || '', note: ing.note || '' }))
      : [{ name: '', amount: '', note: '' }]
  )
  const [thumbnailPreview, setThumbnailPreview] = useState(initialValues.image_url || initialValues.imageUrl || '')
  const [thumbnailFile, setThumbnailFile] = useState(null)
  const [thumbnailRemoved, setThumbnailRemoved] = useState(false)
  const [saving, setSaving] = useState(false)
  const thumbnailInputRef = useRef(null)
  const thumbnailCameraInputRef = useRef(null)

  const updateIngredient = (idx, field, value) =>
    setIngredientRows((prev) => prev.map((ing, i) => (i === idx ? { ...ing, [field]: value } : ing)))
  const addIngredientRow = () => setIngredientRows((prev) => [...prev, { name: '', amount: '', note: '' }])
  const removeIngredientRow = (idx) => setIngredientRows((prev) => prev.filter((_, i) => i !== idx))

  const handleThumbnailChange = async (e) => {
    const file = e.target.files && e.target.files[0]
    if (!file) return
    try {
      const { dataUrl, base64 } = await resizeImageToBase64_(file)
      setThumbnailPreview(dataUrl)
      setThumbnailFile({ base64, mimeType: 'image/jpeg' })
      setThumbnailRemoved(false)
    } finally {
      if (thumbnailInputRef.current) thumbnailInputRef.current.value = ''
      if (thumbnailCameraInputRef.current) thumbnailCameraInputRef.current.value = ''
    }
  }

  const removeThumbnail = () => {
    setThumbnailPreview('')
    setThumbnailFile(null)
    setThumbnailRemoved(true)
  }

  const submit = async (e) => {
    e.preventDefault()
    if (!main.trim()) return
    const cleanIngredients = ingredientRows
      .filter((ing) => ing.name.trim())
      .map((ing) => ({ name: ing.name.trim(), amount: ing.amount.trim(), note: ing.note.trim() }))
    setSaving(true)
    try {
      await onSave({
        main: main.trim(), recipe: recipe.trim(), ingredients: cleanIngredients, category,
        thumbnail: thumbnailFile, removeImage: thumbnailRemoved,
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="candidate-review-form" onSubmit={submit}>
      <label className="manual-form__label">サムネイル画像</label>
      <div className="manual-form__thumbnail">
        {thumbnailPreview && <img src={thumbnailPreview} alt="" className="upload-form__preview" />}
        <div className="manual-form__thumbnail-actions">
          <input ref={thumbnailInputRef} type="file" accept="image/*" onChange={handleThumbnailChange} style={{ display: 'none' }} />
          <input ref={thumbnailCameraInputRef} type="file" accept="image/*" capture="environment" onChange={handleThumbnailChange} style={{ display: 'none' }} />
          <button type="button" className="upload-form__source-btn" onClick={() => thumbnailInputRef.current?.click()}>
            ファイルを選択
          </button>
          <button type="button" className="upload-form__source-btn" onClick={() => thumbnailCameraInputRef.current?.click()}>
            カメラで撮影
          </button>
          {thumbnailPreview && (
            <button type="button" className="manual-form__remove-ing" onClick={removeThumbnail}>削除</button>
          )}
        </div>
      </div>

      <label className="manual-form__label">区分</label>
      <select value={category} onChange={(e) => setCategory(e.target.value)}>
        {CATEGORIES.map((c) => (
          <option key={c.value} value={c.value}>{c.label}</option>
        ))}
      </select>

      <label className="manual-form__label">料理名</label>
      <input value={main} onChange={(e) => setMain(e.target.value)} placeholder="例：鮭の塩麹焼き" required />

      <label className="manual-form__label">材料</label>
      <div className="manual-form__ingredients">
        {ingredientRows.map((ing, idx) => (
          <div className="manual-form__ing-row" key={idx}>
            <input value={ing.name} onChange={(e) => updateIngredient(idx, 'name', e.target.value)} placeholder="食材名" />
            <input value={ing.amount} onChange={(e) => updateIngredient(idx, 'amount', e.target.value)} placeholder="分量" />
            <input value={ing.note} onChange={(e) => updateIngredient(idx, 'note', e.target.value)} placeholder="備考" />
            <button type="button" className="manual-form__remove-ing" onClick={() => removeIngredientRow(idx)} aria-label="削除">×</button>
          </div>
        ))}
        <button type="button" className="manual-form__add-ing" onClick={addIngredientRow}>+ 材料を追加</button>
      </div>

      <label className="manual-form__label">作り方</label>
      <textarea value={recipe} onChange={(e) => setRecipe(e.target.value)} rows={5} placeholder={'1. …\n2. …'} />

      <div className="candidate-review-form__actions">
        <button type="button" className="candidate-review-form__cancel" onClick={onCancel}>キャンセル</button>
        <button type="submit" className="manual-form__submit" disabled={saving}>
          {saving ? '保存中…' : mode === 'edit' ? '変更を保存' : 'マイメニューブックに保存'}
        </button>
      </div>
    </form>
  )
}

function CandidateListSection({ title, items, onEdit, onRemove }) {
  return (
    <details className="candidate-group">
      <summary>{title}（{items.length}）</summary>
      {items.length === 0 ? (
        <p className="empty-msg">該当する料理がありません。</p>
      ) : (
        <ul className="candidate-list">
          {items.map((f) => (
            <li key={f.fav_id} className="candidate-list__item">
              {f.image_url && <img src={f.image_url} alt="" className="candidate-list__thumb" />}
              <div className="favorite-list__main">
                {f.main}
                {f.source_url && (
                  <a href={f.source_url} target="_blank" rel="noopener noreferrer" className="candidate-list__source">
                    出典 ↗
                  </a>
                )}
              </div>
              <button className="candidate-list__edit" onClick={() => onEdit(f)}>編集</button>
              <button className="candidate-list__remove" onClick={() => onRemove(f.fav_id)} aria-label="削除">×</button>
            </li>
          ))}
        </ul>
      )}
    </details>
  )
}

export default function CandidatesView({ favorites, onExtract, onExtractText, onAddCandidate, onUpdateCandidate, onRemoveCandidate }) {
  const [inputMode, setInputMode] = useState('image')
  const [previews, setPreviews] = useState([])
  const [pastedText, setPastedText] = useState('')
  const [extracting, setExtracting] = useState(false)
  const [extracted, setExtracted] = useState(null)
  const [uploadError, setUploadError] = useState('')
  const [editing, setEditing] = useState(null)
  const [search, setSearch] = useState('')
  const fileInputRef = useRef(null)
  const cameraInputRef = useRef(null)

  const handleFileChange = async (e) => {
    const files = Array.from(e.target.files || [])
    if (files.length === 0) return
    setUploadError('')
    setExtracted(null)
    setEditing(null)
    try {
      const resized = await Promise.all(files.map(resizeImageToBase64_))
      setPreviews((prev) => [...prev, ...resized])
    } catch (err) {
      setUploadError(err.message)
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = ''
      if (cameraInputRef.current) cameraInputRef.current.value = ''
    }
  }

  const removePreview = (idx) => setPreviews((prev) => prev.filter((_, i) => i !== idx))

  const handleExtract = async () => {
    if (previews.length === 0) return
    setExtracting(true)
    setUploadError('')
    try {
      const res = await onExtract(previews.map((p) => ({ base64: p.base64, mimeType: 'image/jpeg' })))
      setExtracted(res)
    } catch (err) {
      setUploadError(err.message)
    } finally {
      setExtracting(false)
    }
  }

  const handleExtractText = async () => {
    if (!pastedText.trim()) return
    setExtracting(true)
    setUploadError('')
    try {
      const res = await onExtractText(pastedText.trim())
      setExtracted(res)
    } catch (err) {
      setUploadError(err.message)
    } finally {
      setExtracting(false)
    }
  }

  const resetUpload = () => {
    setPreviews([])
    setPastedText('')
    setExtracted(null)
    setUploadError('')
    if (fileInputRef.current) fileInputRef.current.value = ''
    if (cameraInputRef.current) cameraInputRef.current.value = ''
  }

  const switchMode = (mode) => {
    setInputMode(mode)
    resetUpload()
    setEditing(null)
  }

  const openEdit = (f) => {
    resetUpload()
    setEditing({ ...f, ingredients: parseIngredientsJson_(f.ingredients_json) })
  }

  const handleSaveNew = async ({ main, recipe, ingredients, category, thumbnail }) => {
    await onAddCandidate(main, recipe, ingredients, category, thumbnail)
    resetUpload()
  }

  const handleSaveEdit = async ({ main, recipe, ingredients, category, thumbnail, removeImage }) => {
    await onUpdateCandidate(editing.fav_id, main, recipe, ingredients, category, thumbnail, removeImage)
    setEditing(null)
  }

  const q = search.trim().toLowerCase()
  const filtered = favorites.filter((f) => !q || f.main.toLowerCase().includes(q))
  const byCategory = CATEGORIES.map((c) => ({
    ...c,
    items: filtered.filter((f) => candidateCategory_(f) === c.value),
  }))

  return (
    <div className="candidates-view">
      <section className="upload-section">
        <h3 className="section-title">マイメニューブックに追加</h3>

        {!editing && !extracted && (
          <div className="input-mode-tabs">
            <button type="button" className={`input-mode-tab${inputMode === 'image' ? ' input-mode-tab--active' : ''}`} onClick={() => switchMode('image')}>画像から</button>
            <button type="button" className={`input-mode-tab${inputMode === 'text' ? ' input-mode-tab--active' : ''}`} onClick={() => switchMode('text')}>テキストから</button>
            <button type="button" className={`input-mode-tab${inputMode === 'manual' ? ' input-mode-tab--active' : ''}`} onClick={() => switchMode('manual')}>手動入力</button>
          </div>
        )}

        {!editing && !extracted && inputMode === 'image' && (
          <div className="upload-form">
            <div className="upload-form__source-buttons">
              <input ref={fileInputRef} type="file" accept="image/*" multiple onChange={handleFileChange} style={{ display: 'none' }} />
              <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" onChange={handleFileChange} style={{ display: 'none' }} />
              <button type="button" className="upload-form__source-btn" onClick={() => fileInputRef.current?.click()}>
                ファイルを選択
              </button>
              <button type="button" className="upload-form__source-btn" onClick={() => cameraInputRef.current?.click()}>
                カメラで撮影
              </button>
            </div>
            <p className="upload-form__hint">1枚のスクショで収まらない場合は複数枚選択できます</p>
            {previews.length > 0 && (
              <div className="upload-form__preview-list">
                {previews.map((p, idx) => (
                  <div className="upload-form__preview-item" key={idx}>
                    <img src={p.dataUrl} alt="" className="upload-form__preview" />
                    <button type="button" className="upload-form__preview-remove" onClick={() => removePreview(idx)} aria-label="削除">×</button>
                  </div>
                ))}
              </div>
            )}
            {uploadError && <p className="error-msg">{uploadError}</p>}
            <button
              type="button"
              className="upload-form__extract-btn"
              onClick={handleExtract}
              disabled={previews.length === 0 || extracting}
            >
              {extracting ? '解析中…' : '解析する'}
            </button>
          </div>
        )}

        {!editing && !extracted && inputMode === 'text' && (
          <div className="upload-form">
            <textarea
              className="upload-form__text-input"
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              rows={6}
              placeholder={'Instagramなどのキャプション文をここに貼り付け'}
            />
            {uploadError && <p className="error-msg">{uploadError}</p>}
            <button
              type="button"
              className="upload-form__extract-btn"
              onClick={handleExtractText}
              disabled={!pastedText.trim() || extracting}
            >
              {extracting ? '解析中…' : '解析する'}
            </button>
          </div>
        )}

        {!editing && !extracted && inputMode === 'manual' && (
          <CandidateForm mode="add" initialValues={{}} onSave={handleSaveNew} onCancel={() => switchMode('image')} />
        )}

        {extracted && !editing && (
          <CandidateForm mode="add" initialValues={extracted} onSave={handleSaveNew} onCancel={resetUpload} />
        )}
      </section>

      <section className="candidates-section">
        <h3 className="section-title">マイメニューブック</h3>
        <input
          type="search"
          className="candidate-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="料理名で検索"
        />

        {byCategory.map((c) => (
          <CandidateListSection key={c.value} title={c.label} items={c.items} onEdit={openEdit} onRemove={onRemoveCandidate} />
        ))}
      </section>

      {editing && (
        <div className="recipe-modal-backdrop" onClick={() => setEditing(null)}>
          <div className="recipe-modal" onClick={(e) => e.stopPropagation()}>
            <div className="recipe-modal__header">
              <h3 className="recipe-modal__title">マイメニューを編集</h3>
              <button className="recipe-modal__close" onClick={() => setEditing(null)} aria-label="閉じる">×</button>
            </div>
            <CandidateForm
              key={editing.fav_id}
              mode="edit"
              initialValues={editing}
              onSave={handleSaveEdit}
              onCancel={() => setEditing(null)}
            />
          </div>
        </div>
      )}
    </div>
  )
}
