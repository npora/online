const nav = document.querySelector('#nav')
const toggle = document.querySelector('.toggle')
const narrow = matchMedia('(max-width: 1000px)')
const menus = [...nav.querySelectorAll('details')]

function displayMenu(expanded) {
  toggle.hidden = !narrow.matches
  toggle.setAttribute('aria-expanded', String(expanded))
  nav.hidden = narrow.matches && !expanded
  if (!expanded) menus.forEach(menu => { menu.open = false })
}
displayMenu(false)
narrow.addEventListener('change', () => displayMenu(false))
toggle.addEventListener('click', () => displayMenu(nav.hidden))

function closeOutside({target}) {
  if (!nav.contains(target) && !toggle.contains(target)) displayMenu(false)
  else menus.forEach(menu => { if (!menu.contains(target)) menu.open = false })
}
document.addEventListener('click', closeOutside)
document.addEventListener('focusin', closeOutside)
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return
  const menu = menus.find(item => item.open)
  if (menu) {
    menu.open = false
    menu.querySelector('summary').focus()
  } else if (narrow.matches && !nav.hidden) {
    displayMenu(false)
    toggle.focus()
  }
})

for (const code of document.querySelectorAll('pre > code')) {
  const button = document.createElement('button')
  button.type = 'button'
  button.setAttribute('aria-label', '复制代码')
  button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="3"/><path d="M5 16H4a1 1 0 0 1-1-1V5a2 2 0 0 1 2-2h10a1 1 0 0 1 1 1v1"/></svg><span role="status"></span>'
  const status = button.querySelector('span')
  let timer
  button.addEventListener('click', async () => {
    clearTimeout(timer)
    try {
      await navigator.clipboard.writeText(code.textContent)
      status.textContent = '已复制'
    } catch {
      const range = document.createRange()
      range.selectNodeContents(code)
      const selection = window.getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      status.textContent = '请手动复制'
    }
    timer = setTimeout(() => {status.textContent = ''}, 1800)
  })
  code.parentElement.append(button)
}

const links = [...document.querySelectorAll('.toc a')]
if (links.length && 'IntersectionObserver' in window) {
  const observer = new IntersectionObserver(entries => {
    for (const {isIntersecting, target} of entries) {
      if (!isIntersecting) continue
      for (const link of links) {
        if (link.hash === '#' + target.id) link.setAttribute('aria-current', 'location')
        else link.removeAttribute('aria-current')
      }
    }
  }, {rootMargin: '-12% 0px -55%'})
  links.forEach(link => observer.observe(document.getElementById(link.hash.slice(1))))
}
