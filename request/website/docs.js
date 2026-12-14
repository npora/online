const picker = document.querySelector('#docs-language')
picker.value = document.documentElement.lang
picker.addEventListener('change', () => {
  const link = document.querySelector('link[hreflang="' + picker.value + '"]')
  location.assign(new URL(link.href).pathname + location.search + location.hash)
})
