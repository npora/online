const picker = document.querySelector('#docs-language')
picker.value = document.documentElement.lang
picker.addEventListener('change', () => {
  const link = document.querySelector('link[hreflang="' + picker.value + '"]')
  location.assign(new URL(link.href).pathname + location.search + location.hash)
})

const chinese = document.documentElement.lang === 'zh-CN'
const sections = [...document.querySelectorAll('.docs-card')]
const links = [...document.querySelectorAll('.docs-sidebar a')]
const search = document.createElement('input')
search.type = 'search'
search.className = 'docs-search'
search.placeholder = chinese ? '搜索本页参数或功能' : 'Filter this guide'
search.setAttribute('aria-label', search.placeholder)
document.querySelector('.docs-sidebar').prepend(search)
const empty = document.createElement('p')
empty.className = 'docs-empty'
empty.setAttribute('role', 'status')
empty.hidden = true
empty.textContent = chinese ? '暂无匹配内容，请尝试其他关键词。' : 'No matches. Try another search.'
document.querySelector('.docs-content').append(empty)
function currentSection() {
  const visible = sections.filter(section => !section.hidden)
  const current = visible.filter(section => section.getBoundingClientRect().top <= 145).at(-1) ?? visible[0]
  for (const link of links) {
    if (current && link.hash === '#' + current.id) link.setAttribute('aria-current', 'location')
    else link.removeAttribute('aria-current')
  }
}
const keywords = sections.map(section => section.textContent.toLowerCase())
search.addEventListener('input', () => {
  const term = search.value.trim().toLowerCase()
  sections.forEach((section, i) => { section.hidden = !keywords[i].includes(term) })
  for (const link of links) link.hidden = document.getElementById(link.hash.slice(1)).hidden
  empty.hidden = sections.some(section => !section.hidden)
  currentSection()
})
currentSection()
window.addEventListener('scroll', currentSection, { passive: true })
for (const block of document.querySelectorAll('.docs-code')) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'docs-copy'
  const label = chinese ? '复制代码' : 'Copy code'
  button.textContent = label
  block.after(button)
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(block.textContent)
      button.textContent = chinese ? '已复制' : 'Copied'
    } catch {
      button.textContent = chinese ? '请手动复制' : 'Select code to copy'
    }
    setTimeout(() => { button.textContent = label }, 2000)
  })
}
