importScripts("chaoxing-page.js");

const MAX_TEXT_LENGTH = 12000;

chrome.action.onClicked.addListener(async (tab) => {
  if (isChaoxingUrl(tab.url)) {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["chaoxing-page.js", "chaoxing-mount.js"]
    });
    return;
  }
  const title = tab.title ?? "";
  const url = tab.url ?? "";
  const draft = { title, url, text: "", notice: "" };

  try {
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (limit) => {
        const selected = window.getSelection()?.toString().trim();
        const main = Array.from(document.querySelectorAll("main, [role=main]"))
          .find((element) => element.getClientRects().length && element.innerText?.trim());
        const text = selected || main?.innerText?.trim() || document.body?.innerText?.trim() || "";
        return { text: text.slice(0, limit), truncated: text.length > limit, selected: Boolean(selected) };
      },
      args: [MAX_TEXT_LENGTH]
    });

    Object.assign(draft, result.result);
    if (!draft.text) {
      draft.notice = "页面没有可读取的文字。可以直接粘贴题目。";
    } else if (draft.truncated) {
      draft.notice = "已截取前 12,000 个字符。可编辑文字，或回到网页选中完整题目后再试。";
    } else if (draft.selected) {
      draft.notice = "已读取选中文字。";
    } else {
      draft.notice = "已读取网页正文，请保留你要回答的题目和选项。";
    }
  } catch {
    draft.notice = "Chrome 无法读取此页面。可以直接粘贴题目。";
  }

  const id = crypto.randomUUID();
  const key = "draft:" + id;
  const recentDrafts = await chrome.storage.session.get(null);
  const expired = Object.keys(recentDrafts).filter((name) =>
    name.startsWith("draft:") && Date.now() - recentDrafts[name].createdAt > 600000
  );
  if (expired.length) await chrome.storage.session.remove(expired);
  await chrome.storage.session.set({ [key]: { ...draft, createdAt: Date.now() } });
  const answerPage = new URL(chrome.runtime.getURL("answer.html"));
  answerPage.hash = id;
  await chrome.tabs.create({ url: answerPage.href });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.kind !== "chaoxing-panel" || sender.id !== chrome.runtime.id ||
    sender.url?.split("#")[0] !== chrome.runtime.getURL("chaoxing-panel.html") ||
    !Number.isInteger(sender.tab?.id) || !sender.frameId ||
    !["read", "apply"].includes(message.command) ||
    typeof message.session !== "string" || !/^[a-f\d-]{36}$/i.test(message.session)) return;

  chrome.tabs.sendMessage(sender.tab.id, {
    kind: "chaoxing-host",
    session: message.session,
    command: message.command,
    data: message.data
  }, { frameId: 0 }).then(
    (result) => sendResponse(result),
    () => sendResponse({ error: "无法连接原作答页，请在学习通重新打开悬浮窗。" })
  );
  return true;
});
