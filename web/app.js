const $ = (s) => document.querySelector(s)
const main = $('main'),
  dialog = $('dialog')
const icons = {
  edit: 'M4 16 16 4q2-2 4 0t0 4L8 20l-5 1zM14 6l4 4',
  down: 'm5 9 7 7 7-7',
  search: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0m-2 6 6 6',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4m7 14 5-5-5-5m5 5H9',
  trash: 'M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14M10 11v6m4-6v6',
  note: 'M14 3H5v18h11M14 3v6h6l-6-6M20 9v4m-3 4h6m-3-3v6',
  clipboard: 'M8 5H5v16h14V5h-3M8 3h8v4H8zM8 12h8m-8 4h6',
  cup: 'M6 3h12v6a6 6 0 0 1-12 0zM6 5H2v2q0 5 5 5M18 5h4v2q0 5-5 5M12 15v5m-5 1h10',
  home: 'M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z',
  book: 'M5 20V5q0-2 2-2h12v18H7a2 2 0 0 1 0-4h12M9 8h6m-6 4h4',
  star: 'M10 3q1 9 9 10-8 1-9 9-1-8-9-9 8-1 9-10ZM19 2v6m-3-3h6',
  user: 'M4 21a8 7 0 0 1 16 0M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  right: 'm9 6 6 6-6 6',
  left: 'm15 6-6 6 6 6',
  time: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
  gym: 'M2 10v4m3-8v12m3-10v8m0-4h8m0-4v8m3-10v12m3-8v4',
  stack: 'm2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  bolt: 'M14 2 4 14h7l-1 8 10-12h-7z',
  check: 'm4 12 5 5L20 6',
  close: 'm6 6 12 12M6 18 18 6',
  calendar: 'M4 5h16v16H4zM8 3v4m8-4v4M4 10h16',
  graph: 'M4 19V9m6 10V5m6 14v-7m5 7V3',
  plus: 'M4 12h16M12 4v16',
}
const icon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[k]}"/></svg>`
const esc = (v) => String(v).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')
let authUser = null,
  authMode = 'login',
  authError = '',
  guestMode = sessionStorage.getItem('heavyGuest') === '1',
  baseCatalog = []
const storageKey = (key) => (authUser ? `u:${authUser}:${key}` : key)
const read = (key) => JSON.parse(localStorage.getItem(storageKey(key)) || 'null')
const save = (key, v) => localStorage.setItem(storageKey(key), JSON.stringify(v))
const date = (value, options = { day: 'numeric', month: 'long' }) =>
  new Date(value).toLocaleDateString('ru', options)
const day = () => new Date().toDateString()
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
const elapsed = () => Math.min(86400, Math.max(0, Math.floor((Date.now() - draft.start) / 1000)))
const volume = (w) => Math.round(w.Sets.reduce((a, s) => a + s.Kg * s.Reps, 0)).toLocaleString('ru')
const moods = ['Плохо', 'Усталость', 'Нормально', 'Хорошо', 'Отлично']
const pages = {
  home: ['home', 'Главная'],
  today: ['gym', 'Тренировка'],
  profile: ['user', 'Профиль'],
}
let plan,
  journal = [],
  draft = read('draft'),
  turns = read('turns') || [],
  busy = false,
  weekOffset = 0,
  timer
let mood = read('mood')?.day === day() ? read('mood').score : 3
const planKey = () => ['custom', day(), mood, journal[0]?.ID].join(':')
const page = () => location.hash.slice(1) || 'today'
const post = (data) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(data),
})
async function api(path, opts) {
  const res = await fetch('/api/' + path, opts)
  if (!res.ok) throw Error('Ошибка сервера. Попробуй ещё раз.')
  return res
}
function toast(text) {
  $('#toast').textContent = text
  clearTimeout(timer)
  timer = setTimeout(() => ($('#toast').textContent = ''), 3600)
}
function syncUserState() {
  draft = read('draft')
  turns = read('turns') || []
  mood = read('mood')?.day === day() ? read('mood').score : 3
  progressExercise = ''
  savedTemplates = read('templates') || []
  if (baseCatalog.length) catalog = [...baseCatalog, ...(read('custom') || [])]
}
function authScreen() {
  document.body.dataset.screen = 'auth'
  $('nav').innerHTML = ''
  main.className = 'wrap narrow'
  const isReg = authMode === 'register'
  main.innerHTML = `<section class="panel auth-screen">
    <div class="auth-logo">${icon('gym')}<h1>Heavy</h1></div>
    <p>Личный дневник силовых тренировок. У каждого пользователя своя история, программы и рекорды.</p>
    <div class="metrics auth-tabs">
      <button type="button" data-action="auth-tab" data-mode="login" aria-pressed="${!isReg}">Вход</button>
      <button type="button" data-action="auth-tab" data-mode="register" aria-pressed="${isReg}">Регистрация</button>
    </div>
    <form id="auth-form" class="auth-form">
      <label>Логин<input name="username" required minlength="2" maxlength="28" autocomplete="username" placeholder="Например: maxim"></label>
      <label>Пароль<input name="password" type="password" required minlength="4" maxlength="128" autocomplete="${isReg ? 'new-password' : 'current-password'}" placeholder="Минимум 4 символа"></label>
      ${authError ? `<p class="auth-error">${esc(authError)}</p>` : ''}
      <button class="primary" type="submit">${isReg ? 'Создать аккаунт' : 'Войти'}</button>
    </form>
    <button type="button" class="link auth-guest" data-action="auth-guest">Продолжить без аккаунта</button>
  </section>`
}
async function load() {
  try {
    if (!baseCatalog.length) baseCatalog = await (await fetch('exercises.json')).json()
    const me = await (await api('auth/me')).json()
    authUser = me.authenticated ? me.username : null
    if (authUser) {
      guestMode = false
      sessionStorage.removeItem('heavyGuest')
    }
    syncUserState()
    if (!authUser && !guestMode) {
      plan = null
      return authScreen()
    }
    journal = await (await api('journal')).json()
    const serverTemplates = await (await api('templates')).json()
    if (Array.isArray(serverTemplates) && serverTemplates.length) {
      savedTemplates = serverTemplates
      save('templates', savedTemplates)
    } else if (savedTemplates.length) {
      saveTemplates(savedTemplates)
    }
    indexRecords(journal)
    plan = await (await api('plan?mood=' + mood)).json()
    const ai = read('ai')
    if (plan.Online && ai?.key === planKey()) plan = ai.plan
    render()
  } catch {
    main.innerHTML =
      '<h2>Нет связи с дневником</h2><button data-action="retry" class="primary">Повторить</button>'
  }
}
function face(i) {
  return `<svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="13"/><path d="M11 13v1m10-1v1M10 21q6 ${5 * (i - 3)} 12 0"/></svg>`
}
function calendar() {
  const start = new Date()
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7) + weekOffset * 7)
  const dates = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start)
    d.setDate(d.getDate() + i)
    return d
  })
  return `<section class="panel calendar"><div class="row"><h3>${date(start, { month: 'long', year: 'numeric' }).replace(' г.', '')}</h3>
 <div><button data-action="prev" aria-label="Предыдущая неделя">${icon('left')}</button><button data-action="next" aria-label="Следующая неделя">${icon('right')}</button></div></div>
 <div class="days">${dates.map((d) => `<div class="${d.toDateString() === day() ? 'current' : ''} ${journal.some((w) => new Date(w.Date).toDateString() === d.toDateString()) ? 'trained' : ''}">${date(d, { weekday: 'short' })}<b>${d.getDate()}</b></div>`).join('')}</div></section>`
}
function today() {
  const p = plan
  return `<div class="heading row"><h1>Тренировка</h1><a class="coach-link" href="#coach">${icon('star')} AI-тренер</a></div>
 <button class="quick ${draft ? 'resume' : ''}" data-action="start">${icon(draft ? 'time' : 'plus')}${draft ? 'Продолжить: ' + esc(displayTitle()) : 'Начать пустую тренировку'}</button>
 <div class="training-layout">${program()}<aside>
 <section class="panel">${initialSettings()}</section>
 <section class="panel mood"><div class="row"><h3>Самочувствие</h3><strong>${moods[mood - 1]}</strong></div>
 <div class="faces">${moods.map((name, i) => `<button aria-label="${name}" aria-pressed="${mood === i + 1}" data-action="mood" data-i="${i + 1}">${face(i + 1)}</button>`).join('')}</div></section>
 <section class="panel advice"><h3>${icon('star')} ${p.Rest ? 'Рекомендован отдых' : p.Light ? 'Лёгкая неделя' : 'Тяжёлая неделя'}</h3><small>Неделя ${p.Week} из 2</small><p>${esc(p.Reason)}</p>${p.Online ? '<button class="adapt" data-action="consent">Подобрать нагрузку с AI</button>' : ''}<a href="#coach">Спросить тренера ${icon('arrow')}</a></section></aside></div>`
}
function setHistory(w) {
  return w.Sets.map(
    (s) =>
      `<div class="history-set">${exerciseLabel(s.Name)} — ${s.Kg} кг × ${s.Reps}<small>${setTypes[s.Type || 'normal'][1]}</small>${recordBadge(historicalBests.get(s))}</div>`,
  ).join('')
}
function history() {
  return `<div class="heading row"><h1>Дневник</h1><a href="#records" class="achievements">${icon('cup')} Рекорды</a></div>
    ${
      journal.length
        ? journal
            .map(
              (
                w,
              ) => `<details class="panel"><summary>${esc(w.Title || 'Тренировка')}<small>${date(w.Date, { day: 'numeric', month: 'long', year: 'numeric' })} · ${clock(w.Seconds)}</small><small>${w.Sets.length} подх. · ${volume(w)} кг · ${moods[w.Mood - 1]}</small></summary>
      ${setHistory(w)}
      </details>`,
            )
            .join('')
        : `<section class="panel"><h2>Пока нет тренировок</h2><p>Заверши первую тренировку, чтобы увидеть веса и повторы.</p><a href="#today">К тренировкам ${icon('arrow')}</a></section>`
    }`
}
function brief(text) {
  if (text.length <= 180) return text
  const start = text.slice(0, 179)
  const end = Math.max(start.lastIndexOf('. '), start.lastIndexOf('! '), start.lastIndexOf('? '))
  return end > 0
    ? start.slice(0, end + 1)
    : start.slice(0, start.lastIndexOf(' ') > 0 ? start.lastIndexOf(' ') : 179) + '…'
}
function chat() {
  const weights = activeWorkout()
  return `<div class="heading row"><h1>AI-тренер</h1><span>${plan.Online ? 'OpenCode' : 'Локальные команды'}</span></div>
 ${weights ? coachControls() : '<p>Как самочувствие? Чтобы менять веса, начни тренировку.</p>'}
 ${plan.Online ? '<small>OpenCode получает сообщения, текущие сеты и до 6 тренировок.</small>' : '<small>Для свободного чата запусти start-ai.bat.</small>'}
 <div id="messages">${turns.map((t) => `<p class="question">${esc(t.Question)}</p><p>${esc(brief(t.Answer))}</p>${(t.weights || []).map((line) => `<p class="assigned-kg">${esc(line)}</p>`).join('')}`).join('')}</div>
 ${plan.Online || activeWorkout() ? `<form id="ask"><input aria-label="Вопрос тренеру" required maxlength="700" placeholder="${busy ? 'Анализирую…' : weights ? 'Например, снизь на 10%' : 'Напиши тренеру…'}"><button class="primary" aria-label="Отправить" ${busy ? 'disabled' : ''}>${icon('arrow')}</button></form>` : ''}`
}
const restSeconds = (g) => read('rest:' + g.Name) ?? 90
const restLabel = (seconds) => (seconds ? clock(seconds) : 'выкл.')

function restSettings(i) {
  const g = draft.groups[i]
  const seconds = restSeconds(g)
  modal(`<h2>Отдых между подходами</h2><p>${exerciseLabel(g.Name)}</p>
    <form id="configure-rest" data-i="${i}">
      <div class="presets">${[0, 30, 60, 90, 120, 180, 240, 300].map((s) => `<button type="button" data-action="preset" data-i="${s}">${restLabel(s)}</button>`).join('')}</div>
      <div class="row">
        <label>Минуты<input type="number" name="minutes" inputmode="numeric" required min="0" max="59" value="${Math.floor(seconds / 60)}"></label>
        <label>Секунды<input type="number" name="seconds" inputmode="numeric" required min="0" max="59" value="${seconds % 60}"></label>
      </div>
      <small>Для этого упражнения во всех тренировках. 0:00 отключает таймер.</small>
      <button class="primary">Сохранить</button>
    </form>`)
}

const setTypes = {
  warmup: ['W', 'Разминочный сет'],
  normal: ['1', 'Обычный сет'],
  failure: ['F', 'Сет в отказ'],
  drop: ['D', 'Дропсет'],
}
function setMenu(i, j) {
  const group = draft.groups[i]
  const current = group.rows[j].Type || 'normal'
  modal(`<h2>Тип сета</h2><small>${exerciseLabel(group.Name)} · сет ${j + 1}</small>
    <div class="set-menu" data-group="${i}" data-set="${j}">
      ${Object.entries(setTypes)
        .map(
          ([
            type,
            [symbol, label],
          ]) => `<button data-action="set-type" data-type="${type}" aria-pressed="${current === type}">
        <span class="ordinal ${type}">${symbol}</span>${label}${current === type ? icon('check') : ''}</button>`,
        )
        .join('')}
      <button class="remove-set" data-action="delete-set">${icon('close')} Удалить сет</button>
    </div>`)
}
function sessionGroup(g, i, awards) {
  const editing = draft.template
  const previous = previousSets(g.Name)
  let number = 0
  return `<section class="panel group ${editing ? 'editing' : ''}" data-group="${i}">
    <div class="row">
      <button class="group-name" data-action="exercise-info" data-i="${catalog.findIndex((x) => exerciseKey(x) === g.Name)}">${exerciseLabel(g.Name)}</button>
      <button class="options" aria-label="Настроить упражнение" data-action="group-menu" data-i="${i}">⋮</button>
    </div>
    <div class="rest-controls">
      <button data-action="rest" data-i="${i}">${icon('time')}<span data-remaining="${i}">Отдых: ${restLabel(restSeconds(g))}</span></button>
      <button data-action="note" data-i="${i}">${icon('note')} Заметка</button>
    </div>
    ${read('note:' + g.Name) ? `<p class="exercise-note">${esc(read('note:' + g.Name))}</p>` : ''}
      <div class="set labels"><small>Сет</small><small>Пред.</small><small>Кг</small><small>Повт.</small>${editing ? '' : icon('check')}</div>
    ${g.rows
      .map((s, j) => {
        const prev = previousRow(g, j, previous)
        const type = s.Type || 'normal'
        const [symbol, label] = setTypes[type]
        const pr = awards.get(s)
        const ordinalText = type === 'normal' ? ++number : symbol
        return `<div class="set ${s.done ? 'done' : ''} ${pr ? 'has-record' : ''}" data-set="${j}">
        ${
          pr && !editing
            ? `<button class="ordinal pr-cup" data-action="pr-details" data-group="${i}" data-set="${j}" aria-label="Новый рекорд">${icon('cup')}</button>`
            : `<button class="ordinal ${type}" data-action="set-menu" data-i="${i}" aria-label="${label}, строка ${j + 1}. Изменить тип или удалить">${ordinalText}</button>`
        }
        ${prev ? `<button class="previous" data-action="previous" aria-label="Повторить ${prev.Kg} кг на ${prev.Reps}" ${s.done ? 'disabled' : ''}>${prev.Kg} × ${prev.Reps}</button>` : '<span class="previous">—</span>'}
        <input aria-label="Вес" inputmode="decimal" data-field="Kg" value="${esc(s.Kg)}" ${s.done ? 'disabled' : ''}>
        <input aria-label="Повторы" inputmode="numeric" data-field="Reps" value="${esc(s.Reps)}" ${s.done ? 'disabled' : ''}>
          ${editing ? '' : `<button class="mark" aria-pressed="${s.done}" aria-label="Подход выполнен" data-action="check">${icon('check')}</button>`}
      </div>`
      })
      .join('')}
    <div class="row set-actions"><button data-action="add">${icon('plus')} Добавить сет</button></div>
  </section>`
}
function session() {
  const editing = draft.template
  const sets = completed()
  const awards = liveBests()
  return `<div class="session-bar row"><a href="#home" aria-label="Свернуть">${icon('down')}</a>
 <input id="title" aria-label="Название" maxlength="80" placeholder="${editing ? 'Название программы' : 'Тренировка'}" value="${esc(draft.title)}">
 ${editing ? `<button class="primary" data-action="store">Сохранить</button>` : `<button class="primary" data-action="finish">Закончить</button>`}</div>
 ${editing ? '' : `<div class="summary row"><div><small>Время</small><strong id="clock">${clock(elapsed())}</strong></div><div><small>Объём</small>${volume({ Sets: sets })} кг</div><div><small>Сеты</small>${sets.length}</div></div>`}
 ${
   !editing
     ? `<div class="row workout-links"><small>${cycleLabel()}</small><a class="link" href="#progress">${icon('graph')} Прогресс</a></div>
 <button class="coach-fab" data-action="live-chat" aria-label="Чат с тренером" aria-haspopup="dialog">
 <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M21 11.5a9 9 0 0 1-13 8L3 21l1.5-5A9 9 0 1 1 21 11.5Z"/><path d="M8 11.5h.1m3.9 0h.1m3.9 0h.1"/></svg></button>`
     : ''
 }
 ${plan.Rest && !editing ? `<p>${esc(plan.Reason)}</p>` : ''}
 ${draft.groups.length ? '' : `<div class="placeholder">${icon('gym')}<h3>Пока нет упражнений</h3><small>Выбери из каталога или добавь своё</small></div>`}
 ${draft.groups.map((g, i) => sessionGroup(g, i, awards)).join('')}
 <a class="primary" href="#exercises">${icon('plus')} Добавить упражнения</a>
 ${!editing && draft.groups.length ? '<button class="store" data-action="store">Сохранить как программу</button>' : ''}
 <button class="cancel" data-action="cancel">${editing ? 'Отменить изменения' : 'Отменить тренировку'}</button>`
}
function render() {
  if (!plan) return
  const active = page()
  if (active === 'workout' && !draft) {
    location.replace('#home')
    return
  }
  const tab = ['journal', 'records', 'profile', 'progress'].includes(active)
    ? 'profile'
    : active === 'home'
      ? 'home'
      : 'today'
  document.body.dataset.screen = active
  $('nav').innerHTML = Object.entries(pages)
    .map(
      ([id, [k, label]]) => `<a class="${id === tab ? 'selected' : ''}" href="#${id}">${icon(k)}${label}</a>`,
    )
    .join('')
  main.className = 'wrap ' + (active === 'today' ? '' : 'narrow')
  const screens = {
    home: feed,
    today,
    profile: profilePage,
    progress: progressPage,
    exercises: library,
    records: recordList,
    journal: history,
    coach: chat,
    workout: session,
  }
  main.innerHTML = Object.hasOwn(screens, active) ? screens[active]() : today()
  if (active === 'exercises') results()
  if (active === 'workout' && dialog.open && $('#live-chat')) refreshCoach()
  tick()
}
function tick() {
  if (!draft || !$('#clock')) return
  $('#clock').textContent = clock(elapsed())
  const now = Date.now()
  draft.groups.forEach((g, i) => {
    // Undoing a set restores the preceding set's deadline, not a new countdown.
    const start = Math.max(0, ...g.rows.map((s) => s.finishedAt || 0))
    const duration = restSeconds(g)
    const left = Math.ceil((start + duration * 1000 - now) / 1000)
    const label = $(`[data-remaining="${i}"]`)
    label.classList.toggle('counting', left > 0)
    label.textContent =
      left > 0
        ? `Осталось ${clock(left)}`
        : start && duration
          ? 'Можно начинать'
          : `Отдых: ${restLabel(duration)}`
  })
}
setInterval(tick, 1000)
function modal(html) {
  dialog.innerHTML =
    `<button class="x" aria-label="Закрыть" data-action="close">${icon('close')}</button>` + html
  dialog.showModal()
}
function row(el) {
  return draft.groups[el.closest('[data-group]').dataset.group].rows[el.closest('[data-set]').dataset.set]
}
main.onchange = (e) => {
  if (e.target.id === 'auto-weights' || e.target.id === 'auto-ai') {
    save(e.target.id === 'auto-ai' ? 'autoAI' : 'autoWeights', e.target.checked)
    render()
    return
  }
  if (e.target.id === 'scope') {
    scope = e.target.value
    $('#current-weights').innerHTML = currentWeights()
    return
  }
  if (e.target.id === 'progress-exercise') {
    progressExercise = e.target.value
    render()
    return
  }
  if (e.target.id === 'period') {
    period = Number(e.target.value)
    render()
  }
}
main.oninput = (e) => {
  if (e.target.id === 'feed-query') return filterFeed(e.target.value)
  if (e.target.dataset.filter) {
    filters[e.target.dataset.filter] = e.target.value
    results()
    return
  }
  if (e.target.id === 'title') {
    draft.title = e.target.value
    save('draft', draft)
    return
  }
  const k = e.target.dataset.field
  if (k) {
    row(e.target)[k] = e.target.value
    save('draft', draft)
  }
}
function completed() {
  return draft.groups.flatMap((g) =>
    g.rows
      .filter((s) => s.done)
      .map((s) => ({ Name: g.Name, Kg: s.Kg, Reps: s.Reps, Type: s.Type || 'normal' })),
  )
}
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-action]')
  if (!btn) return
  const i = Number(btn.dataset.i)
  switch (btn.dataset.action) {
    case 'live-chat':
      if (!activeWorkout()) {
        location.hash = 'coach'
        return
      }
      openCoach()
      return
    case 'cycle-weights':
      return adjustWeights('Подбери веса по результатам и самочувствию', true, '')
    case 'auto-ai':
      return adjustWeights('Подбери веса по результатам и самочувствию', true)
    case 'adjust':
      return adjustWeights(btn.dataset.command)
    case 'undo-weights':
      return undoWeights()
    case 'progress-mode':
      progressMode = i
      break
    case 'open-exercise-progress':
      progressExercise = btn.dataset.name || ''
      if (progressExercise) progressMode = 0
      dialog.close()
      if (page() !== 'progress') {
        location.hash = 'progress'
        return
      }
      window.scrollTo({ top: 0, behavior: 'smooth' })
      break
    case 'retry':
      return load()
    case 'auth-tab':
      authMode = btn.dataset.mode === 'register' ? 'register' : 'login'
      authError = ''
      return authScreen()
    case 'auth-guest':
      guestMode = true
      sessionStorage.setItem('heavyGuest', '1')
      return load()
    case 'open-auth':
      guestMode = false
      sessionStorage.removeItem('heavyGuest')
      authError = ''
      plan = null
      return authScreen()
    case 'logout':
      try {
        await fetch('/api/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      } catch {}
      authUser = null
      guestMode = false
      sessionStorage.removeItem('heavyGuest')
      plan = null
      journal = []
      authError = ''
      authMode = 'login'
      syncUserState()
      location.hash = 'today'
      return authScreen()
    case 'prev':
      weekOffset--
      break
    case 'next':
      weekOffset++
      break
    case 'profile':
      return editProfile()
    case 'metric':
      metric = i
      break
    case 'delete-workout': {
      const w = journal[i]
      if (!w) return
      return modal(
        `<h2>Удалить тренировку?</h2><p>${esc(w.Title || 'Тренировка')} · ${date(w.Date)}</p><button class="cancel" data-action="confirm-delete-workout" data-i="${i}">Удалить тренировку</button>`,
      )
    }
    case 'confirm-delete-workout': {
      const w = journal[i]
      if (!w) return dialog.close()
      btn.disabled = true
      btn.textContent = 'Удаляю…'
      try {
        await api('journal?id=' + encodeURIComponent(w.ID), { method: 'DELETE' })
        dialog.close()
        await load()
        toast('Тренировка удалена')
      } catch {
        btn.disabled = false
        btn.textContent = 'Удалить тренировку'
        toast('Не удалось удалить тренировку')
      }
      return
    }
    case 'week':
      return weekDetails(i)
    case 'search-feed':
      $('#feed-query').hidden = !$('#feed-query').hidden
      if (!$('#feed-query').hidden) $('#feed-query').focus()
      else {
        $('#feed-query').value = ''
        filterFeed('')
      }
      return
    case 'close':
      return dialog.close()
    case 'consent':
      return modal(
        '<h2>Подбор нагрузки</h2><p>Отправить в OpenCode выбранные упражнения, самочувствие и до шести последних тренировок? Тренер посоветует нагрузку, но не изменит твои подходы.</p><button class="primary" data-action="adapt">Подобрать нагрузку</button>',
      )
    case 'adapt': {
      const key = planKey()
      btn.disabled = true
      btn.textContent = 'Анализирую…'
      try {
        const result = await (await api('plan?mood=' + mood, post({ Exercises: selectedNames() }))).json()
        if (planKey() === key) {
          plan = result
          save('ai', { key, plan })
        }
      } catch {
        toast('Не удалось получить ответ AI. План не изменён.')
      }
      if (btn.isConnected) dialog.close()
      break
    }
    case 'mood':
      try {
        $('.faces').inert = true
        plan = await (await api('plan?mood=' + i)).json()
        mood = i
        save('mood', { day: day(), score: i })
        save('ai', null)
        if (draft) toast('Новый план не изменяет начатую тренировку')
      } catch {
        toast('Не удалось обновить план')
      }
      break
    case 'start':
      if (!draft) createDraft()
      location.hash = 'workout'
      return
    case 'rest':
      return restSettings(i)
    case 'note': {
      const name = draft.groups[i].Name
      return modal(
        `<h2>Заметка</h2><p>${exerciseLabel(name)}</p><form id="note" data-i="${i}"><textarea aria-label="Заметка" maxlength="600" placeholder="Высота сиденья, хват, техника…">${esc(read('note:' + name) || '')}</textarea><small>Сохраняется для этого упражнения на устройстве.</small><button class="primary">Сохранить</button></form>`,
      )
    }
    case 'preset':
      $('#configure-rest').elements.minutes.value = Math.floor(i / 60)
      $('#configure-rest').elements.seconds.value = i % 60
      return
    case 'set-menu':
      return setMenu(i, Number(btn.closest('[data-set]').dataset.set))
    case 'pr-details':
      $('#pr-banner')?.classList.remove('show')
      return openRecordModal(Number(btn.dataset.group), Number(btn.dataset.set))
    case 'pr-to-set-menu':
      return setMenu(Number(btn.dataset.group), Number(btn.dataset.set))
    case 'set-type':
      row(btn).Type = btn.dataset.type
      save('draft', draft)
      dialog.close()
      break
    case 'delete-set': {
      const { group, set } = btn.closest('.set-menu').dataset
      draft.groups[group].rows.splice(Number(set), 1)
      save('draft', draft)
      dialog.close()
      break
    }
    case 'previous': {
      const group = draft.groups[btn.closest('[data-group]').dataset.group]
      const prev = previousRow(group, Number(btn.closest('[data-set]').dataset.set))
      Object.assign(row(btn), { Kg: prev.Kg, Reps: prev.Reps })
      save('draft', draft)
      break
    }
    case 'add': {
      const group = draft.groups[btn.closest('[data-group]').dataset.group]
      if (setCount() >= 150) return toast('В одной тренировке до 150 подходов')
      group.rows.push(newRow(group))
      fillWeights([group], true)
      save('draft', draft)
      break
    }
    case 'check': {
      const groupIdx = Number(btn.closest('[data-group]').dataset.group)
      const setIdx = Number(btn.closest('[data-set]').dataset.set)
      const group = draft.groups[groupIdx]
      const s = group.rows[setIdx],
        kg = String(s.Kg).replace(',', '.'),
        reps = Number(s.Reps)
      if (!validRow(s)) return toast('Вес 0–1000 кг, повторы 1–500')
      s.Kg = +kg
      s.Reps = reps
      s.done = !s.done
      s.finishedAt = s.done ? Date.now() : 0
      save('draft', draft)
      if (s.done) {
        const pr = liveBests().get(s)
        if (pr) showPRBanner(exerciseLabel(group.Name), recordDetails(group.Name, s, pr), groupIdx, setIdx)
      }
      break
    }
    case 'cancel':
      return modal(
        '<h2>Отменить изменения?</h2><p>Несохранённые изменения будут потеряны.</p><button class="primary" data-action="discard">Отменить изменения</button>',
      )
    case 'discard':
      dialog.close()
      draft = null
      save('draft', null)
      location.hash = 'home'
      return
    case 'finish':
      if (!completed().length) return toast('Отметь галочкой выполненные подходы')
      if (main.inert) return
      main.inert = true
      btn.disabled = true
      btn.textContent = 'Сохраняю…'
      try {
        await api(
          'journal',
          post({
            ID: draft.ID,
            Title: displayTitle(),
            Seconds: elapsed(),
            Mood: draft.Mood,
            Sets: completed(),
          }),
        )
        draft = null
        save('draft', null)
        dialog.close()
        location.hash = 'home'
        await load()
        toast('Тренировка сохранена')
      } catch {
        btn.disabled = false
        btn.textContent = 'Закончить'
        toast('Не удалось сохранить. Черновик на месте, попробуй ещё раз.')
      } finally {
        main.inert = false
      }
      return
    default:
      return builderAction(btn.dataset.action, i, btn)
  }
  render()
})
document.addEventListener('submit', async (e) => {
  e.preventDefault()
  if (e.target.id === 'auth-form') {
    const username = e.target.elements.username.value.trim()
    const password = e.target.elements.password.value
    const btn = e.target.querySelector('button[type="submit"]')
    btn.disabled = true
    authError = ''
    try {
      const res = await fetch('/api/auth/' + authMode, post({ Username: username, Password: password }))
      if (!res.ok) {
        authError = (await res.text()).trim() || 'Ошибка входа'
        return authScreen()
      }
      location.hash = 'home'
      await load()
      toast(authMode === 'register' ? 'Аккаунт создан' : `С возвращением, ${authUser}!`)
    } catch {
      authError = 'Нет связи с сервером'
      authScreen()
    }
    return
  }
  if (e.target.id === 'note') {
    save('note:' + draft.groups[e.target.dataset.i].Name, e.target.querySelector('textarea').value.trim())
    dialog.close()
    render()
    return
  }
  if (e.target.id === 'configure-rest') {
    const g = draft.groups[e.target.dataset.i]
    const { minutes, seconds } = e.target.elements
    save('rest:' + g.Name, Number(minutes.value) * 60 + Number(seconds.value))
    dialog.close()
    render()
    return
  }
  const input = e.target.querySelector('input'),
    q = input.value.trim()
  if (e.target.classList.contains('live-ask')) {
    if (q && !busy) {
      input.value = ''
      return adjustWeights(q, false, workoutTarget(q))
    }
    return
  }
  if (e.target.id === 'custom') return customExercise(q)
  if (e.target.id === 'profile') {
    save('name', q)
    save('bio', e.target.elements.bio.value.trim())
    save('nickname', e.target.elements.nickname.value.trim())
    dialog.close()
    render()
    return
  }
  if (!q || busy) return
  if (activeWorkout()) return adjustWeights(q)
  busy = true
  e.target.querySelector('button').disabled = true
  const log = $('#messages')
  log.insertAdjacentHTML('beforeend', `<p class="question">${esc(q)}</p><p>Подключаюсь…</p>`)
  let answer = '',
    buffer = '',
    done = false
  try {
    const response = await api(
      'chat?mood=' + mood + '&load=' + (plan.Rest ? 'rest' : plan.Light ? 'light' : 'heavy'),
      post({ Question: q, History: turns.slice(-20), Exercises: selectedNames() }),
    )
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      const lines = (buffer + chunk.value).split('\n')
      buffer = lines.pop()
      for (const line of lines) {
        const event = JSON.parse(line)
        if (event.error) throw Error(event.error)
        answer += event.delta || ''
        log.lastChild.textContent = event.status || brief(answer)
        done = !!event.done
      }
      log.lastChild.scrollIntoView({ block: 'center' })
    }
    if (!done) throw Error()
    turns = [...turns, { Question: q, Answer: brief(answer) }].slice(-50)
    save('turns', turns)
    input.value = ''
  } catch {
    toast('Нет ответа. Попробуй ещё раз.')
    log.lastChild.textContent =
      'Ответ не получен. Проверь ключ и доступ к модели в OpenCode. Сообщение осталось в поле ввода.'
  } finally {
    busy = false
    if ($('#ask')) $('#ask button').disabled = false
    if (done && page() === 'coach') {
      render()
      $('#messages p:last-child')?.scrollIntoView({ block: 'center' })
    }
  }
})
window.onhashchange = () => {
  if (page() !== 'exercises') {
    selected.clear()
    Object.assign(filters, { search: '', muscle: '', equipment: '' })
  }
  dialog.close()
  render()
  window.scrollTo(0, 0)
}
load()
