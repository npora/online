const tabs = [...document.querySelectorAll('[data-language]')]
function selectLanguage(selected) {
  for (const tab of tabs) {
    tab.tabIndex = selected === tab ? 0 : -1
    tab.setAttribute('aria-selected', String(selected === tab))
    document.getElementById(tab.getAttribute('aria-controls')).hidden = selected !== tab
  }
  const port = selected.dataset.language === 'go' ? '8080' : '3000'
  document.querySelector('#env-command').textContent = 'VITE_API_URL=http://localhost:' + port
}

for (const tab of tabs) {
  tab.addEventListener('click', () => selectLanguage(tab))
  tab.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - tabs.indexOf(tab)
    selectLanguage(tabs[index])
    tabs[index].focus()
  })
}
selectLanguage(tabs[0])
