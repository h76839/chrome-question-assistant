const RECORD_PREFIX = "answer:";
const MAX_TEXT_LENGTH = 12000;
const dateFormat = new Intl.DateTimeFormat("zh-CN", {
  dateStyle: "medium",
  timeStyle: "short"
});

const form = document.querySelector("#question-form");
const questionInput = document.querySelector("#question");
const keyInput = document.querySelector("#api-key");
const submitButton = document.querySelector("#submit");
const statusText = document.querySelector("#status");
const result = document.querySelector("#result");
const answerText = document.querySelector("#answer");
const records = document.querySelector("#records");
const empty = document.querySelector("#empty");
const recordTemplate = document.querySelector("#record-template");

let source = { title: "", url: "" };
let running = false;
let historyVersion = 0;

function setStatus(message, error = false) {
  statusText.textContent = message;
  statusText.dataset.error = String(error);
}

async function initialize() {
  const id = location.hash.slice(1);
  const draftKey = "draft:" + id;
  // Keep the draft available when this answer tab is refreshed.
  const savedDraft = sessionStorage.getItem(draftKey);
  const settings = await chrome.storage.session.get(["apiKey", draftKey]);
  const draft = savedDraft ? JSON.parse(savedDraft) : settings[draftKey];
  if (draft) {
    sessionStorage.setItem(draftKey, JSON.stringify(draft));
    await chrome.storage.session.remove(draftKey);
    source = { title: draft.title, url: draft.url };
    questionInput.value = draft.text;
    const sourceText = document.querySelector("#source");
    sourceText.textContent = source.title || source.url;
    sourceText.hidden = !sourceText.textContent;
    document.querySelector("#capture-note").textContent = draft.notice;
  }

  keyInput.value = settings.apiKey ?? "";
  submitButton.disabled = false;
  await refreshHistory();
}

async function refreshHistory() {
  const version = ++historyVersion;
  const saved = await chrome.storage.local.get(null);
  if (version !== historyVersion) return;
  const history = Object.entries(saved)
    .filter(([key]) => key.startsWith(RECORD_PREFIX))
    .sort(([, first], [, second]) => second.createdAt.localeCompare(first.createdAt));
  const openKeys = new Set(Array.from(records.querySelectorAll("details[open]"), (item) => item.dataset.key));
  const list = document.createDocumentFragment();

  for (const [key, record] of history) {
    const item = recordTemplate.content.cloneNode(true);
    const details = item.querySelector("details");
    details.dataset.key = key;
    details.open = openKeys.has(key);
    const preview = record.question.replace(/\s+/g, " ");
    item.querySelector(".preview").textContent = preview.length > 64 ? preview.slice(0, 64) + "…" : preview;
    const time = item.querySelector("time");
    time.dateTime = record.createdAt;
    time.textContent = dateFormat.format(new Date(record.createdAt));
    item.querySelector(".record-question").textContent = record.question;
    item.querySelector(".record-answer").textContent = record.answer;
    const recordSource = item.querySelector(".record-source");
    recordSource.textContent = [record.title, record.url].filter(Boolean).join("\n");
    recordSource.hidden = !recordSource.textContent;
    item.querySelector(".delete").addEventListener("click", async () => {
      if (!window.confirm("删除这条答题记录？")) return;
      try {
        await chrome.storage.local.remove(key);
      } catch {
        setStatus("删除失败，请重试。", true);
      }
    });
    list.append(item);
  }

  records.replaceChildren(list);
  empty.hidden = history.length > 0;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (running) return;

  const question = questionInput.value.trim();
  const apiKey = keyInput.value.trim();
  if (!question || question.length > MAX_TEXT_LENGTH || !apiKey) {
    setStatus("请输入有效的题目和 API Key，题目最多 12,000 字符。", true);
    return;
  }

  running = true;
  submitButton.disabled = true;
  result.hidden = true;
  setStatus("DeepSeek 正在回答，请保留此标签页。");

  try {
    await chrome.storage.session.set({ apiKey });
    const answer = await requestAnswer(question, apiKey);
    answerText.textContent = answer;
    result.hidden = false;

    const key = RECORD_PREFIX + crypto.randomUUID();
    try {
      await chrome.storage.local.set({
        [key]: { ...source, question, answer, model: MODEL, createdAt: new Date().toISOString() }
      });
      setStatus("答案已自动保存。");
    } catch {
      setStatus("已获得答案，但本地写入失败。请先复制上方答案。", true);
    }
  } catch (error) {
    setStatus(error.message || "答题失败，请重试。", true);
  } finally {
    running = false;
    submitButton.disabled = false;
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && Object.keys(changes).some((key) => key.startsWith(RECORD_PREFIX))) {
    refreshHistory().catch(() => setStatus("无法刷新答题历史，请重新打开答题页。", true));
  }
});

initialize().catch(() => setStatus("扩展初始化失败，请重新打开答题页。", true));
