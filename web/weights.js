let scope = ''
const activeWorkout = () => draft && !draft.template && draft.groups.length > 0
const weightRows = () => draft.groups.flatMap((g) => g.rows.map((row) => ({ row, name: g.Name })))
const kilos = (s) => Number(String(s.Kg).replace(',', '.'))
const roundWeight = (n) => Math.round(n * 100) / 100
const autoEnabled = () => read('autoWeights') !== false
const cycleLabel = () =>
  `${plan.Rest ? 'Отдых' : plan.Light ? 'Лёгкая неделя' : 'Тяжёлая неделя'} · ${plan.Week}/2`

// The cycle starts on the first logged Monday (UTC), as in coach.go.
function cycleMonday(date) {
  const d = new Date(date)
  d.setUTCHours(0, 0, 0, 0)
  return d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
}
function workingBaseline(name) {
  if (!journal.length) return []
  const start = cycleMonday(journal.at(-1).Date)
  for (const workout of journal) {
    const week = (cycleMonday(workout.Date) - start) / 604800000
    if (week % 2 === 1 || workout.Mood <= 2) continue
    const sets = workout.Sets.filter((s) => s.Name === name && s.Type !== 'warmup')
    if (sets.length) return sets
  }
  return []
}
function cycleWeight(last, current, goal, reducedAlready) {
  const kg = last?.Kg ?? current
  if (plan.Light) return !last && reducedAlready ? current : Math.floor(kg * 8) / 10
  if (last && mood >= 4 && last.Reps >= Math.max(12, goal) && last.Type !== 'failure' && last.Type !== 'drop')
    return roundWeight(kg + Math.min(2.5, Math.floor(kg * 0.05 * 4) / 4))
  return kg
}

function fillWeights(groups, onlyLast = false) {
  if (draft.template) return
  for (const g of groups) {
    const previous = previousSets(g.Name)
    const baseline = workingBaseline(g.Name)
    g.rows.forEach((s, index) => {
      if ((onlyLast && index !== g.rows.length - 1) || s.done) return
      const last = previousRow(g, index, previous)
      const goal = Number(s.Reps)
      if (last) s.Reps = last.Reps
      if (!autoEnabled() || plan.Rest || s.Type === 'warmup') return
      if (onlyLast && !last) return
      const base = previousRow(g, index, baseline)
      s.Kg = cycleWeight(base, last?.Kg ?? kilos(s), goal, !!last)
      s.cycleKg = s.Kg
      s.cycleLight = plan.Light
    })
  }
}

function coachControls() {
  if (!activeWorkout()) return ''
  if (scope !== '*' && !draft.groups.some((g) => g.Name === scope)) scope = draft.groups[0].Name
  return `<section class="panel controls">
    <div class="row"><h3>Рабочие веса</h3><a href="#workout">К сетам ${icon('right')}</a></div>
    <select aria-label="Какие веса менять" id="scope">
    ${draft.groups.map((g) => `<option value="${esc(g.Name)}" ${scope === g.Name ? 'selected' : ''}>${exerciseLabel(g.Name)}</option>`).join('')}
    <option value="*" ${scope === '*' ? 'selected' : ''}>Вся тренировка</option></select>
    <div id="current-weights">${currentWeights()}</div>
    <div class="weight-actions"><button data-action="adjust" data-command="Тяжело">Тяжело −10%</button><button data-action="adjust" data-command="Легко">Легко +2,5%</button></div>
    ${plan.Online ? '<button class="primary" data-action="auto-ai">Подобрать веса с AI</button>' : ''}
    ${draft.undoWeights ? '<button class="link" data-action="undo-weights">Отменить корректировку</button>' : ''}
    <small>Меняются только оставшиеся сеты, кроме разминки. Например: «поставь 40 кг», «снизь на 5%».</small>
    </section>`
}
function currentWeights() {
  return draft.groups
    .filter((g) => scope === '*' || scope === g.Name)
    .map((g) => {
      const rows = g.rows.filter((s) => !s.done && s.Type !== 'warmup')
      return `<small>${scope === '*' ? exerciseLabel(g.Name) + ': ' : ''}${rows.length ? rows.map((s) => `${fmt(kilos(s))} кг`).join(' · ') : 'Нет оставшихся рабочих сетов'}</small>`
    })
    .join('')
}
function initialSettings() {
  return `<label class="weight-toggle"><input type="checkbox" id="auto-weights" ${autoEnabled() ? 'checked' : ''}>Автовеса при старте</label>
    <small>По прошлым сетам и самочувствию. Новым упражнениям укажи начальный вес вручную.</small>
    ${plan.Online && autoEnabled() ? `<label class="weight-toggle"><input type="checkbox" id="auto-ai" ${read('autoAI') ? 'checked' : ''}>Уточнять веса с AI при запуске программы</label><small>Сеты, самочувствие, последние сообщения и до 6 тренировок будут отправлены в OpenCode.</small>` : ''}`
}
function snapshot() {
  return weightRows().map(({ row, name }) => ({
    Name: name,
    Kg: kilos(row),
    Reps: Number(row.Reps),
    Type: row.Type || 'normal',
    Done: row.done,
  }))
}
function undoWeights() {
  for (const { row } of weightRows()) {
    if (!row.done && row.Type !== 'warmup' && row.undo && kilos(row) === row.undo.after)
      row.Kg = row.undo.before
    delete row.undo
  }
  delete draft.undoWeights
  save('draft', draft)
  render()
}
let pendingCoach = null
function workoutTarget(question) {
  const names = selectedNames()
  const text = normalize(question)
  if (/вс[еюя] (?:тренировк|упражнен)|во всех упражнениях/.test(text)) return ''
  const labels = (name) => [name, exerciseByName(name)?.name].filter(Boolean).map(normalize)
  const matches = names.filter((name) => labels(name).some((label) => text.includes(label)))
  if (matches.length === 1) return matches[0]
  const words = text.match(/[а-яa-z]{3,}/g) || []
  const scores = names.map((name) =>
    Math.max(
      ...labels(name).map((label) => {
        const tokens = label.match(/[а-яa-z]{3,}/g) || []
        return tokens.filter((token) =>
          words.some((word) => word.startsWith(token.slice(0, Math.max(3, token.length - 2)))),
        ).length
      }),
    ),
  )
  const best = Math.max(...scores)
  if (best && scores.filter((score) => score === best).length === 1) return names[scores.indexOf(best)]
  const latest = weightRows()
    .filter(({ row }) => row.done)
    .sort((a, b) => b.row.finishedAt - a.row.finishedAt)[0]
  const recent = turns.findLast((t) => t.workout === draft.ID && names.includes(t.exercise))
  if (
    recent &&
    recent.at > (latest?.row.finishedAt || 0) &&
    /^(а |тогда |ещ[её] |теперь |там |на н[её]м )/.test(text)
  )
    return recent.exercise
  return latest?.name ?? recent?.exercise ?? names[0]
}
function openCoach() {
  modal(`<h2>Тренер</h2><div id="live-chat">
    <div class="row"><b>${cycleLabel()}</b>${plan.Rest ? '' : '<button class="link" data-action="cycle-weights">Подобрать веса</button>'}</div>
    <small>${plan.Online ? 'OpenCode учитывает сеты и дневник.' : 'Локально: «тяжело», «легко», «−5 кг».'} Может изменить оставшиеся веса.</small>
    <div class="live-log" role="log"></div>
    <form class="live-ask"><input aria-label="Вопрос тренеру" maxlength="700" required placeholder="Напиши тренеру…"><button class="primary" aria-label="Отправить тренеру">${icon('arrow')}</button></form>
  </div>`)
  refreshCoach()
}
function refreshCoach() {
  const thread = turns.filter((t) => t.workout === draft.ID)
  const log = $('.live-log')
  log.innerHTML =
    thread
      .map(
        (t) =>
          `<small>${t.exercise ? exerciseLabel(t.exercise) : 'Вся тренировка'}</small><p class="question">${esc(t.Question)}</p><p>${esc(t.Answer)}</p>${(t.weights || []).map((line) => `<p class="assigned-kg">${esc(line)}</p>`).join('')}`,
      )
      .join('') +
    (pendingCoach?.id === draft.ID
      ? `<p class="question">${esc(pendingCoach.question)}</p><p>Смотрю подходы…</p>`
      : !thread.length
        ? '<p>Как дался подход?</p>'
        : '') +
    (draft.undoWeights ? '<button class="link" data-action="undo-weights">Вернуть прежний вес</button>' : '')
  log.scrollTop = log.scrollHeight
  $('.live-ask button').disabled = busy
  const pick = $('[data-action="cycle-weights"]')
  if (pick) pick.disabled = busy
}
function plannedRows(before, target) {
  const rows = weightRows()
  const baselines = new Map(draft.groups.map((g) => [g.Name, workingBaseline(g.Name)]))
  const positions = new Map()
  return before.map((s, index) => {
    if (s.Type === 'warmup' || (target && s.Name !== target)) return s
    const pos = positions.get(s.Name) || 0
    positions.set(s.Name, pos + 1)
    if (s.Done) return s
    const base = baselines.get(s.Name)[pos]
    const row = rows[index].row
    const suggested =
      row.cycleLight === plan.Light && row.cycleKg ? row.cycleKg : cycleWeight(base, s.Kg, s.Reps, false)
    // A second request must not apply the deload twice or override a lighter correction.
    const kg = plan.Light && s.Kg > 0 ? Math.min(s.Kg, suggested || s.Kg) : suggested || s.Kg
    return { ...s, Kg: kg }
  })
}
function weightSummary(rows, target) {
  const grouped = new Map()
  for (const { row, name } of rows) {
    if (row.done || row.Type === 'warmup' || (target && target !== name)) continue
    if (!grouped.has(name)) grouped.set(name, [])
    grouped.get(name).push(kilos(row) ? fmt(kilos(row)) : '—')
  }
  return Array.from(
    grouped,
    ([name, values]) => `${exerciseByName(name)?.name ?? name}: ${values.join(' / ')} кг`,
  )
}
async function adjustWeights(question, automatic = false, inlineTarget) {
  if (busy || !activeWorkout()) return
  const id = draft.ID,
    before = snapshot(),
    requestPlan = plan
  if (!weightRows().every(({ row }) => validRow(row))) return toast('Сначала проверь вес и повторы в сетах')
  const target = inlineTarget ?? (scope === '*' ? '' : scope)
  const fitting =
    !plan.Rest &&
    (automatic ||
      /(?:подбер[иу]|подобрать|распиши|расставь|проставь|посоветуй|како[йм]|каки[емх])[^.!?]{0,32}вес|сколько (?:кг|килограмм|ставить|вешать)/i.test(
        question,
      ))
  const proposed = fitting ? plannedRows(before, target) : before
  const group = draft.groups.find((g) => g.Name === target)
  const last = group?.rows.filter((s) => s.done).sort((a, b) => b.finishedAt - a.finishedAt)[0]
  const history = turns
    .filter((t) => t.workout === id)
    .slice(-39)
    .map((t) => ({
      Question: t.exercise ? `${t.exercise}: ${t.Question}` : t.Question,
      Answer: t.Answer,
    }))
  if (last)
    history.push({
      Question: `Контекст тренировки: последний выполненный сет — ${target}, ${kilos(last)} кг × ${last.Reps}, ${last.Type || 'normal'}. Нужен короткий совет для следующего действия.`,
      Answer: '',
    })
  pendingCoach = { id, target, question }
  busy = true
  render()
  try {
    const res = await api(
      'weights',
      post({
        Mood: mood,
        Load: plan.Rest ? 'rest' : plan.Light ? 'light' : 'heavy',
        Auto: fitting,
        Sets: proposed,
        Scope: target,
        Question: fitting
          ? `${question.slice(0, 500)}. ${cycleLabel()}. Веса уже учитывают неделю. Укажи точный Kg в Changes для каждого оставшегося рабочего сета с весом, даже без изменения. Не пиши веса и диапазоны в Answer.`
          : question.replace(/^−/, '-'),
        History: history,
      }),
    )
    const result = await res.json()
    if (draft?.ID !== id || plan !== requestPlan || JSON.stringify(snapshot()) !== JSON.stringify(before)) {
      toast('Тренировка изменилась. Повтори запрос.')
      return
    }
    const rows = weightRows()
    const assigned =
      fitting && (result.Assigned ?? !/останов|отдохнуть|не изменён|не продолжай/i.test(result.Answer))
    const targets = new Map()
    if (assigned)
      proposed.forEach((s, i) => {
        if (s.Kg !== before[i].Kg) targets.set(i, { Kg: s.Kg, Reps: 0 })
      })
    for (const { Index, Kg, Reps } of result.Changes || []) {
      if (!rows[Index] || !Number.isFinite(Kg) || Kg < 0 || Kg > 1000) continue
      if (before[Index].Done || before[Index].Type === 'warmup' || (target && before[Index].Name !== target))
        continue
      if (plan.Light && Kg > proposed[Index].Kg) continue
      targets.set(Index, { Kg, Reps: Reps > 0 && Reps <= 500 ? Reps : 0 })
    }
    const changes = Array.from(targets, ([Index, v]) => ({ Index, Kg: v.Kg, Reps: v.Reps })).filter(
      (c) => before[c.Index].Kg !== c.Kg || (c.Reps > 0 && before[c.Index].Reps !== c.Reps),
    )
    const addedSets = (result.AddSets || []).filter(
      (s) =>
        s &&
        Number.isFinite(s.Kg) &&
        s.Kg >= 0 &&
        s.Kg <= 1000 &&
        s.Reps >= 1 &&
        s.Reps <= 500 &&
        (!target || s.Name === target) &&
        draft.groups.some((g) => g.Name === s.Name),
    )
    const lines = new Set()
    if (assigned)
      proposed.forEach((s, i) => {
        if (s.Done || s.Type === 'warmup' || (target && target !== s.Name)) return
        rows[i].row.cycleKg = s.Kg
        rows[i].row.cycleLight = plan.Light
      })
    if (changes.length) {
      for (const { row } of rows) delete row.undo
      for (const { Index, Kg, Reps } of changes) {
        const { row, name } = rows[Index]
        if (row.done || row.Type === 'warmup' || (target && name !== target)) continue
        row.undo = { before: kilos(row), after: Kg }
        const label = exerciseByName(name)?.name ?? name
        const repsSuffix = Reps > 0 && Reps !== row.Reps ? ` × ${Reps}` : ''
        lines.add(`${label}: ${fmt(kilos(row))} → ${fmt(Kg)} кг${repsSuffix}`)
        row.Kg = Kg
        if (Reps > 0) row.Reps = Reps
      }
      draft.undoWeights = true
    }
    if (addedSets.length) {
      for (const s of addedSets) {
        const group = draft.groups.find((g) => g.Name === s.Name)
        if (!group || setCount() >= 150) continue
        group.rows.push({ Kg: s.Kg, Reps: s.Reps, Type: s.Type || 'normal', done: false })
        lines.add(`+ ${exerciseByName(s.Name)?.name ?? s.Name}: ${fmt(s.Kg)} кг × ${s.Reps}`)
      }
    }
    if (assigned || changes.length || addedSets.length) save('draft', draft)
    const count = lines.size
    const changeText = count > 2 ? `Обновлено сетов: ${changes.length}.` : [...lines].join('\n')
    let tip = result.Answer === 'Команда принята.' ? (count ? '' : 'Вес уже такой.') : result.Answer
    if (count && !tip && /тяжело|устал|полегче/i.test(question))
      tip = 'Отдохни 2–3 минуты. В следующем сете оставь 2 повтора в запасе.'
    if (count && !tip && /легко/i.test(question)) tip = 'Попробуй тот же темп и число повторов без отказа.'
    const weights = assigned ? weightSummary(rows, target) : []
    if (assigned && !plan.Online) tip = 'Расчёт по дневнику без AI.'
    if (assigned && /\d+\s*(кг|килограмм)/i.test(tip)) tip = 'Ориентир — рабочие сеты из дневника.'
    let answer = brief([assigned ? '' : changeText, tip].filter(Boolean).join('\n'))
    if (assigned) {
      const status = !weights.length
        ? 'Нет оставшихся рабочих сетов.'
        : weights.some((w) => w.includes('—'))
          ? 'Для сетов без истории укажи стартовый вес.'
          : count
            ? 'Веса проставлены.'
            : 'Веса уже подходят.'
      answer = brief(`${cycleLabel()}. ${status} ${tip}`.trim())
    }
    turns = [
      ...turns,
      { Question: question, Answer: answer, weights, workout: id, exercise: target, at: Date.now() },
    ].slice(-50)
    save('turns', turns)
    if (page() !== 'coach' && !(dialog.open && $('#live-chat')))
      toast(lines.size ? 'Веса обновлены' : 'Тренер ответил')
  } catch {
    toast('Тренер недоступен. Вес не изменён.')
  } finally {
    busy = false
    pendingCoach = null
    if (page() === 'coach' || page() === 'workout') render()
    if (page() === 'coach') $('#messages p:last-child')?.scrollIntoView({ block: 'center' })
  }
}
