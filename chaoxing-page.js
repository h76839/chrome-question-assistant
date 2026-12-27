function isChaoxingUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && /(^|\.)(chaoxing|xuexitong)\.com$/i.test(url.hostname);
  } catch {
    return false;
  }
}

// Runs in the source tab's isolated world. It only uses that tab's page controls.
async function chaoxingPage(command, data = {}) {
  if (location.protocol !== "https:" || !/(^|\.)(chaoxing|xuexitong)\.com$/i.test(location.hostname)) {
    throw new Error("原标签页已离开学习通。");
  }

  const questionSelector = ".questionLi, .TiMu";
  const mediaSelector = "img, canvas, video, audio";
  const materialSelector = ".line_wid_half, [data-shared-stem], .shared-stem, .question-material";
  const childQuestionSelector = ".readComprehensionQues > .reading_answer, .readComprehensionQues > .filling_answer";
  const missingText = "[无法读取]";
  const unreadableGlyphs = /[\p{Co}\uFFFD]+/gu;

  function readableText(element) {
    if (!element) return { text: "", partial: false };
    const raw = text(element);
    if (element.closest(".font-cxsecret")) return { text: "", partial: true };
    const selector = mediaSelector + ", .font-cxsecret";
    let value = raw;
    const hasMedia = element.matches(selector) || Boolean(element.querySelector(selector));
    if (hasMedia) {
      const copy = element.cloneNode(true);
      for (const part of copy.querySelectorAll(selector)) {
        part.replaceWith(" " + missingText + " ");
      }
      value = text(copy);
    }
    const plain = value.replace(unreadableGlyphs, missingText);
    return { text: plain, partial: hasMedia || plain !== value };
  }

  function hasReadableContent(value) {
    return /[\p{L}\p{N}\p{S}]/u.test(value.replaceAll(missingText, ""));
  }

  function readMaterial(root, stem, sharedGroup) {
    const parts = [];
    if (sharedGroup) {
      parts.push(sharedGroup.querySelector(":scope > h3, :scope > .mark_name"));
    }
    for (const container of [sharedGroup || root]) {
      for (const item of container.querySelectorAll(":scope > p, :scope > " + materialSelector.replaceAll(", ", ", :scope > "))) {
        if (item !== stem && !item.contains(stem) && !item.querySelector(".answerBg, input, button, textarea")) {
          parts.push(item);
        }
      }
    }
    const prior = root.previousElementSibling;
    const markedParagraph = prior?.matches("p") && /^(?:共用题干|共同题干|病例资料|阅读下列材料)/.test(text(prior));
    if ((markedParagraph || prior?.matches(materialSelector)) && !prior.querySelector(".answerBg, input, button, textarea")) {
      parts.push(prior);
    }
    const fragments = parts.filter(Boolean).map(readableText);
    return {
      text: [...new Set(fragments.map((fragment) => fragment.text).filter(hasReadableContent))].join("\n").slice(0, 5000),
      partial: fragments.some((fragment) => fragment.partial)
    };
  }

  function questionRoots(doc) {
    return Array.from(doc.querySelectorAll(questionSelector)).filter((root) => {
      if (!visible(root) || root.parentElement?.closest(".questionLi")) return false;
      return root.matches(".questionLi") || !root.querySelector(questionSelector);
    }).flatMap((root) => {
      const children = Array.from(root.querySelectorAll(childQuestionSelector)).filter(visible);
      return children.length && children.every((child) => child.querySelector(".answerBg") &&
        !child.querySelector(".saveSingleSelect")) ? children : [root];
    });
  }
  const actionSelector = "a, button, input[type=button], input[type=submit], [role=button]";
  const saveText = /^(暂时保存|暂存|保存草稿|保存作业)$/;
  const submitText = /^(提交|提交作业|提交试卷|提交答案|交卷|确认交卷)$/;
  const documents = [document];

  function visible(element) {
    return Boolean(element?.getClientRects().length &&
      !element.closest("[hidden], [aria-hidden=true]") &&
      element.ownerDocument.defaultView?.getComputedStyle(element).visibility === "visible");
  }

  function enabled(element) {
    return visible(element) && !element.matches(":disabled, [aria-disabled=true], .disabled");
  }

  function text(element) {
    return (element?.innerText || element?.textContent || "").replace(/\s+/g, " ").trim();
  }

  function label(element) {
    return (element.value || text(element) || element.getAttribute("aria-label") || "").replace(/\s/g, "");
  }

  for (const doc of documents) {
    for (const frame of doc.querySelectorAll("iframe, frame")) {
      if (visible(frame) && frame.contentDocument?.body) documents.push(frame.contentDocument);
    }
  }

  function readQuestion(root, index) {
    const sharedGroup = root.matches(childQuestionSelector) ? root.closest(".questionLi") : null;
    const stem = root.querySelector(".reader_answer_tit, .filling_answer_tit, .mark_name, .Zy_TItle .clearfix, .Zy_TItle, .question-name, :scope > h3");
    const readableStem = readableText(stem);
    const title = readableStem.text;
    const material = readMaterial(root, stem, sharedGroup);
    const questionId = root.id.match(/^question(\d+)$/)?.[1] || root.getAttribute("qid") ||
      root.querySelector(".answerBg[qid]")?.getAttribute("qid");
    const numericType = root.getAttribute("qtype") || root.querySelector('input[id^="answertype"], input[name^="type"]')?.value;
    const typeName = root.getAttribute("typename") || title;
    const nativeAnswer = questionId && root.ownerDocument.getElementById("answer" + questionId);
    const answerField = nativeAnswer?.type === "hidden" ? nativeAnswer : null;
    const options = Array.from(root.querySelectorAll(".answerBg")).filter(visible);
    const chapter = options.length === 0 && root.matches(".TiMu");
    if (chapter) {
      options.push(...Array.from(root.querySelectorAll("ul li")).filter((row) =>
        visible(row) && (row.matches("[role=radio], [role=checkbox]") ||
          row.querySelector(".after, input[type=radio], input[type=checkbox], [role=radio], [role=checkbox]"))
      ));
    }

    let type;
    if (numericType === "0" || numericType === "1" || numericType === "3") {
      type = { 0: "single", 1: "multiple", 3: "judgement" }[numericType];
    } else if (/A[12]\s*(?:型题|题型)/i.test(typeName) && options.every((row) => row.matches("[role=radio]"))) {
      type = "single";
    } else if (!numericType) {
      const hasControl = (selector) => options.some((row) => row.matches(selector) || row.querySelector(selector));
      if (/多选|多项选择|不定项/.test(typeName)) type = "multiple";
      else if (/判断/.test(typeName)) type = "judgement";
      else if (/单选/.test(typeName) || root.matches(".singleQuesId")) type = "single";
      else if (hasControl('input[type="checkbox"], [role=checkbox]')) type = "multiple";
      else if (hasControl('input[type="radio"], [role=radio]')) type = "single";
    }

    const hiddenValue = answerField?.value.trim().toUpperCase();
    const hiddenChoices = hiddenValue?.match(/^[A-Z](?:[\s,;#、|]*[A-Z])*$/)
      ? hiddenValue.match(/[A-Z]/g)
      : [];
    const choices = options.map((row, optionIndex) => {
      const letterNode = row.querySelector(".num_option");
      const visibleLetter = text(letterNode).match(/^\s*([A-Z])[.、．]?\s*$/i)?.[1] ||
        row.getAttribute("aria-label")?.match(/^\s*([A-Z])(?:\s|[.、．])/i)?.[1];
      const letter = visibleLetter?.toUpperCase() || String.fromCharCode(65 + optionIndex);
      const content = row.querySelector(chapter ? ".after, label:not(.before)" : ".answer_p") || row;
      const readableOption = readableText(content);
      const optionText = content === row || chapter
        ? readableOption.text.replace(/^[A-Z](?:\s+|[.、．:：]\s*)/i, "")
        : readableOption.text;
      const control = row.querySelector('input[type=radio], input[type=checkbox]');
      const clickable = row.matches("[onclick], [role=radio], [role=checkbox]") ? row : row.querySelector("[onclick]") ||
        (control ? control.labels?.[0] || control : content);
      const marked = row.matches('[aria-checked=true], [class*="check_answer"]') ||
        row.querySelector('[aria-checked=true], [class*="check_answer"]') ||
        control?.checked ||
        (chapter && control?.getAttribute("checked") === "checked");
      const realLetter = (letterNode?.getAttribute("data") || row.dataset.value || control?.value || "").toUpperCase();
      const storedLetter = /^[A-Z]$/.test(realLetter) ? realLetter : letter;
      const selected = Boolean(marked) || hiddenChoices.includes(storedLetter);
      return {
        letter,
        storedLetter,
        canToggle: control?.type === "checkbox" || row.matches("[role=checkbox]") ||
          Boolean(row.querySelector("[role=checkbox]")),
        text: optionText,
        partial: readableOption.partial,
        readable: hasReadableContent(optionText),
        selected,
        enabled: enabled(clickable) && !control?.disabled,
        clickable
      };
    });

    const partial = readableStem.partial || material.partial || choices.some((choice) => choice.partial);
    let reason = "";
    if (!sharedGroup && root.querySelector(childQuestionSelector)) {
      reason = "共用题干的小题选项结构暂不支持";
    } else if (!type || choices.length < 2 || choices.length > 26 || title.length > 5000) {
      reason = "题型或页面结构暂不支持";
    } else if (!hasReadableContent(title.replace(/^\s*(?:[\d.、]+\s*)?(?:[（(][^）)]*题[）)])?\s*/, ""))) {
      reason = "题干缺少可读文字";
    } else if (new Set(choices.map(({ letter }) => letter)).size !== choices.length ||
      choices.some((choice) => (!choice.text && !choice.partial) || choice.text.length > 1000 || !choice.enabled)) {
      reason = "选项标识或文字不完整，或无法点击";
    } else if (choices.every((choice) => !choice.readable)) {
      reason = "所有选项均缺少可读文字";
    } else if (hiddenValue && (!choices.some((choice) => choice.selected) ||
      hiddenChoices.some((letter) => !choices.some((choice) => choice.storedLetter === letter)))) {
      reason = "无法确认页面已有的答案";
    }

    const selected = choices.filter((choice) => choice.selected).map((choice) => choice.letter);
    return {
      root,
      choices,
      info: {
        id: String(index + 1),
        identity: root.id || questionId || "",
        title,
        material: material.text,
        partial,
        type: type || "",
        options: choices.map(({ letter, text, readable }) => ({ letter, text, readable })),
        selected,
        reason
      }
    };
  }

  const assessments = documents.map((doc) => ({
    doc,
    roots: questionRoots(doc)
  })).filter(({ roots }) => roots.length);

  if (assessments.length !== 1) {
    return { error: assessments.length ? "检测到多个答题区，请单独打开要答的作业。" :
      "没有识别到作答区。请打开学习通作业或章节测验的完整答题页；若题目在跨域内嵌页，可尝试单独打开答题页。" };
  }

  const [{ doc, roots }] = assessments;
  const questions = roots.map(readQuestion);
  const rootSet = new Set(roots);
  const actions = Array.from(doc.querySelectorAll(actionSelector)).filter((element) =>
    enabled(element) && !rootSet.has(element.closest(questionSelector)) && !element.closest("#workpop, [role=dialog]"));
  const isSaveButton = (element) => element.id === "tempsave" || saveText.test(label(element)) ||
    /\bnoSubmit\s*\(/.test(element.getAttribute("onclick") || "");
  const isSubmitButton = (element) => submitText.test(label(element)) ||
    /\bbtnBlueSubmit\s*\(/.test(element.getAttribute("onclick") || "");
  const save = actions.filter(isSaveButton);
  const submit = actions.filter(isSubmitButton);
  const pageHasNext = Array.from(doc.querySelectorAll(actionSelector)).some((element) =>
    enabled(element) && (/^(下一题|下一页|下页)$/.test(label(element)) ||
      /getTheNextQuestion\s*\(\s*1\s*\)/.test(element.getAttribute("onclick") || "")));
  const previewOnly = /\/(?:work\/(?:view|review)|exam\/(?:view|review))\b/i.test(doc.location.pathname);
  const sheet = Array.from(doc.querySelectorAll('#topicNumberScroll [id^="answerSheet"]'));
  const incompleteSheet = sheet.length > 0 && sheet.length !== roots.length;

  const tokens = globalThis.chaoxingDocumentTokens ||= new WeakMap();
  if (!tokens.has(doc)) tokens.set(doc, crypto.randomUUID());
  const snapshot = {
    token: tokens.get(doc),
    url: doc.location.href,
    title: doc.title,
    questions: questions.map(({ info }) => info),
    canSave: save.length === 1,
    canSubmit: submit.length === 1 && !pageHasNext && !incompleteSheet,
    pageHasNext,
    incompleteSheet,
    previewOnly
  };

  const signature = JSON.stringify(snapshot);
  if (command === "read") return { ...snapshot, signature };
  if (command !== "apply" || !["fill", "save", "submit"].includes(data.mode)) {
    return { error: "未知的答题操作。" };
  }
  if (signature !== data.signature) {
    return { error: "作答期间题目、选择或页面已变化。请重新读取作业。" };
  }
  if (previewOnly) return { error: "当前是作业查看页，请打开可编辑的作答页。" };
  if (data.mode === "save" && !snapshot.canSave) return { error: "没有找到唯一的暂时保存按钮。" };
  const verified = {};
  const touched = new Set();

  function sameQuestion(before, current) {
    return before.identity === current.identity && before.title === current.title && before.type === current.type &&
      before.material === current.material && before.partial === current.partial &&
      JSON.stringify(before.options) === JSON.stringify(current.options);
  }

  function matchesAnswer(current, expected) {
    return !current.reason && current.selected.length === expected.length &&
      expected.every((letter) => current.selected.includes(letter));
  }

  async function clickChoice(option) {
    option.clickable.click();
    await new Promise((resolve) => setTimeout(resolve, 150));
  }

  for (const [index, { info, root }] of questions.entries()) {
    const target = data.answers[info.id];
    if (info.reason || info.selected.length || !Array.isArray(target) || !target.length ||
      new Set(target).size !== target.length || (info.type !== "multiple" && target.length !== 1) ||
      !target.every((letter) => info.options.some((option) => option.letter === letter && option.readable))) continue;

    const clicked = new Set();
    let current;
    for (const letter of target) {
      if (!root.isConnected) break;
      current = readQuestion(root, index);
      if (current.info.reason || !sameQuestion(info, current.info) ||
        current.info.selected.some((choice) => !clicked.has(choice))) break;

      const option = current.choices.find((choice) => choice.letter === letter);
      if (!option.selected) {
        clicked.add(letter);
        touched.add(info.id);
        await clickChoice(option);
      }
    }

    if (!root.isConnected || !clicked.size) continue;
    current = readQuestion(root, index);
    if (!sameQuestion(info, current.info) || current.info.reason) continue;
    if (matchesAnswer(current.info, target)) {
      verified[info.id] = target;
      continue;
    }

    // Undo only our own partial multi-choice selections before saving the other answers.
    if (data.mode !== "fill" && info.type === "multiple") {
      for (const letter of current.info.selected) {
        if (!root.isConnected) break;
        current = readQuestion(root, index);
        if (current.info.reason || !sameQuestion(info, current.info) ||
          current.info.selected.some((choice) => !clicked.has(choice))) break;
        const option = current.choices.find((choice) => choice.letter === letter);
        if (!option.selected || !option.canToggle) continue;
        await clickChoice(option);
      }
    }
  }

  if (!doc.defaultView || doc.location.href !== snapshot.url) {
    return { verified, error: "作答页面已切换，学习通操作已停止。" };
  }
  const freshRoots = questionRoots(doc);
  const unchanged = roots.length === freshRoots.length && roots.every((root, index) => root === freshRoots[index]);
  if (!unchanged) return { verified, error: "作答页面已变化，学习通操作已停止。" };

  let complete = true;
  let unsafeToSave = false;
  let hasAnswer = false;
  for (const [index, { info, root }] of questions.entries()) {
    const current = readQuestion(root, index).info;
    const expected = verified[info.id] || info.selected;
    const matches = sameQuestion(info, current) && matchesAnswer(current, expected);
    if (matches && expected.length) hasAnswer = true;
    if (!matches || !expected.length || (info.type !== "multiple" && expected.length !== 1)) complete = false;

    if (touched.has(info.id) && !matches) {
      delete verified[info.id];
      unsafeToSave = true;
    }
  }

  if (data.mode === "fill") return { verified, action: "none" };

  const canSubmit = snapshot.canSubmit && submit[0]?.isConnected && enabled(submit[0]) &&
    isSubmitButton(submit[0]) && !isSaveButton(submit[0]);
  const shouldSubmit = data.mode === "submit" && complete && canSubmit;
  const fallback = data.mode === "submit" && !shouldSubmit;
  if (!shouldSubmit) {
    if (unsafeToSave) {
      return { verified, fallback, error: "部分选项状态仍无法核对，请在学习通检查后暂时保存。" };
    }
    if (!hasAnswer) return { verified, fallback, error: "没有可暂存的已核对答案。" };
    const button = save[0];
    if (!snapshot.canSave || !button?.isConnected || !enabled(button) ||
      !isSaveButton(button) || isSubmitButton(button)) {
      return { verified, fallback, error: "找不到可用的暂时保存按钮，请在学习通核对已填答案。" };
    }
    button.click();
    return { verified, fallback, action: "save" };
  }

  function submitConfirmations() {
    return Array.from(new Set(documents.flatMap((item) =>
      Array.from(item.querySelectorAll('[onclick*="submitCheckTimes"], #workpop a, #workpop button'))
        .filter((element) => enabled(element) && /^(确定|确认|提交|确定提交|确认提交|确认交卷)$/.test(label(element)) &&
          (/\bsubmitCheckTimes\s*\(/.test(element.getAttribute("onclick") || "") ||
            /提交|交卷/.test(text(element.closest("#workpop")))))
    )));
  }

  const prior = new Set(submitConfirmations());
  submit[0].click();

  for (let i = 0; i < 15; i++) {
    if (!doc.defaultView || doc.location.href !== snapshot.url) break;
    const confirmations = submitConfirmations().filter((element) => !prior.has(element));
    if (confirmations.length === 1) {
      confirmations[0].click();
      return { verified, action: "confirm" };
    }
    if (confirmations.length > 1) break;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return { verified, action: "submit" };
}
