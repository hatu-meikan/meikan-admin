'use strict'
// 経営者つながり名鑑 管理画面（公開版）のつなぎ先
// ・名簿・画像・鍵は GitHub の非公開リポジトリ（gh-config.js の owner/repo）に置き、GitHub API で読み書きする
// ・ログインは、各自が作る「fine-grained personal access token」（そのリポジトリだけ・Contents 読み書き・Actions 読み取り）
// ・保存するとリポジトリの GitHub Actions が会員サイトを書き出して公開する
// ・この画面のファイルには名簿も鍵も入っていない。トークンはこのブラウザの中だけに置く（外へは api.github.com にだけ送る）
;(() => {
  // 別サイトの枠（iframe）の中では動かない（クリックの乗っ取り対策）
  if (window.top !== window.self) {
    document.documentElement.textContent = ''
    throw new Error('framed')
  }

  const CFG = window.MEIKAN_GH || {}
  const API = 'https://api.github.com'
  const REPO = `/repos/${CFG.owner}/${CFG.repo}`
  const TOKEN_KEY = 'meikan-gh-token'
  const WEAK = ['テスト用', 'test', 'password', 'passphrase', '合言葉', 'あいことば', '1234', '12345678']
  const ITERATIONS = 600000

  let token = sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY) || ''
  const images = new Map() // 'icon/名前' → 表示用URL（blob:）
  const shas = new Map()   // リポジトリ内のパス → sha（上書き時に使う）
  let industries = [], siteKey = null, lastSaveAt = 0

  const $ = s => document.querySelector(s)
  const enc = new TextEncoder(), dec = new TextDecoder()
  function toB64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s) }
  const fromB64 = s => Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0))

  async function gh(path, { method = 'GET', body, raw = false } = {}) {
    const headers = { Authorization: 'Bearer ' + token, Accept: raw ? 'application/vnd.github.raw' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    let res
    try { res = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' }) }
    catch { throw new Error('GitHub に接続できませんでした。インターネットの接続を確認してください') }
    if (res.status === 401) { forget(); throw new Error('ログインの有効期限が切れたか、トークンが正しくありません。ページを読み込み直してログインしてください') }
    return res
  }
  async function ghJson(path, opts) {
    const res = await gh(path, opts)
    const data = await res.json().catch(() => null)
    if (!res.ok) {
      const e = new Error(res.status === 403 || res.status === 404 ? 'このトークンには必要な権限がありません（Contents の読み書きが必要です）' : `GitHub でエラーが起きました（${res.status}）`)
      e.status = res.status
      throw e
    }
    return data
  }
  async function readText(path) {
    const d = await ghJson(`${REPO}/contents/${path}`)
    shas.set(path, d.sha)
    return dec.decode(fromB64(d.content))
  }
  async function writeFile(path, bytes, message, sha) {
    const body = { message, content: toB64(bytes) }
    if (sha) body.sha = sha
    const res = await gh(`${REPO}/contents/${path}`, { method: 'PUT', body })
    const data = await res.json().catch(() => null)
    if (res.status === 409 || res.status === 422 && /sha/i.test(data && data.message || '')) return { conflict: true }
    if (!res.ok) throw new Error(res.status === 403 || res.status === 404 ? 'このトークンには書き込みの権限がありません（Contents の読み書きが必要です）' : `保存できませんでした（GitHub ${res.status}）`)
    shas.set(path, data.content.sha)
    return { sha: data.content.sha }
  }

  function forget() { sessionStorage.removeItem(TOKEN_KEY); localStorage.removeItem(TOKEN_KEY); token = '' }

  /* ---------- ログイン ---------- */
  function showLogin(message) {
    return new Promise(resolve => {
      const box = $('#gh-login'), form = $('#gh-form'), msg = $('#gh-msg'), input = $('#gh-token')
      box.hidden = false
      msg.textContent = message || ''
      input.focus()
      form.addEventListener('submit', async e => {
        e.preventDefault()
        const t = input.value.trim()
        if (!/^(github_pat_|ghp_)[A-Za-z0-9_]+$/.test(t)) { msg.textContent = 'トークンの形が正しくありません（github_pat_ で始まる文字列を貼り付けてください）'; return }
        token = t
        msg.textContent = '確認しています…'
        try { await check() }
        catch (err) { token = ''; msg.textContent = err.message; return }
        ;($('#gh-remember').checked ? localStorage : sessionStorage).setItem(TOKEN_KEY, t)
        input.value = ''
        box.hidden = true
        resolve()
      })
    })
  }
  async function check() {
    const res = await gh(`${REPO}/contents/data/members.json`)
    if (res.status === 404 || res.status === 403) throw new Error('名簿を読めませんでした。トークンの「Repository access」で名簿のリポジトリを選び、Contents を Read and write にしてください')
    if (!res.ok) throw new Error(`GitHub でエラーが起きました（${res.status}）`)
  }
  async function ready() {
    $('#gh-logout').addEventListener('click', () => { forget(); location.reload() })
    if (!CFG.owner || !CFG.repo) throw new Error('gh-config.js の設定がありません')
    if (token) {
      try { await check(); return } catch (e) { forget(); return showLogin(e.message) }
    }
    return showLogin()
  }

  /* ---------- 画像 ---------- */
  async function loadImages(kind, names) {
    const dir = kind === 'icon' ? 'data/icons' : 'data/photos'
    let list = []
    try { list = await ghJson(`${REPO}/contents/${dir}`) } catch (e) { if (e.status !== 404) throw e }
    for (const f of list) shas.set(`${dir}/${f.name}`, f.sha)
    const want = list.filter(f => names.has(f.name))
    let i = 0
    const worker = async () => {
      while (i < want.length) {
        const f = want[i++]
        const res = await gh(`${REPO}/contents/${dir}/${encodeURIComponent(f.name)}`, { raw: true })
        if (res.ok) images.set(`${kind}/${f.name}`, URL.createObjectURL(await res.blob()))
      }
    }
    await Promise.all(Array.from({ length: 6 }, worker))
    return list.map(f => f.name)
  }
  async function upload(kind, id, blob) {
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) throw new Error('id が正しくありません')
    if (blob.size > (kind === 'icon' ? 400 : 500) * 1024) throw new Error('画像が大きすぎます')
    const dir = kind === 'icon' ? 'data/icons' : 'data/photos'
    const rand = Array.from(crypto.getRandomValues(new Uint8Array(4)), b => b.toString(16).padStart(2, '0')).join('')
    const name = kind === 'icon' ? `${id}.jpg` : `${id}-${rand}.jpg`
    const path = `${dir}/${name}`
    const r = await writeFile(path, new Uint8Array(await blob.arrayBuffer()), kind === 'icon' ? `アイコンを登録（${id}）` : `その他の画像を登録（${id}）`, shas.get(path))
    if (r.conflict) throw new Error('画像を登録できませんでした。もう一度お試しください')
    images.set(`${kind}/${name}`, URL.createObjectURL(blob))
    return name
  }

  /* ---------- 名簿の確認（最終確認は GitHub 側の書き出しで行う） ---------- */
  const filled = v => typeof v === 'string' && v.trim() !== ''
  function validate(rows) {
    const errors = [], ids = new Set()
    rows.forEach((m, i) => {
      const who = `${i + 1}件目${filled(m.name) ? `（${m.name}）` : ''}`
      const err = t => errors.push(`${who}：${t}`)
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(m.id || '')) err('id が正しくありません')
      else if (ids.has(m.id)) err('id が重複しています'); else ids.add(m.id)
      if (!filled(m.name)) err('お名前が空です')
      if (!filled(m.occupation)) err('職種が空です')
      if (!filled(m.business)) err('事業内容が空です')
      if (!industries.includes(m.industry)) err('主なカテゴリーを選んでください')
      if ((m.photos || []).length > 3) err('その他の画像は3枚までです')
      if (m.registeredAt && !/^\d{4}-\d{2}-\d{2}$/.test(m.registeredAt)) err('登録日の形が正しくありません')
      for (const [k, u] of Object.entries(m.links || {})) {
        if (!/^https?:\/\/[^\s]+$/i.test(u)) err(`${k} のURLは http:// か https:// で始めてください`)
        else if (/line\.me/i.test(u)) err(`${k}：個人のLINEのURLは載せられません`)
      }
      if (m.icon && !shas.has('data/icons/' + m.icon)) err('アイコン画像が見つかりません')
      for (const p of m.photos || []) if (!shas.has('data/photos/' + p)) err('その他の画像が見つかりません')
    })
    return errors
  }
  function download(name, text) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    a.download = name
    document.body.append(a); a.click(); a.remove()
  }

  /* ---------- 反映の状況（GitHub Actions） ---------- */
  async function syncState() {
    const res = await gh(`${REPO}/actions/runs?per_page=1&branch=main`)
    if (!res.ok) return { state: 'local', message: '保存しました（反映の状況を見るには、トークンに Actions の読み取り権限が必要です）' }
    const run = (await res.json()).workflow_runs?.[0]
    const started = run ? Date.parse(run.created_at) : 0
    if (lastSaveAt && (!run || started < lastSaveAt - 15000)) {
      if (Date.now() - lastSaveAt > 180000) return { state: 'error', message: '会員サイトへの反映が始まりません。しばらくしてから「保存する」をもう一度お試しください' }
      return { state: 'publishing', message: '会員サイトへの反映を待っています…' }
    }
    if (!run) return { state: 'idle', message: '' }
    if (run.status !== 'completed') return { state: 'publishing', message: '会員サイトに反映しています…（1〜2分）' }
    if (run.conclusion === 'success') return { state: 'done', message: '会員サイトに反映しました（表示が変わるまで1〜2分）' }
    if (run.conclusion === 'cancelled') return { state: 'publishing', message: '会員サイトに反映しています…' }
    return { state: 'error', message: '会員サイトに反映できませんでした。名簿の内容を確認し、直らなければ代表に連絡してください' }
  }

  /* ---------- 合言葉（サイト鍵を作り直し、新しい合言葉で包む） ---------- */
  async function kekFrom(pass, salt, iterations) {
    const material = await crypto.subtle.importKey('raw', enc.encode(pass.normalize('NFC')), 'PBKDF2', false, ['deriveBits'])
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, material, 256)
    return crypto.subtle.importKey('raw', bits, 'AES-GCM', false, ['encrypt', 'decrypt'])
  }
  async function opens(pass, k) {
    const wrap = fromB64(k.wrap)
    try { await crypto.subtle.decrypt({ name: 'AES-GCM', iv: wrap.slice(16, 28) }, await kekFrom(pass, wrap.slice(0, 16), k.iterations), wrap.slice(28)); return true } catch { return false }
  }
  async function changePassphrase(next) {
    if (typeof next !== 'string' || !next) throw new Error('新しい合言葉を入力してください')
    if (/^\s|\s$/.test(next)) throw new Error('新しい合言葉の前後に空白を入れないでください')
    if (Array.from(next).length < 8) throw new Error('新しい合言葉は8文字以上にしてください（12文字以上がおすすめです）')
    if (WEAK.includes(next)) throw new Error('練習用・よくある合言葉は使えません')
    siteKey = JSON.parse(await readText('data/site-key.json'))
    if (await opens(next, siteKey)) throw new Error('今と同じ合言葉です。別の合言葉にしてください')
    const dek = crypto.getRandomValues(new Uint8Array(32)), salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12))
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await kekFrom(next, salt, ITERATIONS), dek))
    const wrap = new Uint8Array([...salt, ...iv, ...ct])
    const json = JSON.stringify({ version: 1, iterations: ITERATIONS, dek: toB64(dek), wrap: toB64(wrap) }, null, 2) + '\n'
    const r = await writeFile('data/site-key.json', enc.encode(json), '合言葉を変更', shas.get('data/site-key.json'))
    if (r.conflict) throw new Error('ほかの場所で合言葉が変更されました。ページを読み込み直してください')
    lastSaveAt = Date.now()
  }

  /* ---------- 手元版と同じ形の api ---------- */
  async function api(path, { method = 'GET', json, body } = {}) {
    const url = new URL(path, location.href)
    if (method === 'GET' && url.pathname.endsWith('/api/state')) {
      const config = JSON.parse(await readText('site.config.json'))
      industries = Array.isArray(config.industries) ? config.industries : []
      const members = JSON.parse(await readText('data/members.json'))
      const icons = new Set(members.map(m => m.icon).filter(Boolean)), photos = new Set(members.flatMap(m => m.photos || []))
      const [iconList] = await Promise.all([loadImages('icon', icons), loadImages('photo', photos)])
      return { status: 200, data: {
        site: { name: config.name }, industries, members, icons: iconList, configErrors: [],
        hasPassphrase: true, published: { url: CFG.siteUrl, repo: CFG.siteRepo }, sync: await syncState(),
        publishRepo: CFG.siteRepo, version: shas.get('data/members.json'),
      } }
    }
    if (method === 'PUT' && url.pathname.endsWith('/api/members')) {
      const errors = validate(json.members)
      if (errors.length) return { status: 422, data: { errors } }
      const text = JSON.stringify(json.members, null, 2) + '\n'
      const r = await writeFile('data/members.json', enc.encode(text), `名簿を保存（${json.members.length}人）`, json.version)
      if (r.conflict) {
        download('保存できなかった内容.json', text)
        return { status: 409, data: { conflict: true, error: '名簿がほかの場所（別のタブや鈴木さん・社長の画面）で更新されています。このまま保存すると、その変更が消えるため保存を止めました。画面を読み込み直してから、もう一度入力してください。' } }
      }
      lastSaveAt = Date.now()
      return { status: 200, data: { ok: true, version: r.sha, sync: { state: 'publishing', message: '会員サイトへの反映を待っています…' } } }
    }
    const up = url.pathname.match(/\/api\/(icon|photo)$/)
    if (method === 'POST' && up) {
      const name = await upload(up[1], url.searchParams.get('id') || '', body)
      return { status: 200, data: up[1] === 'icon' ? { icon: name } : { photo: name } }
    }
    if (method === 'GET' && url.pathname.endsWith('/api/sync'))
      return { status: 200, data: { sync: await syncState(), site: { url: CFG.siteUrl, repo: CFG.siteRepo } } }
    if (method === 'POST' && url.pathname.endsWith('/api/passphrase')) {
      await changePassphrase(json.next)
      return { status: 200, data: { ok: true, published: true, output: '' } }
    }
    if (method === 'POST' && url.pathname.endsWith('/api/publish'))
      throw new Error('会員サイトはすでに公開されています。保存すると自動で反映されます')
    throw new Error('この操作には対応していません')
  }

  window.MeikanBackend = {
    api, ready,
    imageUrl: (kind, name) => images.get(`${kind}/${name}`) || '',
  }
})()
