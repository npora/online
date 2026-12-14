import { setupRecordingDemo } from './recording.js'
import { t, applyLanguage, setLanguage, getLanguage } from './i18n.js'

function openLegacyPlayground() {
  if (location.hash === '#playground') {
    location.replace(document.querySelector('.lab-links .primary').pathname + location.search)
  }
}
openLegacyPlayground()
window.addEventListener('hashchange', openLegacyPlayground)

const $ = id => document.getElementById(id)
const recordingDemo = setupRecordingDemo()
document.querySelector('[data-version]').textContent = __VERSION__
$('copy-install').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText('npm i @npora/request'); $('copy-status').textContent = t('安装命令已复制') }
  catch { $('copy-status').textContent = t('请复制：npm i @npora/request') }
})
$('copy-quickstart').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('quickstart-code').textContent.trim())
    $('quickstart-status').textContent = t('quickstart.copied')
  } catch { $('quickstart-status').textContent = t('quickstart.fallback') }
})
$('language').value = getLanguage()
$('language').addEventListener('change', () => {
  setLanguage($('language').value); applyLanguage(); $('copy-status').textContent = ''; $('quickstart-status').textContent = ''; recordingDemo.render()
})
applyLanguage()
window.addEventListener('pagehide', () => recordingDemo.dispose())
