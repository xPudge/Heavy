let metric = 0
let period = 12
const metrics = ['Время', 'Объём', 'Повторения']
const nickname = () => read('nickname') || read('name') || authUser || 'Атлет'
const avatar = () => `<span class="portrait">${esc(Array.from(nickname())[0].toUpperCase())}</span>`
const fmt = (n) => n.toLocaleString('ru', { maximumFractionDigits: 2 })
function duration(seconds) {
  if (seconds < 60) return `${seconds} с`
  return `${seconds >= 3600 ? Math.floor(seconds / 3600) + ' ч ' : ''}${Math.floor((seconds % 3600) / 60)} мин`
}
function total(items, mode) {
  if (mode === 0) return items.reduce((n, w) => n + w.Seconds, 0)
  return items.reduce((n, w) => n + w.Sets.reduce((v, s) => v + (mode === 1 ? s.Kg : 1) * s.Reps, 0), 0)
}
const metricText = (items, mode) =>
  mode === 0 ? duration(total(items, 0)) : fmt(total(items, mode)) + (mode === 1 ? ' кг' : ' повт.')

function feedCard(w, i) {
  const counts = new Map()
  for (const s of w.Sets) counts.set(s.Name, (counts.get(s.Name) || 0) + 1)
  const entries = Array.from(
    counts,
    ([key, count]) => `<div class="movement"><span>${count} × ${exerciseLabel(key)}</span></div>`,
  )
  const wins = w.Sets.reduce((n, s) => n + (historicalBests.get(s)?.length || 0), 0)
  return `<article class="post">
    <div class="row"><a href="#profile">${avatar()}<div>${esc(nickname())}<small>${date(w.Date, { day: 'numeric', month: 'long', year: 'numeric' })}</small></div></a>
    <button class="options delete-workout" aria-label="Удалить тренировку" data-action="delete-workout" data-i="${i}">${icon('trash')}</button></div>
    <h2>${esc(w.Title || 'Тренировка')}</h2>
    <div class="summary row"><div><small>Время</small>${duration(w.Seconds)}</div><div><small>Объём</small>${volume(w)} кг</div><div><small>Рекорды</small>${icon('cup')} ${wins}</div></div>
    ${entries.slice(0, 3).join('')}
    ${entries.length > 3 ? `<details><summary>Показать ещё (${entries.length - 3})</summary>${entries.slice(3).join('')}</details>` : ''}
    <details><summary>Все подходы · ${w.Sets.length}</summary>${setHistory(w)}</details>
  </article>`
}
function feed() {
  return `<div class="heading row"><h1>Главная</h1><div class="tools"><button data-action="search-feed" aria-label="Поиск тренировок">${icon('search')}</button><a href="#coach" aria-label="AI-тренер">${icon('star')}</a></div></div>
  <input type="search" id="feed-query" hidden placeholder="Тренировка или упражнение" aria-label="Поиск по ленте">
  <a class="primary" href="#profile">Посмотреть свои цифры ${icon('graph')}</a>
  ${draft ? `<a class="quick" href="#workout">${icon('time')} Продолжить: ${esc(displayTitle())}</a>` : ''}
  ${journal.length ? journal.map(feedCard).join('') : `<div class="placeholder">${icon('gym')}<h2>Здесь будут твои тренировки</h2><p>После первого занятия появятся подходы, объём и личные рекорды.</p><a class="link" href="#today">К тренировкам ${icon('arrow')}</a></div>`}
  <p id="not-found" hidden>Тренировок не найдено</p>`
}
function filterFeed(query) {
  const posts = Array.from(document.querySelectorAll('.post'))
  for (const post of posts) post.hidden = !normalize(post.textContent).includes(normalize(query))
  $('#not-found').hidden = !posts.length || posts.some((post) => !post.hidden)
}
function editProfile() {
  modal(`<h2>Профиль</h2><form id="profile">
    <label>Имя<input maxlength="32" value="${esc(read('name') || '')}"></label>
    <label>Никнейм<input name="nickname" maxlength="28" value="${esc(read('nickname') || '')}"></label>
    <label>О себе<textarea name="bio" maxlength="150">${esc(read('bio') || '')}</textarea></label>
    <small>Дневник привязан к cookie этого браузера. Очистка cookie отключит доступ к нему.</small>
    <button class="primary">Сохранить</button></form>`)
}
function chartWorkouts() {
  return journal.slice(0, period).reverse()
}
function weekDetails(i) {
  const w = chartWorkouts()[i]
  if (!w) return
  modal(
    `<h2>${esc(w.Title || 'Тренировка')}</h2><p>${date(w.Date)} · ${metricText([w], metric)}</p>${setHistory(w)}`,
  )
}
function chart() {
  const workouts = chartWorkouts()
  const offset = Math.max(0, journal.length - workouts.length)
  const values = workouts.map((w) => total([w], metric))
  const max = values.length ? Math.max(...values) : 0
  const unit = metric === 0 ? (max >= 3600 ? 3600 : max >= 60 ? 60 : 1) : 1
  const suffix = metric === 0 ? { 3600: ' ч', 60: ' м', 1: ' с' }[unit] : metric === 1 ? ' кг' : ''
  const step = Math.max(1, Math.ceil(max / unit / 4))
  const latest = workouts.at(-1)
  return `<section class="chart"><div class="row"><div><b>${latest ? metricText([latest], metric) : metricText([], metric)}</b> <small>${latest ? esc(latest.Title || 'последняя') : 'нет тренировок'}</small></div>
  <select aria-label="Количество тренировок" id="period">${[
    [5, '5 тренировок'],
    [12, '12 тренировок'],
    [24, '24 тренировки'],
  ]
    .map(([n, label]) => `<option value="${n}" ${period === n ? 'selected' : ''}>${label}</option>`)
    .join('')}</select></div>
  <div class="plot">
    <div class="scale">${[4, 3, 2, 1, 0].map((k) => `<span>${fmt(k * step)}${suffix}</span>`).join('')}</div>
    <div class="bars">${workouts
      .map(
        (w, i) =>
          `<button aria-label="${esc(w.Title || 'Тренировка')} (${date(w.Date)}): ${metricText([w], metric)}" data-action="week" data-i="${i}"><i style="height:${Math.max(2, (100 * values[i]) / (4 * step * unit))}%"><span class="bar-tip"><b>${metricText([w], metric)}</b><small>${esc(w.Title || 'Тренировка')}</small></span></i><small>#${offset + i + 1}</small></button>`,
      )
      .join('')}</div>
    ${!max ? '<span class="no-data">Нет тренировок</span>' : ''}
  </div>
  <div class="metrics">${metrics.map((label, i) => `<button data-action="metric" data-i="${i}" aria-pressed="${metric === i}">${label}</button>`).join('')}</div></section>`
}
function profilePage() {
  return `<div class="heading row"><h1>${esc(nickname())}</h1><div class="tools"><button aria-label="Изменить профиль" data-action="profile">${icon('edit')}</button><a href="#journal" aria-label="Дневник">${icon('book')}</a><button class="logout-icon" aria-label="Выйти из аккаунта" title="Выйти из аккаунта" data-action="${authUser ? 'logout' : 'open-auth'}">${icon('logout')}</button></div></div>
  <div class="identity">${avatar()}<div><h2>${esc(read('name') || (authUser ? '@' + authUser : 'Мой профиль'))}</h2><div class="row">
  <a href="#journal"><small>Тренировки</small>${journal.length}</a><a href="#records"><small>Рекорды</small>${Array.from(historicalBests.values()).reduce((n, labels) => n + labels.length, 0)}</a>
  <a href="#today"><small>Программы</small>${templates().length}</a></div></div></div>
  ${read('bio') ? `<p>${esc(read('bio'))}</p>` : ''}
  <div class="account-bar">${authUser ? `<small>Аккаунт: <strong>@${esc(authUser)}</strong></small><button class="logout-btn" data-action="logout">${icon('logout')} Выйти</button>` : `<small>Гостевой режим</small><button class="link" data-action="open-auth">Войти / Регистрация</button>`}</div>
  ${chart()}<a class="progress-link" href="#progress">${icon('graph')} Прогресс по тренировкам ${icon('right')}</a><h2>Дашборд</h2>
  <div class="pair"><a href="#journal">${icon('book')} Дневник</a><a href="#exercises">${icon('gym')} Упражнения</a><a href="#records">${icon('cup')} Рекорды</a><a href="#coach">${icon('star')} AI-тренер</a></div>
  ${calendar()}
  <button class="logout-full" data-action="${authUser ? 'logout' : 'open-auth'}">${icon('logout')} ${authUser ? 'Выйти из аккаунта' : 'Войти или зарегистрироваться'}</button>`
}

let progressExercise = '',
  progressMode = 1
const progressModes = ['Вес', 'Объём', 'Повторы']
const progressUnit = () => (progressMode === 2 ? ' повт.' : ' кг')
function progressData() {
  return journal.flatMap((w) => {
    const sets = w.Sets.filter(
      (s) => s.Type !== 'warmup' && (!progressExercise || s.Name === progressExercise),
    )
    if (!sets.length) return []
    const top = sets.reduce((best, s) =>
      s.Kg > best.Kg || (s.Kg === best.Kg && s.Reps > best.Reps) ? s : best,
    )
    const value = [top.Kg, total([{ Sets: sets }], 1), total([{ Sets: sets }], 2)][progressMode]
    return [{ w, top, value: Math.round(value * 100) / 100 }]
  })
}
function progressPage() {
  const names = Array.from(new Set(journal.flatMap((w) => w.Sets.filter((s) => s.Type !== 'warmup').map((s) => s.Name))))
  const entries = progressData()
  const recent = entries.slice(0, 12).reverse()
  const latest = entries[0],
    previous = entries[1]
  const delta = previous ? Math.round((latest.value - previous.value) * 100) / 100 : 0
  const max = Math.max(1, ...recent.map((e) => e.value))
  const title = progressExercise ? 'Макс. вес' : 'Макс. вес за занятие'
  const exerciseCards = !progressExercise && names.length
    ? `<h2>Упражнения</h2><div class="exercise-progress-list">${names
        .map((name) => {
          const best = recordBook.get(name)?.weight?.set
          const count = journal.filter((w) => w.Sets.some((s) => s.Type !== 'warmup' && s.Name === name)).length
          return `<button class="exercise-progress-item" data-action="open-exercise-progress" data-name="${esc(name)}">
            <div><strong>${exerciseLabel(name)}</strong><small>${count} ${count === 1 ? 'занятие' : count < 5 ? 'занятия' : 'занятий'}${best ? ` · макс. ${best.Kg} кг × ${best.Reps}` : ''}</small></div>
            ${icon('right')}
          </button>`
        })
        .join('')}</div>`
    : ''
  return `<div class="heading row">
    ${
      progressExercise
        ? `<button class="link back-btn" data-action="open-exercise-progress" data-name="">${icon('left')} Все упражнения</button>`
        : `<h1>Прогресс</h1>`
    }
    ${draft ? '<a class="link" href="#workout">К сетам</a>' : '<a class="link" href="#profile">К профилю</a>'}
   </div>
   ${progressExercise ? `<h1 class="exercise-progress-title">${exerciseLabel(progressExercise)}</h1>` : ''}
   <select id="progress-exercise" aria-label="Упражнение"><option value="">Все упражнения</option>${names.map((name) => `<option value="${esc(name)}" ${progressExercise === name ? 'selected' : ''}>${exerciseLabel(name)}</option>`).join('')}</select>
   <div class="metrics">${progressModes.map((name, i) => `<button data-action="progress-mode" data-i="${i}" aria-pressed="${i === progressMode}">${name}</button>`).join('')}</div>
   ${
     latest
       ? `<section class="panel trend">
    <small>${progressMode === 0 ? title : progressModes[progressMode]} · ${date(latest.w.Date)}</small>
    <div class="row"><h2>${fmt(latest.value)}${progressUnit()}</h2>${previous ? `<strong class="${delta > 0 ? 'gain' : delta < 0 ? 'loss' : ''}">${delta > 0 ? '+' : ''}${fmt(delta)}${progressUnit()}</strong>` : ''}</div>
    <small>${previous ? `Предыдущее занятие: ${fmt(previous.value)}${progressUnit()} · ${date(previous.w.Date)}` : 'Для сравнения нужно ещё одно занятие'}</small>
    <div class="bars">${recent
      .map(
        ({ w, value }) =>
          `<div class="bar-col" tabindex="0" aria-label="${date(w.Date)}: ${fmt(value)}${progressUnit()}"><i style="height:${Math.max(2, (value / max) * 100)}%"><span class="bar-tip"><b>${fmt(value)}${progressUnit()}</b><small>${date(w.Date, { day: 'numeric', month: 'short' })}</small></span></i></div>`,
      )
      .join('')}</div>
    <div class="row"><small>${date(recent[0].w.Date)}</small><small>${recent.length > 1 ? date(latest.w.Date) : ''}</small></div>
   </section>
   ${exerciseCards}
   <h2>По занятиям</h2>
   ${entries.map(({ w, top, value }) => `<details class="progress-row"><summary><span>${esc(w.Title || 'Тренировка')}<small>${date(w.Date)} · ${top.Kg} кг × ${top.Reps}</small></span><b>${fmt(value)}${progressUnit()}</b></summary>${setHistory({ ...w, Sets: w.Sets.filter((s) => s.Type !== 'warmup' && (!progressExercise || s.Name === progressExercise)) })}</details>`).join('')}`
       : `<div class="placeholder">${icon('graph')}<h3>Пока нет рабочих сетов</h3><p>После первого занятия здесь появится график. Со второго — разница с прошлой тренировкой.</p><a class="primary" href="#today">К тренировкам</a></div>`
   }
   <small>Без разминки. На графике — до 12 последних занятий. Наведи на столбец, чтобы увидеть результат.</small>`
}
