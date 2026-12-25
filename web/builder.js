let catalog = [],
  savedTemplates = []
const selected = new Set()
const filters = { search: '', muscle: '', equipment: '' }
const templates = () => savedTemplates
function saveTemplates(list) {
  savedTemplates = list
  save('templates', list)
  api('templates', post(list)).catch(() => {})
}
// Existing sets, templates and rest preferences use the original exercise name.
const exerciseKey = (x) => x.key ?? x.name
const exerciseByName = (name) => catalog.find((x) => exerciseKey(x) === name)
const exerciseLabel = (name) => esc(exerciseByName(name)?.name ?? name)
const selectedNames = () => draft?.groups.map((g) => g.Name) || []
const uid = () => Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
const setCount = () => draft?.groups.reduce((n, g) => n + g.rows.length, 0) || 0
const displayTitle = () => draft.title.trim() || 'Моя тренировка'

function createDraft(template = false, source) {
  draft = {
    ID: uid(),
    title: source?.title || '',
    start: Date.now(),
    Mood: mood,
    groups: structuredClone(source?.groups || []),
    template,
    templateID: template ? source?.id : undefined,
  }
  fillWeights(draft.groups)
  save('draft', draft)
}

function program() {
  const list = templates()
  return `<section class="program">
    <div class="row"><h2>Программы</h2><a class="link" href="#records">${icon('cup')} Рекорды</a></div>
    <div class="pair"><button data-action="new-template">${icon('clipboard')}Новая программа</button><a href="#exercises">${icon('search')}Обзор</a></div>
    <details open class="my-programs"><summary>Мои программы (${list.length})</summary>
    ${
      list
        .map(
          (t, i) => `<article class="saved" data-program="${i}">
      <div class="row"><h3>${esc(t.title)}</h3><button class="options" data-action="template-menu" aria-label="Настроить программу" data-i="${i}">•••</button></div>
      <p>${t.groups.map((g) => exerciseLabel(g.Name)).join(', ')}</p>
      <button class="primary" data-action="use-template" data-i="${i}">Начать программу</button></article>`,
        )
        .join('') ||
      `<button class="empty" data-action="new-template">${icon('stack')}<div>Собери первую программу<small>Выбери упражнения и задай подходы</small></div>${icon('right')}</button>`
    }
    </details>
    <div class="row library-title"><h2>Упражнения</h2><a class="link" href="#exercises">Все ${catalog.length} ${icon('right')}</a></div>
    <div class="gallery">${catalog
      .slice(0, 8)
      .map(
        (x, i) =>
          `<button data-action="exercise-info" data-i="${i}"><b>${esc(x.name)}</b><small>${x.muscle}</small></button>`,
      )
      .join('')}</div>
  </section>`
}

function moveProgram(from, to) {
  const list = [...templates()]
  if (from === to || !list[from] || !list[to]) return
  list.splice(to, 0, list.splice(from, 1)[0])
  saveTemplates(list)
  render()
}

// Keep normal scrolling until a deliberate hold on the card, not its buttons.
let hold, moving
document.addEventListener(
  'touchstart',
  (e) => {
    clearTimeout(hold)
    const card = e.target.closest('[data-program]')
    if (!card || e.target.closest('button') || e.touches.length !== 1) return
    hold = setTimeout(() => {
      moving = card
      card.classList.add('moving')
      navigator.vibrate?.(20)
    }, 450)
  },
  { passive: true },
)
document.addEventListener(
  'touchmove',
  (e) => {
    clearTimeout(hold)
    if (!moving) return
    if (e.cancelable) e.preventDefault()
    const y = e.touches[0].clientY
    if (y < 80 || y > innerHeight - 105) window.scrollBy(0, y < 80 ? -14 : 14)
    for (const card of document.querySelectorAll('[data-program]')) {
      if (card === moving) continue
      const rect = card.getBoundingClientRect()
      if (y < rect.top || y > rect.bottom) continue
      if (y < rect.top + rect.height / 2) card.before(moving)
      else card.after(moving)
      break
    }
  },
  { passive: false },
)
function endMove(e) {
  clearTimeout(hold)
  if (!moving) return
  const card = moving
  moving = null
  card.classList.remove('moving')
  if (e.type === 'touchcancel') return render()
  moveProgram(
    Number(card.dataset.program),
    Array.from(document.querySelectorAll('[data-program]')).indexOf(card),
  )
}
document.addEventListener('touchend', endMove)
document.addEventListener('touchcancel', endMove)

function library() {
  const filter = (key, label) =>
    `<select aria-label="${label}" data-filter="${key}"><option value="">${label}</option>${Array.from(
      new Set(catalog.map((x) => x[key])),
    )
      .sort()
      .map((s) => `<option ${filters[key] === s ? 'selected' : ''}>${s}</option>`)
      .join('')}</select>`
  return `<div class="heading row"><h1>Упражнения</h1><button class="link" data-action="custom">${icon('plus')} Своё</button></div>
  <div class="searchbar">
    <input type="search" aria-label="Поиск упражнений" placeholder="Поиск упражнений" value="${esc(filters.search)}" data-filter="search">
    <div class="row">${filter('muscle', 'Все мышцы')}${filter('equipment', 'Инвентарь')}</div>
  </div>
  <div id="results"></div>
  <div class="finish picker"><a href="${draft ? '#workout' : '#today'}">Назад</a><button class="primary" data-action="insert"></button></div>`
}

function updatePicker() {
  const button = $('[data-action="insert"]')
  button.disabled = !selected.size
  button.textContent = selected.size ? `Добавить (${selected.size})` : 'Выбери упражнения'
}
const normalize = (s) => s.toLowerCase().replaceAll('ё', 'е').trim()
function results() {
  const words = normalize(filters.search).split(/\s+/)
  const used = new Set(selectedNames())
  let n = 0
  const rows = catalog
    .map((x, i) => {
      if (
        (filters.muscle && filters.muscle !== x.muscle) ||
        (filters.equipment && filters.equipment !== x.equipment)
      )
        return ''
      const text = normalize([x.name, x.key, x.en, x.muscle, x.equipment].join(' '))
      if (!words.every((word) => text.includes(word))) return ''
      const added = used.has(exerciseKey(x))
      n++
      return `<div class="choice">
      <button class="info" data-action="exercise-info" data-i="${i}" aria-label="Результаты: ${esc(x.name)}">${icon('graph')}</button>
      <button data-action="select" data-i="${i}" aria-pressed="${selected.has(i) || added}" ${added ? 'disabled' : ''}>
      <div>${esc(x.name)}<small>${x.muscle} · ${x.equipment}</small></div><span>${icon('check')}</span></button></div>`
    })
    .join('')
  $('#results').innerHTML =
    `<small>Найдено: ${n} · Нажми на график для просмотра результатов</small>` +
    (rows || '<p>Ничего не найдено. Измени фильтры или добавь своё упражнение.</p>')
  updatePicker()
}
function exerciseLineChart(key) {
  const points = journal
    .flatMap((w) => {
      const sets = w.Sets.filter((s) => s.Type !== 'warmup' && s.Name === key)
      if (!sets.length) return []
      const top = sets.reduce((b, s) => (s.Kg > b.Kg || (s.Kg === b.Kg && s.Reps > b.Reps) ? s : b))
      return [{ kg: top.Kg, reps: top.Reps, date: w.Date, title: w.Title || 'Тренировка' }]
    })
    .slice(0, 10)
    .reverse()
  if (!points.length) return ''
  const W = 320,
    H = 148,
    padX = 28,
    topY = 30,
    botY = 118
  const kgs = points.map((p) => p.kg)
  const min = Math.min(...kgs),
    max = Math.max(...kgs)
  const span = max - min
  const coords = points.map((p, idx) => {
    const x = points.length === 1 ? W / 2 : padX + (idx / (points.length - 1)) * (W - padX * 2)
    const y = span === 0 ? (topY + botY) / 2 : botY - ((p.kg - min) / span) * (botY - topY)
    return { ...p, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, n: idx + 1 }
  })
  const line = coords.map((c) => `${c.x},${c.y}`).join(' ')
  const area = `${coords[0].x},${botY} ${line} ${coords.at(-1).x},${botY}`
  return `<div class="ex-chart">
    <div class="row"><small>Макс. вес по тренировкам</small><b>${fmt(max)} кг</b></div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="График максимального веса по тренировкам">
      <defs>
        <linearGradient id="exGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#2fbaff" stop-opacity="0.32"/>
          <stop offset="100%" stop-color="#2fbaff" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <line class="ex-grid" x1="12" y1="${topY}" x2="${W - 12}" y2="${topY}"/>
      <line class="ex-grid" x1="12" y1="${(topY + botY) / 2}" x2="${W - 12}" y2="${(topY + botY) / 2}"/>
      <line class="ex-grid" x1="12" y1="${botY}" x2="${W - 12}" y2="${botY}"/>
      ${coords.length > 1 ? `<polygon points="${area}" fill="url(#exGrad)"/><polyline class="ex-line" points="${line}"/>` : ''}
      ${coords
        .map(
          (c) => `<g class="ex-point">
        <title>Тренировка #${c.n} (${date(c.date)}): ${fmt(c.kg)} кг × ${c.reps}</title>
        <circle class="ex-dot" cx="${c.x}" cy="${c.y}" r="4.5"/>
        <text class="ex-val" x="${c.x}" y="${c.y - 10}" text-anchor="middle">${fmt(c.kg)}</text>
        <text class="ex-num" x="${c.x}" y="${botY + 18}" text-anchor="middle">#${c.n}</text>
      </g>`,
        )
        .join('')}
    </svg>
  </div>`
}
function exerciseInfo(i) {
  const x = catalog[i]
  if (!x) return toast('Упражнения больше нет в каталоге')
  const key = exerciseKey(x)
  const previous = previousSets(key)
  modal(`<h2>${esc(x.name)}</h2><small>${x.muscle} · ${x.equipment}</small>
    <p>${
      previous.length
        ? 'Последний раз: ' + previous.map((s) => `${s.Kg} кг × ${s.Reps}`).join(', ')
        : 'Ещё нет результатов'
    }</p>
    ${exerciseLineChart(key)}
    ${previous.length ? `<button class="progress-link" data-action="open-exercise-progress" data-name="${esc(key)}">${icon('graph')} Прогресс упражнения ${icon('right')}</button>` : ''}
    ${recordBook.has(key) ? `<details class="personal"><summary>Личные рекорды</summary>${recordStats(key)}</details>` : ''}
    ${selectedNames().includes(key) ? '' : `<button class="primary" data-action="pick-exercise" data-i="${i}">${selected.has(i) ? 'Снять выбор' : page() === 'exercises' ? 'Выбрать' : 'Добавить в тренировку'}</button>`}`)
}
function toggle(i) {
  if (selected.has(i)) selected.delete(i)
  else selected.add(i)
}
function previousSets(name) {
  const last = journal.find((w) => w.Sets.some((s) => s.Name === name))
  return last ? last.Sets.filter((s) => s.Name === name) : []
}

// A warm-up before a working set must not shift its previous weight.
function previousRow(group, index, previous = previousSets(group.Name)) {
  const warmup = group.rows[index]?.Type === 'warmup'
  const position = group.rows.slice(0, index).filter((s) => (s.Type === 'warmup') === warmup).length
  return previous.filter((s) => (s.Type === 'warmup') === warmup)[position]
}
function newRow(group) {
  const source = previousRow(group, group.rows.length) ?? group.rows.at(-1)
  return { Type: 'normal', Kg: source?.Kg ?? 0, Reps: source?.Reps ?? (plan.Light ? 8 : 10), done: false }
}

function insert() {
  if (setCount() + selected.size > 150) return toast('В одной тренировке до 150 подходов')
  if (!draft) createDraft()
  for (const i of selected) {
    const Name = exerciseKey(catalog[i])
    if (selectedNames().includes(Name)) continue
    const group = { Name, rows: [] }
    group.rows.push(newRow(group))
    fillWeights([group])
    draft.groups.push(group)
  }
  selected.clear()
  save('draft', draft)
  location.hash = 'workout'
}
function customExercise(q) {
  if (!q) return
  if (new TextEncoder().encode(q).length > 160) {
    $('#custom input').setCustomValidity('Сократи название упражнения')
    $('#custom input').reportValidity()
    $('#custom input').oninput = (e) => e.target.setCustomValidity('')
    return
  }
  let i = catalog.findIndex((x) => [x.name, exerciseKey(x)].some((name) => normalize(name) === normalize(q)))
  if (i < 0) {
    const x = { name: q, en: '', muscle: 'Мои', equipment: 'Своё' }
    save('custom', [...(read('custom') || []), x])
    i = catalog.push(x) - 1
  }
  dialog.close()
  if (!selectedNames().includes(exerciseKey(catalog[i]))) selected.add(i)
  Object.assign(filters, { search: q, muscle: '', equipment: '' })
  render()
}
function storeTemplate() {
  if (!draft.title.trim()) {
    $('#title').focus()
    return toast('Введи название программы')
  }
  if (!draft.groups.length) return toast('Сначала добавь упражнение')
  if (draft.groups.some((g) => !g.rows.length)) return toast('Добавь хотя бы один сет в каждое упражнение')
  const t = { id: draft.templateID || uid(), title: displayTitle(), groups: structuredClone(draft.groups) }
  for (const g of t.groups) {
    for (const s of g.rows) {
      if (!validRow(s)) return toast('Проверь вес и повторы')
      s.Kg = Number(String(s.Kg).replace(',', '.'))
      s.Reps = Number(s.Reps)
      s.done = false
      delete s.finishedAt
      delete s.undo
      delete s.cycleKg
      delete s.cycleLight
    }
  }
  const list = [...templates()]
  const index = list.findIndex((item) => item.id === t.id)
  if (index === -1) list.unshift(t)
  else list[index] = t
  saveTemplates(list)
  if (draft.template) {
    draft = null
    save('draft', null)
    location.hash = 'today'
  } else {
    draft.templateID = t.id
    save('draft', draft)
  }
  toast('Программа сохранена')
}
function validRow(s) {
  const kg = String(s.Kg).replace(',', '.'),
    reps = Number(s.Reps)
  return /^\d+(\.\d{1,2})?$/.test(kg) && +kg <= 1000 && Number.isInteger(reps) && reps >= 1 && reps <= 500
}
function groupMenu(i) {
  const g = draft.groups[i]
  const option = (k, label) => `<button data-action="${k}" data-i="${i}">${label}</button>`
  modal(`<h2>${exerciseLabel(g.Name)}</h2><div class="menu">
    ${i > 0 ? option('up', 'Поднять выше') : ''}
    ${i < draft.groups.length - 1 ? option('down', 'Опустить ниже') : ''}
    ${option('remove', 'Убрать упражнение')}</div>`)
}
function builderAction(action, i, btn) {
  switch (action) {
    case 'custom':
      return modal(
        `<h2>Своё упражнение</h2><form id="custom"><input aria-label="Название упражнения" required maxlength="60" placeholder="Название упражнения" value="${esc(filters.search.slice(0, 60))}"><button class="primary">Создать</button></form>`,
      )
    case 'exercise-info':
      return exerciseInfo(i)
    case 'pick-exercise':
      dialog.close()
      toggle(i)
      if (page() !== 'exercises') return insert()
      results()
      return
    case 'select':
      toggle(i)
      btn.setAttribute('aria-pressed', String(selected.has(i)))
      return updatePicker()
    case 'insert':
      return insert()
    case 'template-menu':
      return modal(`<h2>${esc(templates()[i].title)}</h2><div class="menu">
        <button data-action="edit-template" data-i="${i}">Редактировать</button>
        ${i > 0 ? `<button data-action="program-up" data-i="${i}">Поднять выше</button>` : ''}
        ${i < templates().length - 1 ? `<button data-action="program-down" data-i="${i}">Опустить ниже</button>` : ''}
        <button data-action="delete-template" data-i="${i}">Удалить программу</button></div>`)
    case 'program-up':
    case 'program-down':
      dialog.close()
      return moveProgram(i, i + (action === 'program-up' ? -1 : 1))
    case 'delete-template':
      return modal(
        `<h2>Удалить программу?</h2><p>${esc(templates()[i].title)}</p><button class="primary" data-action="confirm-delete" data-i="${i}">Удалить</button>`,
      )
    case 'confirm-delete':
      saveTemplates(templates().filter((_, j) => j !== i))
      dialog.close()
      return render()
    case 'new-template':
    case 'edit-template':
    case 'use-template':
      dialog.close()
      if (draft) return toast('Сначала заверши или отмени текущий черновик')
      createDraft(action !== 'use-template', templates()[i])
      location.hash = 'workout'
      if (!draft.template && autoEnabled() && plan.Online && read('autoAI')) {
        scope = '*'
        adjustWeights('Подбери веса по результатам и самочувствию', true)
      }
      return
    case 'store':
      return storeTemplate()
    case 'group-menu':
      return groupMenu(i)
    case 'remove':
      return modal(
        `<h2>Убрать упражнение?</h2><p>${exerciseLabel(draft.groups[i].Name)} и все его подходы будут убраны.</p><button class="primary" data-action="confirm-remove" data-i="${i}">Убрать</button>`,
      )
    case 'confirm-remove':
      draft.groups.splice(i, 1)
      dialog.close()
      break
    case 'up':
    case 'down':
      draft.groups.splice(i + (action === 'up' ? -1 : 1), 0, draft.groups.splice(i, 1)[0])
      dialog.close()
      break
    default:
      return
  }
  save('draft', draft)
  render()
}
