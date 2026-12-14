import { messages, copyKeys } from './translations.js'

let language = location.pathname.startsWith('/zh-cn/') ? 'zh-CN' : 'en'

export const getLanguage = () => language
export function setLanguage(value) {
  language = value === 'zh-CN' ? value : 'en'
  const prefix = language === 'zh-CN' ? '/zh-cn' : ''
  for (const link of document.querySelectorAll('a[href^="/"]:not([download])')) {
    const href = link.getAttribute('href')
    link.setAttribute('href', prefix + href.replace(/^\/zh-cn\//, '/'))
  }
  // Keep in-flight requests, recordings and the active section when switching.
  const canonical = document.querySelector('link[rel="canonical"]')
  if (!canonical) return // 404 page
  const route = location.pathname.replace(/^\/zh-cn\//, '/')
  history.replaceState(history.state, '', prefix + route + location.search + location.hash)
  canonical.href = document.querySelector('link[hreflang="' + language + '"]').href
  document.querySelector('meta[property="og:url"]').content = canonical.href
}
export function t(value) {
  return messages[copyKeys[value] ?? textKeys.get(value) ?? value]?.[language] ?? value
}

const textKeys = new Map()
for (const [key, message] of Object.entries(messages)) {
  if (message.en) textKeys.set(message.en, key)
  if (message['zh-CN']) textKeys.set(message['zh-CN'], key)
}
// Only demo comments are translated; executable code and API data stay intact.
export function localizeCode(value) {
  return value.replace(/\/\/[^\n]*/g, comment => t(comment))
}
export function applyLanguage() {
  document.documentElement.lang = language
  for (const element of document.querySelectorAll('[data-i18n]')) {
    element.textContent = t(element.dataset.i18n)
  }
  for (const attribute of ['aria-label', 'content']) {
    for (const element of document.querySelectorAll(`[data-i18n-${attribute}]`)) {
      element.setAttribute(attribute, t(element.getAttribute(`data-i18n-${attribute}`)))
    }
  }
  document.getElementById('language').setAttribute('aria-label', t('language'))
}
