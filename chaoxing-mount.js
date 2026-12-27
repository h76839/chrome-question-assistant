(() => {
  if (globalThis.chaoxingPanel) {
    globalThis.chaoxingPanel.hidden = !globalThis.chaoxingPanel.hidden;
    return;
  }

  const session = crypto.randomUUID();
  const host = document.createElement("div");
  host.id = "web-question-assistant-panel";
  document.getElementById(host.id)?.remove();
  const shadow = host.attachShadow({ mode: "closed" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(
    ":host { all: initial; position: fixed; z-index: 2147483647; top: min(82px, 12vh); right: 18px;" +
    " display: block; width: min(375px, calc(100vw - 36px)); max-width: calc(100vw - 24px);" +
    " color-scheme: light; border: 1px solid #cedbd6; border-radius: 13px;" +
    " background: #fff; box-shadow: 0 12px 36px #18382f40; overflow: hidden; }" +
    ":host([hidden]) { display: none; }" +
    "header { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 12px;" +
    " background: #175943; color: #fff; font: 600 14px system-ui, sans-serif; cursor: grab; touch-action: none; }" +
    "header:active { cursor: grabbing; }" +
    "button { background: transparent; color: inherit; border: 1px solid #ffffff72; border-radius: 6px;" +
    " padding: 3px 8px; cursor: pointer; font: inherit; }" +
    "iframe { display: block; border: 0; width: 100%; height: min(500px, calc(100vh - 130px)); }" +
    "iframe[hidden] { display: none; }"
  );
  shadow.adoptedStyleSheets = [sheet];

  const header = document.createElement("header");
  const title = document.createElement("span");
  title.textContent = "网页答题助手";
  const collapse = document.createElement("button");
  collapse.type = "button";
  collapse.textContent = "收起";
  collapse.setAttribute("aria-expanded", "true");
  header.append(title, collapse);

  const frame = document.createElement("iframe");
  frame.title = "学习通答题面板";
  frame.src = chrome.runtime.getURL("chaoxing-panel.html") + "#" + session;
  shadow.append(header, frame);
  document.documentElement.append(host);
  globalThis.chaoxingPanel = host;

  collapse.addEventListener("click", () => {
    frame.hidden = !frame.hidden;
    collapse.textContent = frame.hidden ? "展开" : "收起";
    collapse.setAttribute("aria-expanded", String(!frame.hidden));
  });

  let drag;
  header.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || event.target === collapse) return;
    const box = host.getBoundingClientRect();
    drag = { id: event.pointerId, x: event.clientX - box.left, y: event.clientY - box.top };
    header.setPointerCapture(event.pointerId);
  });
  header.addEventListener("pointermove", (event) => {
    if (drag?.id !== event.pointerId) return;
    const left = Math.max(0, Math.min(innerWidth - host.offsetWidth, event.clientX - drag.x));
    const top = Math.max(0, Math.min(innerHeight - host.offsetHeight, event.clientY - drag.y));
    host.style.right = "auto";
    host.style.left = left + "px";
    host.style.top = top + "px";
  });
  header.addEventListener("lostpointercapture", () => { drag = null; });
  window.addEventListener("resize", () => {
    host.style.left = "";
    host.style.top = "";
    host.style.right = "";
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id || message?.kind !== "chaoxing-host" || message.session !== session) return;
    chaoxingPage(message.command, message.data).then(
      (result) => sendResponse(result),
      (error) => sendResponse({ error: error.message || "学习通页面操作失败。" })
    );
    return true;
  });
})();
