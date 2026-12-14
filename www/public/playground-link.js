function followPlaygroundLink() {
  if (location.pathname === "/" && location.hash === "#playground") {
    location.replace("https://request.npora.live/zh-cn/playground/");
  }
}

followPlaygroundLink();
window.addEventListener("hashchange", followPlaygroundLink);
