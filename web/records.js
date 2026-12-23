const recordBook = new Map()
const historicalBests = new Map()
const setVolume = (s) => (Math.round(s.Kg * 100) * s.Reps) / 100
const set1RM = (s) => (s.Reps <= 1 ? s.Kg : Math.round(s.Kg * (1 + s.Reps / 30) * 2) / 2)

// Compare the best sets of one workout with the previous completed workouts.
// A live preview uses a copy so undoing a checkmark never changes the baseline.
function scoreExercise(rows, previous, when, awards) {
  const best = { ...previous, reps: new Map(previous?.reps) }
  for (const s of rows) {
    if (s.Type === 'warmup') continue
    const entry = { set: s, when }
    if (s.Kg > (best.weight?.set.Kg ?? 0)) best.weight = entry
    if (set1RM(s) > (best.rm ? set1RM(best.rm.set) : 0)) best.rm = entry
    if (setVolume(s) > (best.volume ? setVolume(best.volume.set) : 0)) best.volume = entry
    if (s.Reps > (best.reps.get(s.Kg)?.set.Reps ?? 0)) best.reps.set(s.Kg, entry)
  }
  function award(entry, label) {
    if (!awards.has(entry.set)) awards.set(entry.set, [])
    awards.get(entry.set).push(label)
  }
  if (best.weight !== previous?.weight) award(best.weight, 'Вес')
  if (best.rm !== previous?.rm) award(best.rm, '1RM')
  if (best.volume !== previous?.volume) award(best.volume, 'Объём')
  for (const [kg, entry] of best.reps) {
    const old = previous?.reps.get(kg)
    if (entry !== old && (old || kg === 0)) award(entry, 'Повторы')
  }
  return best
}

function indexRecords(workouts) {
  recordBook.clear()
  historicalBests.clear()
  for (const workout of [...workouts].reverse()) {
    const groups = new Map()
    for (const s of workout.Sets) {
      if (s.Type === 'warmup') continue
      if (!groups.has(s.Name)) groups.set(s.Name, [])
      groups.get(s.Name).push(s)
    }
    for (const [name, sets] of groups) {
      recordBook.set(name, scoreExercise(sets, recordBook.get(name), workout.Date, historicalBests))
    }
  }
}

function liveBests() {
  const awards = new Map()
  for (const g of draft.groups) {
    scoreExercise(
      g.rows.filter((s) => s.done),
      recordBook.get(g.Name),
      null,
      awards,
    )
  }
  return awards
}

function recordBadge(labels) {
  return labels ? `<span class="record-badge" title="Рекорд · ${labels.join(' · ')}">${icon('cup')} ${labels.join(' · ')}</span>` : ''
}

function recordDetails(name, set, labels) {
  const prev = recordBook.get(name)
  const items = []
  const diff = (now, old, unit) => {
    if (!old || now <= old) return ''
    return `↑ ${fmt(Math.round((now - old) * 100) / 100)}${unit}`
  }
  if (labels.includes('Вес')) {
    items.push({
      title: 'Самый большой вес',
      value: `${fmt(set.Kg)} кг`,
      delta: diff(set.Kg, prev?.weight?.set.Kg, ' кг'),
    })
  }
  if (labels.includes('1RM')) {
    const rm = set1RM(set)
    items.push({
      title: 'Лучший 1RM',
      value: `${fmt(rm)} кг`,
      delta: diff(rm, prev?.rm ? set1RM(prev.rm.set) : 0, ' кг'),
    })
  }
  if (labels.includes('Объём')) {
    const vol = setVolume(set)
    items.push({
      title: 'Лучший объём',
      value: `${fmt(vol)} кг`,
      delta: diff(vol, prev?.volume ? setVolume(prev.volume.set) : 0, ' кг'),
    })
  }
  if (labels.includes('Повторы')) {
    const oldReps = prev?.reps?.get(set.Kg)?.set.Reps ?? 0
    items.push({
      title: 'Лучшие повторы',
      value: `${set.Reps} повт.`,
      delta: diff(set.Reps, oldReps, ' повт.'),
    })
  }
  return items
}

function openRecordModal(groupIdx, setIdx) {
  const group = draft?.groups[groupIdx]
  const s = group?.rows[setIdx]
  if (!s) return
  const pr = liveBests().get(s)
  if (!pr) return setMenu(groupIdx, setIdx)
  const items = recordDetails(group.Name, s, pr)
  modal(`<div class="pr-sheet">
    <div class="pr-head"><h2>Новый рекорд</h2><small>${exerciseLabel(group.Name)}</small></div>
    <div class="pr-card">${items
      .map(
        (it) => `<div class="pr-item">
      <span class="pr-cup-icon">${icon('cup')}</span>
      <div class="pr-meta"><strong>${it.title}</strong><small>За всё время</small></div>
      <div class="pr-val"><span>${it.value}</span>${it.delta ? `<b class="pr-delta">${it.delta}</b>` : ''}</div>
    </div>`,
      )
      .join('')}</div>
    <button class="link pr-edit-link" data-action="pr-to-set-menu" data-group="${groupIdx}" data-set="${setIdx}">Изменить тип или удалить сет</button>
  </div>`)
}

let prBannerTimer
function showPRBanner(exerciseTitle, items, groupIdx, setIdx) {
  if (!items.length) return
  const first = items.find((x) => x.title === 'Лучший 1RM') || items[0]
  let el = $('#pr-banner')
  if (!el) {
    el = document.createElement('button')
    el.id = 'pr-banner'
    el.className = 'pr-banner'
    document.body.appendChild(el)
  }
  el.dataset.action = 'pr-details'
  el.dataset.group = groupIdx
  el.dataset.set = setIdx
  el.innerHTML = `<span class="pr-banner-icon">${icon('gym')}</span><div><strong>${exerciseTitle}</strong><small>${icon('cup')} ${first.title} — ${first.value}</small></div>`
  el.classList.remove('show')
  void el.offsetWidth
  el.classList.add('show')
  clearTimeout(prBannerTimer)
  prBannerTimer = setTimeout(() => el.classList.remove('show'), 3800)
}

function recordStats(name) {
  const best = recordBook.get(name)
  if (!best) return ''
  const line = (label, value, entry) =>
    `<div class="row"><span>${label}<small>${date(entry.when, { day: 'numeric', month: 'short', year: 'numeric' })}</small><b>${value}</b></div>`
  return `<div class="record-stats">
    ${best.weight ? line('Макс. вес', `${best.weight.set.Kg} кг × ${best.weight.set.Reps}`, best.weight) : ''}
    ${best.volume ? line('Объём за сет', `${setVolume(best.volume.set)} кг`, best.volume) : ''}
    <small>Повторы по весам</small>
    ${Array.from(best.reps)
      .sort(([a], [b]) => b - a)
      .map(([kg, entry]) => line(kg ? `${kg} кг` : 'Без веса', `${entry.set.Reps} повт.`, entry))
      .join('')}
  </div>`
}

function recordList() {
  return `<div class="heading row"><h1>Рекорды</h1><a class="link" href="#journal">К дневнику</a></div>
    <p>Лучшие результаты без разминочных сетов.</p>
    ${
      Array.from(recordBook, ([name, best]) => {
        const entry = best.weight || best.reps.get(0)
        return `<details class="panel personal"><summary>${exerciseLabel(name)}<small>${icon('cup')} ${entry.set.Kg} кг × ${entry.set.Reps}</small></summary>${recordStats(name)}<button class="progress-link" data-action="open-exercise-progress" data-name="${esc(name)}">${icon('graph')} Прогресс упражнения ${icon('right')}</button></details>`
      }).join('') || '<p>Заверши тренировку с рабочими сетами, чтобы увидеть первые рекорды.</p>'
    }`
}
