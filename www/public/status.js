const button = document.querySelector('#check-status')
async function checkStatus() {
  button.disabled = true
  try {
    const response = await fetch('/_status', { cache: 'no-store', signal: AbortSignal.timeout(10000) })
    if (!response.ok) throw new Error()
    const result = await response.json()
    for (const row of document.querySelectorAll('[data-service]')) {
      const item = result.services[row.dataset.service]
      row.textContent = item ? 'HTTP ' + item : '未收到响应'
    }
    document.querySelector('#checked').textContent = '最近检测于 ' + new Date(result.time).toLocaleString()
  } catch {
    document.querySelector('#checked').textContent = '检测未完成，请稍后重试。'
    for (const row of document.querySelectorAll('[data-service]')) row.textContent = '待检测'
  } finally {
    button.disabled = false
  }
}
button.addEventListener('click', checkStatus)
checkStatus()
