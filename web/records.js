const recordBook = new Map()
const historicalBests = new Map()
const setVolume = (s) => (Math.round(s.Kg * 100) * s.Reps) / 100

// Compare the best sets of one workout with the previous completed workouts.
// A live preview uses a copy so undoing a checkmark never changes the baseline.
function scoreExercise(rows, previous, when, awards) {
  const best = { ...previous, reps: new Map(previous?.reps) }
  for (const s of rows) {
    if (s.Type === 'warmup') continue
    const entry = { set: s, when }
    if (s.Kg > (best.weight?.set.Kg ?? 0)) best.weight = entry
    if (setVolume(s) > (best.volume ? setVolume(best.volume.set) : 0)) best.volume = entry
    if (s.Reps > (best.reps.get(s.Kg)?.set.Reps ?? 0)) best.reps.set(s.Kg, entry)
  }
  function award(entry, label) {
    if (!awards.has(entry.set)) awards.set(entry.set, [])
    awards.get(entry.set).push(label)
  }
  if (best.weight !== previous?.weight) award(best.weight, 'Вес')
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
