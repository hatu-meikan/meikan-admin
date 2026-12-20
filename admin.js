'use strict'
// 経営者つながり名鑑 管理画面
// 入力された内容はすべて textContent で表示し、innerHTML は使わない

const $ = s => document.querySelector(s)
function el(tag, text, cls) {
  const n = document.createElement(tag)
  if (text != null && text !== '') n.textContent = text
  if (cls) n.className = cls
  return n
}

/* ---------- つなぎ先 ----------
   ・手元版：node scripts/admin.mjs が表示するURL（#t=合い札）で開く
   ・公開版：github-backend.js が window.MeikanBackend を用意し、GitHub の非公開リポジトリを読み書きする */
const BACKEND = window.MeikanBackend || null
let token = ''
if (!BACKEND) {
  const m = location.hash.match(/(?:^#|&)t=([\w-]+)/)
  if (m) { token = m[1]; sessionStorage.setItem('admin-token', token); history.replaceState(null, '', location.pathname) }
  else token = sessionStorage.getItem('admin-token') || ''
}

async function api(path, { method = 'GET', json, body, type } = {}) {
  if (BACKEND) return BACKEND.api(path, { method, json, body, type })
  const headers = { 'X-Admin-Token': token }
  if (json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(json) }
  else if (type) headers['Content-Type'] = type
  const res = await fetch(path, { method, headers, body, cache: 'no-store', credentials: 'omit' })
  let data = null
  try { data = await res.json() } catch {}
  if (!res.ok && res.status !== 422 && res.status !== 409) throw new Error((data && data.error) || `通信に失敗しました（${res.status}）`)
  return { status: res.status, data }
}

/* ---------- 状態 ---------- */
const PREFS = ['北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県', '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県', '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県', '静岡県', '愛知県', '三重県', '滋賀県', '京都府', '大阪府', '兵庫県', '奈良県', '和歌山県', '鳥取県', '島根県', '岡山県', '広島県', '山口県', '徳島県', '香川県', '愛媛県', '高知県', '福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県', '海外']
const LINK_TYPES = ['HP', 'Instagram', 'X', 'Facebook', 'YouTube', 'TikTok']
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII']

let industries = [], rows = [], saved = '[]', version = '', current = -1, linkRows = [], hasPassphrase = false, publishRepo = ''
const iconVer = {}
const fresh = new Set() // まだ保存していない新規の id

const F = id => $('#f-' + id)
const TEXT_FIELDS = ['name', 'kana', 'occupation', 'company', 'role', 'region', 'hometown', 'business', 'wants', 'animal', 'registeredAt']
// 今日の日付（日本時間）
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)
const LIST_FIELDS = ['strengths', 'hobbies', 'communities']
const REQUIRED = ['name', 'occupation', 'business']

const isDirty = () => JSON.stringify(rows) !== saved
function markDirty() {
  const d = isDirty()
  $('#save').disabled = !d
  const st = $('#save-state')
  st.textContent = d ? '保存していない変更があります' : '保存済み'
  st.classList.toggle('is-dirty', d)
}
window.addEventListener('beforeunload', e => { if (isDirty()) { e.preventDefault(); e.returnValue = '' } })

function toast(msg) {
  const t = el('div', msg, 'toast')
  t.setAttribute('role', 'status')
  document.body.append(t)
  setTimeout(() => t.remove(), 2600)
}

const MAX_PHOTOS = 3
const photoUrl = name => BACKEND ? BACKEND.imageUrl('photo', name) : `/api/photo/${encodeURIComponent(name)}?t=${encodeURIComponent(token)}`
const iconUrl = name => BACKEND ? BACKEND.imageUrl('icon', name) : `/api/icon/${encodeURIComponent(name)}?t=${encodeURIComponent(token)}&v=${iconVer[name] || 0}`
function avatar(row, cls) {
  const a = el('span', '', cls)
  if (row.icon) {
    const img = el('img')
    img.src = iconUrl(row.icon)
    img.alt = ''
    a.append(img)
  } else a.textContent = Array.from(row.name || '？')[0]
  return a
}

/* ---------- 名簿 ---------- */
function renderList() {
  const q = $('#filter').value.trim().toLowerCase()
  const list = $('#list')
  list.replaceChildren()
  $('#list-count').textContent = `${rows.length}名（掲載 ${rows.filter(r => r.published).length}）`
  rows.forEach((r, i) => {
    if (q && ![r.name, r.kana, r.occupation, r.company].some(s => (s || '').toLowerCase().includes(q))) return
    const li = el('li')
    const b = el('button', '', 'pick')
    b.type = 'button'
    if (i === current) b.setAttribute('aria-current', 'true')
    const t = el('span', '', 't')
    t.append(el('b', r.name || '（名前未入力）'), el('small', [r.occupation, r.company].filter(Boolean).join('｜') || r.industry))
    b.append(avatar(r, 'av'), t)
    if (fresh.has(r.id)) b.append(el('span', '新規', 'badge new'))
    else if (!r.published) b.append(el('span', '非掲載', 'badge'))
    b.addEventListener('click', () => select(i))
    const mv = el('span', '', 'mv')
    const up = el('button', '▲'), down = el('button', '▼')
    up.type = down.type = 'button'
    up.setAttribute('aria-label', `${r.name || 'この方'}を上へ`)
    down.setAttribute('aria-label', `${r.name || 'この方'}を下へ`)
    up.disabled = i === 0 || !!q
    down.disabled = i === rows.length - 1 || !!q
    up.addEventListener('click', () => move(i, -1))
    down.addEventListener('click', () => move(i, 1))
    mv.append(up, down)
    li.append(b, mv)
    list.append(li)
  })
}
function move(i, d) {
  const j = i + d
  if (j < 0 || j >= rows.length) return
  ;[rows[i], rows[j]] = [rows[j], rows[i]]
  if (current === i) current = j
  else if (current === j) current = i
  renumber()
  renderList()
  markDirty()
}
const renumber = () => rows.forEach((r, i) => { r.order = (i + 1) * 10 })
$('#filter').addEventListener('input', renderList)

/* ---------- 入力フォーム ---------- */
function select(i) {
  current = i
  const r = rows[i]
  $('#form-title').textContent = r ? `プロフィール：${r.name || '新しい方'}` : 'プロフィール'
  $('#form').hidden = !r
  $('#errors').hidden = true
  for (const n of document.querySelectorAll('.is-invalid')) n.classList.remove('is-invalid')
  if (!r) { renderPreview(); renderList(); return }
  F('published').checked = !!r.published
  F('industry').value = r.industry || ''
  for (const c of document.querySelectorAll('#f-secondary input')) c.checked = (r.secondary || []).includes(c.value)
  syncSecondary()
  for (const k of TEXT_FIELDS) F(k).value = r[k] || ''
  for (const k of LIST_FIELDS) F(k).value = (r[k] || []).join('\n')
  linkRows = Object.entries(r.links || {}).map(([label, url]) => ({ type: LINK_TYPES.includes(label) ? label : 'その他', label, url }))
  renderLinks()
  renderIcon()
  renderPhotos()
  renderList()
  renderPreview()
}

function readForm() {
  const r = rows[current]
  if (!r) return
  r.published = F('published').checked
  r.industry = F('industry').value
  r.secondary = [...document.querySelectorAll('#f-secondary input:checked')].map(c => c.value).filter(v => v !== r.industry)
  for (const k of TEXT_FIELDS) r[k] = F(k).value.trim() === '' ? '' : (k === 'business' ? F(k).value.replace(/\r\n/g, '\n').trim() : F(k).value.trim())
  for (const k of LIST_FIELDS) r[k] = F(k).value.split('\n').map(s => s.trim()).filter(Boolean)
  const links = {}
  for (const l of linkRows) {
    const label = (l.type === 'その他' ? l.label : l.type).trim()
    if (label && l.url.trim()) links[label] = l.url.trim()
  }
  r.links = links
  $('#form-title').textContent = `プロフィール：${r.name || '新しい方'}`
  if (!r.icon) renderIcon()
  syncSecondary()
  renderList()
  renderPreview()
  markDirty()
}
const isFileInput = e => e.target.type === 'file'
$('#form').addEventListener('input', e => { if (!isFileInput(e)) readForm() })
$('#form').addEventListener('change', e => { if (!isFileInput(e)) readForm() })
F('published').addEventListener('change', readForm)
F('registeredAt').addEventListener('change', readForm)
F('registeredAt').addEventListener('input', readForm)
for (const k of REQUIRED) F(k).addEventListener('blur', () => F(k).classList.toggle('is-invalid', !F(k).value.trim()))

function syncSecondary() {
  for (const c of document.querySelectorAll('#f-secondary input')) {
    const main = c.value === F('industry').value
    c.disabled = main
    if (main) c.checked = false
  }
}

/* HP・SNS */
function renderLinks() {
  const box = $('#f-links')
  box.replaceChildren()
  linkRows.forEach((l, i) => {
    const row = el('div', '', 'link-row')
    const lbl = el('div', '', 'lbl')
    const sel = el('select', '', 'input')
    sel.setAttribute('aria-label', '種類')
    for (const t of [...LINK_TYPES, 'その他']) sel.add(new Option(t === 'HP' ? 'HP（ホームページ）' : t, t))
    sel.value = l.type
    lbl.append(sel)
    if (l.type === 'その他') {
      const name = el('input', '', 'input')
      name.placeholder = '表示名（例：note）'
      name.value = l.label === 'その他' ? '' : l.label
      name.setAttribute('aria-label', 'リンクの表示名')
      name.addEventListener('input', () => { l.label = name.value; readForm() })
      lbl.append(name)
    }
    sel.addEventListener('change', () => { l.type = sel.value; if (sel.value !== 'その他') l.label = sel.value; renderLinks(); readForm() })
    const url = el('input', '', 'input url')
    url.type = 'url'
    url.placeholder = 'https://…'
    url.value = l.url
    url.setAttribute('aria-label', 'URL')
    url.addEventListener('input', () => { l.url = url.value; readForm() })
    url.addEventListener('blur', () => url.classList.toggle('is-invalid', !!url.value.trim() && !/^https?:\/\/[^\s]+$/i.test(url.value.trim())))
    const del = el('button', '削除', 'btn btn-text')
    del.type = 'button'
    del.addEventListener('click', () => { linkRows.splice(i, 1); renderLinks(); readForm() })
    row.append(lbl, url, del)
    box.append(row)
  })
}
$('#add-link').addEventListener('click', () => {
  const used = new Set(linkRows.map(l => l.type))
  const type = LINK_TYPES.find(t => !used.has(t)) || 'その他'
  linkRows.push({ type, label: type, url: '' })
  renderLinks()
  $('#f-links').lastElementChild.querySelector('.url').focus()
})

/* LINEのアイコン：正方形に切り抜き、400×400 のJPEGにして登録 */
function renderIcon() {
  const r = rows[current]
  const box = $('#icon-prev')
  box.replaceChildren()
  if (r && r.icon) {
    const img = el('img')
    img.src = iconUrl(r.icon)
    img.alt = ''
    box.append(img)
  } else box.textContent = r && r.name ? Array.from(r.name)[0] : '？'
  $('#icon-clear').hidden = !(r && r.icon)
}
async function squareJpeg(file) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const s = Math.min(img.naturalWidth, img.naturalHeight)
    const c = document.createElement('canvas')
    c.width = c.height = 400
    const g = c.getContext('2d')
    g.fillStyle = '#fff'
    g.fillRect(0, 0, 400, 400)
    g.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, 400, 400)
    for (const q of [0.88, 0.8, 0.7, 0.6]) {
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', q))
      if (blob && blob.size <= 380 * 1024) return blob
    }
    throw new Error('画像を十分に小さくできませんでした')
  } finally { URL.revokeObjectURL(url) }
}
F('icon').addEventListener('change', async e => {
  const file = e.target.files[0]
  e.target.value = ''
  const r = rows[current]
  if (!file || !r) return
  const st = $('#icon-status')
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { st.textContent = 'png・jpg・webp の画像を選んでください'; return }
  st.textContent = '登録しています…'
  try {
    const blob = await squareJpeg(file)
    const { data } = await api(`/api/icon?id=${encodeURIComponent(r.id)}`, { method: 'POST', body: blob, type: 'image/jpeg' })
    r.icon = data.icon
    iconVer[data.icon] = Date.now()
    st.textContent = '画像を登録しました。「保存する」で名簿に反映されます。'
    renderIcon(); renderList(); renderPreview(); markDirty()
  } catch (err) { st.textContent = err.message || '画像を登録できませんでした' }
})
$('#icon-clear').addEventListener('click', () => {
  const r = rows[current]
  if (!r) return
  r.icon = ''
  $('#icon-status').textContent = '画像を外しました（画像ファイル自体は残ります）'
  renderIcon(); renderList(); renderPreview(); markDirty()
})

/* その他の画像：最大3枚。長い辺1200pxのJPEGにして登録 */
function renderPhotos() {
  const r = rows[current]
  const list = $('#photo-list')
  list.replaceChildren()
  const photos = (r && r.photos) || []
  photos.forEach((name, i) => {
    const li = el('li')
    const img = el('img')
    img.src = photoUrl(name)
    img.alt = `画像${i + 1}`
    const tools = el('div', '', 'ph-tools')
    const left = el('button', '◀'), right = el('button', '▶'), del = el('button', '外す', 'ph-del')
    for (const b of [left, right, del]) b.type = 'button'
    left.setAttribute('aria-label', `画像${i + 1}を前へ`)
    right.setAttribute('aria-label', `画像${i + 1}を後ろへ`)
    del.setAttribute('aria-label', `画像${i + 1}を外す`)
    left.disabled = i === 0
    right.disabled = i === photos.length - 1
    const swap = j => { [photos[i], photos[j]] = [photos[j], photos[i]]; renderPhotos(); renderPreview(); markDirty() }
    left.addEventListener('click', () => swap(i - 1))
    right.addEventListener('click', () => swap(i + 1))
    del.addEventListener('click', () => {
      photos.splice(i, 1)
      $('#photo-status').textContent = '画像を外しました。「保存する」で確定します。'
      renderPhotos(); renderPreview(); markDirty()
    })
    tools.append(left, right, del)
    li.append(img, tools)
    list.append(li)
  })
  $('#photo-count').textContent = `${photos.length} / ${MAX_PHOTOS}枚`
  const full = photos.length >= MAX_PHOTOS
  $('#photo-add').classList.toggle('is-full', full || photoUploading)
  F('photos').disabled = full || photoUploading
}
async function shrinkJpeg(file, longEdge = 1200, maxBytes = 450 * 1024) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const scale = Math.min(1, longEdge / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas')
    c.width = Math.round(img.naturalWidth * scale)
    c.height = Math.round(img.naturalHeight * scale)
    const g = c.getContext('2d')
    g.fillStyle = '#fff'
    g.fillRect(0, 0, c.width, c.height)
    g.drawImage(img, 0, 0, c.width, c.height)
    for (const q of [0.85, 0.75, 0.65, 0.55]) {
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', q))
      if (blob && blob.size <= maxBytes) return blob
    }
    throw new Error('画像を十分に小さくできませんでした')
  } finally { URL.revokeObjectURL(url) }
}
let photoUploading = false
F('photos').addEventListener('change', async e => {
  const files = [...e.target.files]
  e.target.value = ''
  const r = rows[current]
  if (!r || !files.length) return
  if (photoUploading) { $('#photo-status').textContent = '前の画像を登録中です。終わってからもう一度お試しください'; return }
  photoUploading = true
  $('#photo-add').classList.add('is-full')
  try { await addPhotos(r, files) } finally { photoUploading = false; renderPhotos() }
})
async function addPhotos(r, files) {
  r.photos = r.photos || []
  const st = $('#photo-status')
  const room = MAX_PHOTOS - r.photos.length
  if (room <= 0) { st.textContent = `画像は${MAX_PHOTOS}枚までです`; return }
  const picked = files.slice(0, room)
  const notes = []
  if (files.length > room) notes.push(`${MAX_PHOTOS}枚までのため、${files.length - room}枚は追加していません`)
  for (const [i, file] of picked.entries()) {
    if (r.photos.length >= MAX_PHOTOS) break
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { notes.push(`「${file.name}」は png・jpg・webp ではありません`); continue }
    st.textContent = `登録しています…（${i + 1} / ${picked.length}）`
    try {
      const blob = await shrinkJpeg(file)
      const { data } = await api(`/api/photo?id=${encodeURIComponent(r.id)}`, { method: 'POST', body: blob, type: 'image/jpeg' })
      r.photos.push(data.photo)
    } catch (err) { notes.push(`「${file.name}」：${err.message || '登録できませんでした'}`) }
  }
  st.textContent = ['画像を登録しました。「保存する」で会員サイトに反映されます。', ...notes].join(' ')
  renderPreview(); markDirty()
}

/* 追加・削除 */
$('#add').addEventListener('click', () => {
  const nums = rows.map(r => Number((r.id.match(/^m(\d+)$/) || [])[1]) || 0)
  let n = Math.max(0, ...nums) + 1
  while (rows.some(r => r.id === 'm' + String(n).padStart(2, '0'))) n++
  const id = 'm' + String(n).padStart(2, '0')
  rows.push({
    id, published: true, order: (rows.length + 1) * 10, name: '', kana: '', occupation: '', company: '', role: '',
    industry: industries[0] || '', secondary: [], region: '', hometown: '', business: '', strengths: [], wants: '', animal: '',
    hobbies: [], communities: [], icon: '', photos: [], links: {}, registeredAt: today(),
  })
  fresh.add(id)
  $('#filter').value = ''
  select(rows.length - 1)
  markDirty()
  F('name').focus()
})
$('#delete').addEventListener('click', () => {
  const r = rows[current]
  if (!r) return
  if (!confirm(`「${r.name || '名前未入力'}」さんを名簿から削除します。\n「保存する」を押すと確定します（保存前の名簿は data/backups に残ります）。`)) return
  rows.splice(current, 1)
  fresh.delete(r.id)
  renumber()
  select(Math.min(current, rows.length - 1))
  markDirty()
})

/* ---------- プレビュー ---------- */
function renderPreview() {
  const box = $('#preview')
  box.replaceChildren()
  const r = rows[current]
  if (!r) { box.append(el('p', '左の名簿から選ぶと、ここに見え方が出ます。', 'pv-empty')); return }
  const head = el('div', '', 'pv-head')
  const av = avatar(r, 'pv-av' + (r.icon ? ' has-img' : ''))
  head.append(av, el('p', 'Introducing', 'pv-to'), el('p', [r.industry, ...(r.secondary || [])].filter(Boolean).join('・'), 'pv-ind'),
    el('p', r.name || '（お名前）', 'pv-name'), el('p', r.kana || '（ふりがな）', 'pv-kana'))
  const co = el('p', '', 'pv-co')
  co.append(el('b', r.occupation || '（職種）'))
  const cr = [r.company, r.role].filter(Boolean).join('　')
  if (cr) co.append('　｜　' + cr)
  head.append(co)
  const pl = [r.region && 'お住まい　' + r.region, r.hometown && '出身　' + r.hometown].filter(Boolean).join('　／　')
  if (pl) head.append(el('p', pl, 'pv-pl'))
  box.append(head, el('p', '◆', 'pv-rule'))
  let n = 0
  const sec = (title, node) => {
    const s = el('section', '', 'pv-sec')
    const h = el('h3')
    h.append(el('i', ROMAN[n++] + '.'), title)
    s.append(h, node)
    box.append(s)
  }
  const ul = (list, cls) => { const u = el('ul', '', cls); for (const t of list) u.append(el('li', t)); return u }
  sec('事業内容', el('p', r.business || '（事業内容）'))
  if (r.photos?.length) {
    const box = el('div', '', 'pv-photos')
    for (const name of r.photos) { const img = el('img'); img.src = photoUrl(name); img.alt = ''; box.append(img) }
    box.className = 'pv-photos'
    const s = el('section', '', 'pv-sec')
    s.append(box)
    $('#preview').append(s)
  }
  if (r.strengths?.length) sec('強み・提供できること', ul(r.strengths))
  if (r.wants) sec('つながりたい方（紹介してほしい方）', el('p', r.wants))
  if (r.hobbies?.length) sec('特技・趣味', ul(r.hobbies, 'pv-tags'))
  if (r.animal) sec('動物占い', el('p', r.animal))
  if (r.communities?.length) sec('所属コミュニティ・経営者団体', ul(r.communities))
  const links = Object.keys(r.links || {})
  if (links.length) sec('HP・SNS', ul(links, 'pv-tags'))
}

/* ---------- 保存 ---------- */
$('#save').addEventListener('click', async () => {
  for (const k of REQUIRED) F(k).classList.toggle('is-invalid', !!rows[current] && !F(k).value.trim())
  renumber()
  const btn = $('#save')
  btn.disabled = true
  $('#save-state').textContent = '保存しています…'
  try {
    const { status, data } = await api('/api/members', { method: 'PUT', json: { members: rows, version } })
    const box = $('#errors')
    if (status === 409) {
      box.replaceChildren(el('b', '保存を止めました'), el('p', data.error))
      const again = el('button', '読み込み直す', 'btn btn-small btn-wine')
      again.type = 'button'
      again.addEventListener('click', () => { saved = JSON.stringify(rows); location.reload() })
      box.append(el('p', BACKEND ? 'この画面で入力した内容は、「保存できなかった内容」というファイルとしてダウンロードしました。' : 'この画面で入力した内容は、data/backups/ の「保存できなかった内容」から始まるファイルに残してあります。'), again)
      box.hidden = false
      box.scrollIntoView({ block: 'nearest' })
      $('#save-state').textContent = '保存していません'
      btn.disabled = false
      return
    }
    if (status === 422) {
      box.replaceChildren(el('b', '保存できませんでした。次の点を直してください：'))
      const u = el('ul')
      for (const m of data.errors) u.append(el('li', m.replace(/^名簿の/, '').replace(/\b[a-z]+（([^）]+)）/g, '$1')))
      box.append(u)
      box.hidden = false
      box.scrollIntoView({ block: 'nearest' })
      markDirty()
      return
    }
    box.hidden = true
    version = data.version
    saved = JSON.stringify(rows)
    fresh.clear()
    renderList()
    markDirty()
    toast('保存しました')
    renderSync(data.sync)
    pollSync()
  } catch (e) {
    $('#save-state').textContent = e.message
    btn.disabled = false
  }
})
document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); if (!$('#save').disabled) $('#save').click() }
})

/* ---------- 会員サイトへの反映状況 ---------- */
let siteInfo = null, pollTimer = 0
function renderSync(sync) {
  const bar = $('#sync-bar')
  if (!sync || !sync.message) { bar.hidden = true; return }
  bar.hidden = false
  bar.textContent = sync.message
  bar.className = 'sync-bar is-' + sync.state
}
function renderSite() {
  const published = !!(siteInfo && (siteInfo.url || siteInfo.test))
  $('#open-publish').hidden = published
  const link = $('#site-link')
  link.hidden = !(siteInfo && siteInfo.url)
  if (siteInfo && siteInfo.url) link.href = siteInfo.url
}
function pollSync() {
  clearTimeout(pollTimer)
  pollTimer = setTimeout(async () => {
    try {
      const { data } = await api('/api/sync')
      renderSync(data.sync)
      siteInfo = data.site
      renderSite()
      if (['building', 'publishing'].includes(data.sync.state)) pollSync()
    } catch { pollSync() }
  }, 1500)
}

/* ---------- 合言葉の変更 ---------- */
const pdlg = $('#pass-dlg')
const passInputs = ['#p-new', '#p-new2']
const clearPass = () => { for (const s of passInputs) $(s).value = '' }
$('#open-pass').addEventListener('click', () => {
  clearPass()
  $('#p-show').checked = false
  for (const s of passInputs) $(s).classList.add('masked')
  $('#p-out').hidden = true
  const msg = $('#p-msg')
  msg.className = 'b-msg'
  msg.textContent = ''
  $('#p-run').disabled = false
  pdlg.showModal()
  $('#p-new').focus()
})
$('#p-show').addEventListener('change', e => { for (const s of passInputs) $(s).classList.toggle('masked', !e.target.checked) })
$('#p-close').addEventListener('click', () => pdlg.close())
pdlg.addEventListener('close', clearPass)
$('#pass-form').addEventListener('submit', async e => {
  e.preventDefault()
  const a = $('#p-new').value, b = $('#p-new2').value, msg = $('#p-msg'), out = $('#p-out')
  msg.className = 'b-msg'
  const ng = t => { msg.textContent = t; msg.classList.add('ng'); out.hidden = true }
  if (!a) return ng('新しい合言葉を入力してください')
  if (a !== b) return ng('新しい合言葉が2回で一致しません')
  if (Array.from(a).length < 8) return ng('新しい合言葉は8文字以上にしてください')
  if (hasPassphrase && !confirm('会員さんの合言葉を変更します。\n会員サイトに反映されると、古い合言葉では開けなくなります。よろしいですか？')) return
  $('#p-run').disabled = true
  msg.textContent = '新しい合言葉で暗号化しています…'
  try {
    const { data } = await api('/api/passphrase', { method: 'POST', json: { next: a } })
    if (data.ok) {
      hasPassphrase = true
      clearPass()
      msg.textContent = data.published ? '合言葉を変更しました。会員サイトへ反映しています（上の表示をご覧ください）。新しい合言葉を会員さんへお知らせしてください。' : '合言葉を設定しました。初めて公開するときは「公開する」を押してください。'
      pollSync()
      msg.classList.add('ok')
    } else ng('書き出せなかったため、合言葉は変わっていません。下の内容を確認してください。')
    out.textContent = data.output
    out.hidden = !data.output
    return
  } catch (err) { ng(err.message) }
  finally { $('#p-run').disabled = false }
})

/* ---------- 公開 ---------- */
const pub = $('#pub-dlg')
$('#open-publish').addEventListener('click', () => {
  $('#pub-repo').textContent = publishRepo
  $('#pub-out').hidden = true
  const msg = $('#pub-msg')
  msg.className = 'b-msg'
  msg.textContent = isDirty() ? '保存していない変更があります。先に「保存する」を押してください。' : (hasPassphrase ? '' : '先に「合言葉を変更」で会員さんの合言葉を設定してください。')
  if (isDirty() || !hasPassphrase) msg.classList.add('ng')
  $('#pub-run').disabled = isDirty() || !hasPassphrase
  pub.showModal()
})
$('#pub-close').addEventListener('click', () => pub.close())
$('#pub-run').addEventListener('click', async () => {
  if (!confirm(`会員サイトを「${publishRepo}」に公開します。\nインターネット上の誰でもページを開けるようになります（中身は合言葉がないと読めません）。\n以後は保存するたびに自動で反映されます。よろしいですか？`)) return
  const msg = $('#pub-msg'), out = $('#pub-out')
  msg.className = 'b-msg'
  msg.textContent = '公開しています…（1分ほどかかることがあります）'
  $('#pub-run').disabled = true
  try {
    const { data } = await api('/api/publish', { method: 'POST', json: { confirmed: true } })
    msg.textContent = data.ok ? '公開しました。以後は保存するたびに会員サイトへ自動で反映されます。' : '公開しませんでした。下の内容を確認してください。'
    if (data.ok) { siteInfo = data.site; renderSite() }
    pollSync()
    msg.classList.add(data.ok ? 'ok' : 'ng')
    out.textContent = data.output
    out.hidden = !data.output
  } catch (err) { msg.textContent = err.message; msg.classList.add('ng') }
  finally { $('#pub-run').disabled = false }
})

/* ---------- 起動 ---------- */
async function start() {
  if (BACKEND) await BACKEND.ready()
  else if (!token) throw new Error('管理画面は、ターミナルで node scripts/admin.mjs を実行したときに表示されるURLから開いてください。')
  const { data } = await api('/api/state')
  industries = data.industries
  hasPassphrase = !!data.hasPassphrase
  publishRepo = data.publishRepo
  siteInfo = data.published
  renderSite()
  renderSync(data.sync)
  if (['building', 'publishing'].includes(data.sync?.state)) pollSync()
  rows = data.members
  version = data.version
  saved = JSON.stringify(rows)
  $('#site-name').textContent = `${data.site.name}　管理画面`
  document.title = `管理画面 ｜ ${data.site.name}`
  for (const i of industries) F('industry').add(new Option(i, i))
  const sec = F('secondary')
  for (const i of industries) {
    const l = el('label'), c = el('input')
    c.type = 'checkbox'
    c.value = i
    l.append(c, i)
    sec.append(l)
  }
  for (const p of PREFS) $('#prefs').append(new Option(p))
  if (data.configErrors?.length) toast('site.config.json に未設定の項目があります：' + data.configErrors[0])
  $('#layout').hidden = false
  select(rows.length ? 0 : -1)
  markDirty()
}
start().catch(e => {
  const f = $('#fatal')
  f.textContent = e.message
  f.hidden = false
})
