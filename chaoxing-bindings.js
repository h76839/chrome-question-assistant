const bindingForm = document.querySelector("#stem-form");
const bindingFields = document.querySelector("#stem-fields");
const firstQuestion = document.querySelector("#stem-first");
const lastQuestion = document.querySelector("#stem-last");
const sourceQuestion = document.querySelector("#stem-source");
const pastedStem = document.querySelector("#stem-text");
const bindingPreview = document.querySelector("#stem-preview");
const bindingSummary = document.querySelector("#stem-preview-summary");
const bindingText = document.querySelector("#stem-preview-text");
const bindingStatus = document.querySelector("#stem-status");
const bindingList = document.querySelector("#stem-list");
let bindingSnapshot;
let bindingKey = "";
let previewedBinding;
let stemBindings = [];

function setBindingStatus(message, error = false) {
  bindingStatus.textContent = message;
  bindingStatus.dataset.error = String(error);
}

function syncStemBindings(snapshot) {
  const key = JSON.stringify([snapshot.token, snapshot.url,
    snapshot.questions.map(({ identity, title, material }) => [identity, title, material])]);
  const hadBindings = stemBindings.length > 0;
  const changed = Boolean(bindingKey && bindingKey !== key);
  if (changed) {
    stemBindings = [];
    previewedBinding = undefined;
    bindingPreview.hidden = true;
    bindingList.replaceChildren();
    setBindingStatus("作答页面或题目已变化，请重新核对题干绑定。", true);
  }
  bindingKey = key;
  bindingSnapshot = snapshot;
  return changed && hadBindings;
}

function stemBindingFor(question) {
  const number = Number(question.id);
  return stemBindings.find(({ first, last }) => number >= first && number <= last);
}

function showStemBindings() {
  bindingList.replaceChildren();
  for (const binding of stemBindings) {
    const item = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = "第 " + binding.first + "–" + binding.last + " 题 · " + binding.label;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "secondary";
    remove.textContent = "移除";
    remove.setAttribute("aria-label", "移除第 " + binding.first + "–" + binding.last + " 题的绑定");
    remove.addEventListener("click", () => {
      stemBindings = stemBindings.filter((item) => item !== binding);
      showStemBindings();
      setBindingStatus("已移除该绑定。");
    });
    item.append(label, remove);
    bindingList.append(item);
  }
}

bindingForm.addEventListener("input", () => {
  previewedBinding = undefined;
  bindingPreview.hidden = true;
});

bindingForm.addEventListener("submit", (event) => {
  event.preventDefault();
  previewedBinding = undefined;
  bindingPreview.hidden = true;
  const questions = bindingSnapshot?.questions;
  if (!questions?.length) {
    setBindingStatus("请先点击「重新读取」。", true);
    return;
  }

  const first = firstQuestion.valueAsNumber;
  const last = lastQuestion.valueAsNumber;
  if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last < first || last > questions.length) {
    setBindingStatus("请输入有效的起止题号，当前页面共 " + questions.length + " 题。", true);
    return;
  }
  if (stemBindings.some((binding) => first <= binding.last && last >= binding.first)) {
    setBindingStatus("所填范围与已有绑定重叠，请先移除原绑定。", true);
    return;
  }

  const pasted = pastedStem.value.trim();
  const source = sourceQuestion.valueAsNumber;
  if (Boolean(pasted) === Boolean(sourceQuestion.value)) {
    setBindingStatus("请填写来源题号，或粘贴共用题干。", true);
    return;
  }

  const sourceItem = questions[source - 1];
  const text = pasted || sourceItem?.material || sourceItem?.title;
  if ((!pasted && (!Number.isInteger(source) || source < 1 || !sourceItem)) || !text) {
    setBindingStatus("未找到来源题的可读题干，请检查题号或粘贴原文。", true);
    return;
  }

  const label = pasted ? "粘贴的材料" : "第 " + source + " 题";
  previewedBinding = {
    first,
    last,
    label,
    context: { id: pasted ? "manual" : String(source), text, sameGroup: true,
      manual: true, partial: pasted ? false : sourceItem.partial }
  };
  const start = questions[first - 1].title || "（题干缺失）";
  const end = questions[last - 1].title || "（题干缺失）";
  bindingSummary.textContent = "作用范围：第 " + first + "–" + last + " 题。\n首题：" + start + "\n末题：" + end;
  bindingText.textContent = text;
  bindingPreview.hidden = false;
  setBindingStatus("核对材料确实属于这组题，再点「确认绑定」。");
});

document.querySelector("#stem-confirm").addEventListener("click", () => {
  if (!previewedBinding) return;
  stemBindings.push(previewedBinding);
  previewedBinding = undefined;
  bindingPreview.hidden = true;
  bindingForm.reset();
  showStemBindings();
  setBindingStatus("绑定已生效。点击「开始答题」可补答未选的题。");
});
