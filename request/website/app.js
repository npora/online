import { t, localizeCode, applyLanguage, setLanguage, getLanguage } from './i18n.js'
import { scenarios, createScenarioContext } from './scenarios.js'

const $ = id => document.getElementById(id)
for (const element of document.querySelectorAll('[data-version]')) element.textContent = __VERSION__
const results = new Map(scenarios.map(value => [value.id, {
  lines: [], requests: [], outcome: 'idle', elapsed: 0, state: 'READY', progress: {}
}]))
const initial = new URLSearchParams(location.search).get('scenario')
let selected = scenarios.find(scenario => scenario.id === initial) ?? scenarios[0]
let controller, running = false, batch = false

function setText(id, value) {
  const element = $(id)
  if (element.textContent !== value) element.textContent = value
}

function renderElapsed(result) {
  setText('elapsed', result.elapsed ? `${(result.elapsed / 1000).toFixed(2)} s · ${result.requests.length} ${t('次请求')}` : t('准备就绪'))
}

for (const [index, scenario] of scenarios.entries()) {
  const button = document.createElement('button')
  button.type = 'button'; button.className = 'scenario'; button.dataset.scenario = scenario.id
  const number = document.createElement('span'); number.className = 'scenario-number'; number.textContent = String(index + 1).padStart(2, '0')
  const name = document.createElement('span'); name.textContent = t(scenario.name)
  const indicator = document.createElement('span'); indicator.className = 'scenario-indicator'; indicator.setAttribute('aria-hidden', 'true')
  button.append(number, name, indicator)
  button.addEventListener('click', () => {
    selected = scenario
    const url = new URL(location.href)
    url.searchParams.set('scenario', scenario.id)
    history.replaceState(history.state, '', url)
    render()
  })
  $('scenarios').append(button)
}

const indicators = {
  passed: 'M4 12l5 5L20 6',
  failed: 'M5 5l14 14M19 5 5 19',
  running: 'M21 12a9 9 0 1 1-9-9'
}

function renderIndicator(element, outcome) {
  if (element.dataset.state === outcome) return
  element.dataset.state = outcome
  const path = indicators[outcome]
  element.replaceChildren()
  if (!path) return
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  const mark = document.createElementNS(svg.namespaceURI, 'path')
  mark.setAttribute('d', path)
  svg.append(mark)
  element.append(svg)
}

function render() {
  const result = results.get(selected.id)
  $('demo-tag').textContent = selected.tag; $('demo-title').textContent = t(selected.name)
  $('demo-description').textContent = t(selected.description); $('demo-code').textContent = localizeCode(selected.code)
  for (const button of $('scenarios').children) {
    button.children[1].textContent = t(scenarios.find(scenario => scenario.id === button.dataset.scenario).name)
    button.setAttribute('aria-pressed', String(button.dataset.scenario === selected.id))
    const outcome = results.get(button.dataset.scenario).outcome
    renderIndicator(button.lastElementChild, outcome)
  }
  $('outcome').dataset.outcome = result.outcome
  setText('outcome', { idle: t('等待运行'), running: t('运行中'), passed: t('验证通过'), failed: t('运行失败'), stopped: t('已停止') }[result.outcome])
  setText('output', result.lines.map(line => line.message !== undefined ? t(line.message) : line.data).join('\n') || t('选择运行，观察真实响应。'))
  $('stream-state').textContent = result.state
  renderElapsed(result)
  $('request-count').textContent = String(result.requests.length)
  $('requests').replaceChildren()
  if (!result.requests.length) {
    const row = $('requests').insertRow(); row.className = 'empty-row'
    const cell = row.insertCell(); cell.colSpan = 3; cell.textContent = t('运行后，实际发出的每次请求会显示在这里。')
  }
  for (const request of result.requests) {
    const row = $('requests').insertRow()
    row.insertCell().textContent = `${request.method} ${request.path}`
    const status = row.insertCell(); status.textContent = typeof request.status === 'string' ? t(request.status) : String(request.status)
    status.className = request.status >= 200 && request.status < 300 ? 'status-ok' : 'status-error'
    row.insertCell().textContent = `${Math.round(request.ms)} ms`
  }
  $('transfers').hidden = selected.id !== 'transfer'
  for (const type of ['upload', 'download']) {
    const value = result.progress[type]
    if (!value || value.progress !== undefined) $(type + '-progress').value = value?.progress ?? 0
    else $(type + '-progress').removeAttribute('value')
    $(type + '-label').textContent = value ? `${value.progress === undefined ? t('传输中') : Math.round(value.progress * 100) + '%'} · ${(value.loaded / 1024).toFixed(0)} KiB` : '0%'
  }
  $('run').disabled = running || batch; $('run-all').disabled = running || batch
  $('stop').disabled = !running; $('clear').disabled = running || batch
}

async function run(scenario) {
  running = true; controller = new AbortController()
  const activeController = controller
  const result = { lines: [], requests: [], outcome: 'running', elapsed: 0, state: 'READY', progress: {} }
  results.set(scenario.id, result)
  const start = performance.now()
  const update = () => { result.elapsed = performance.now() - start; if (selected.id === scenario.id) render() }
  const log = value => {
    // Bounded output keeps the console usable even if future scenarios emit more.
    result.lines.push(typeof value === 'string' ? { message: value } : { data: JSON.stringify(value, null, 2) })
    if (result.lines.length > 100) result.lines.shift()
    update()
  }
  // Clock ticks do not change results. Keep code, live regions and request rows
  // intact while waiting for actual network, stream or progress updates.
  const ticker = setInterval(() => {
    result.elapsed = performance.now() - start
    if (selected.id === scenario.id) renderElapsed(result)
  }, 100)
  render()
  try {
    await scenario.run(createScenarioContext({ signal: activeController.signal, log,
      state: value => { result.state = value.toUpperCase(); update() },
      progress: (type, value) => { result.progress[type] = value; update() },
      network: value => { result.requests.push(value); update() }
    }))
    result.outcome = 'passed'; log(t('✓ 已验证预期行为'))
  } catch (error) {
    result.outcome = activeController.signal.aborted ? 'stopped' : 'failed'
    log({ code: error.code ?? 'DEMO_ERROR', status: error.status, message: error.message, data: error.data })
  } finally {
    // Cancel sibling work after an error and release remaining readers/timers.
    activeController.abort(); clearInterval(ticker); result.elapsed = performance.now() - start
    running = false; controller = undefined; render()
  }
}

$('run').addEventListener('click', () => { void run(selected) })
$('stop').addEventListener('click', () => { batch = false; controller?.abort() })
$('run-all').addEventListener('click', async () => {
  batch = true
  try {
    for (const scenario of scenarios) {
      if (!batch) break
      selected = scenario; render(); await run(scenario)
    }
  } finally { batch = false; render() }
})
$('clear').addEventListener('click', () => {
  results.set(selected.id, { lines: [], requests: [], outcome: 'idle', elapsed: 0, state: 'READY', progress: {} }); render()
})
$('language').value = getLanguage()
$('language').addEventListener('change', () => {
  setLanguage($('language').value); applyLanguage(); render()
})
applyLanguage()
window.addEventListener('pagehide', () => { batch = false; controller?.abort() })
render()
