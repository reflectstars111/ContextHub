"use strict";

// Local-only comparisons. No answer, filled template or rating is posted to the Hub.
let evaluation = null;
function resetEvaluation() {
  evaluation = null;
  $("evaluation-dialog").close();
  $("eval-models").replaceChildren();
  for (const id of ["eval-required", "eval-excluded", "eval-file"]) $(id).value = "";
  $("eval-json").checked = false;
  $("eval-input").textContent = $("eval-status").textContent = $("eval-summary").textContent = "";
}
function evaluationSide(letter) {
  const panel = node("section", "eval-side");
  function field(label, tag, max) {
    const wrapper = node("label", "field-label", label);
    const input = node(tag, "text-input");
    input.autocomplete = "off"; input.spellcheck = false;
    if (max) input.maxLength = max;
    wrapper.append(input); panel.append(wrapper);
    return input;
  }
  const model = field("模型 " + letter, "input", 128);
  const answer = field("模型回答", "textarea", 100000);
  answer.rows = 7;
  const rating = field("人工评分", "select");
  for (const value of ["", "1", "2", "3", "4", "5"]) rating.add(new Option(value ? value + " / 5" : "暂不评分", value));
  const result = node("p", "eval-result");
  panel.append(result);
  $("eval-models").append(panel);
  const side = { model, answer, rating, result, elapsed_ms: null };
  for (const input of [model, answer]) input.addEventListener("input", () => {
    side.elapsed_ms = null;
    rating.value = "";
  });
  return side;
}
function openEvaluation(input) {
  const reader = state.reader;
  if (!isPrompt(reader) || reader.kind !== "hub") return;
  if (evaluation && evaluation.preview !== input && !window.confirm("试填内容已改变。是否清空原评测并使用新输入？取消可继续查看原评测。")) {
    $("evaluation-dialog").showModal(); return;
  }
  if (!evaluation || evaluation.preview !== input) {
    resetEvaluation();
    evaluation = { package_id: reader.id, version_id: reader.version.id, input, preview: input,
      sides: [evaluationSide("A"), evaluationSide("B")] };
    $("eval-version").textContent = reader.title + " · v" + reader.version.number;
    renderEvaluation();
  }
  $("evaluation-dialog").showModal();
}
function renderEvaluation() {
  if (!evaluation) return;
  const { input, sides } = evaluation;
  $("eval-input").textContent = input || "请先返回模板填完变量，或直接导入当前版本的评测结果。";
  $("eval-source").open = !input;
  $("eval-copy").disabled = $("eval-task").disabled = !input;
  const rules = [];
  for (const id of ["eval-required", "eval-excluded"]) {
    const terms = new Set($(id).value.split("\n").map(t => t.trim()).filter(Boolean));
    for (const term of terms) rules.push({ name: term, test: text => text.includes(term) === (id === "eval-required") });
  }
  if ($("eval-json").checked) rules.push({ name: "有效 JSON", test: text => {
    try { JSON.parse(text); return true; } catch { return false; }
  } });
  const scores = sides.map(side => {
    const text = side.answer.value;
    if (!text.trim()) { side.result.textContent = "等待回答"; return null; }
    const missed = rules.filter(rule => !rule.test(text));
    const passed = rules.length - missed.length;
    const labels = [Array.from(text).length + " 字符"];
    if (side.elapsed_ms !== null) labels.push(side.elapsed_ms + " ms");
    if (rules.length) labels.push("通过 " + passed + "/" + rules.length + " 项");
    if (missed.length) labels.push("未通过：" + missed.map(r => r.name).join("、"));
    side.result.textContent = labels.join(" · ");
    return passed;
  });
  const names = sides.map(side => side.model.value.trim());
  const error = !input ? "缺少评测输入" : !names.every(Boolean) || names[0] === names[1] ? "请填写两个不同的模型名"
    : scores.includes(null) ? "请补充两份回答" : "";
  $("eval-save").disabled = Boolean(error);
  $("eval-summary").textContent = error || (!rules.length ? "可添加规则检查回答"
    : scores[0] === scores[1] ? "通过的规则数相同" : "模型 " + (scores[0] > scores[1] ? "A" : "B") + " 通过的规则更多");
  return scores;
}
function exportEvaluation(report) {
  const { input, package_id, version_id, sides } = evaluation;
  const data = { format: "contexthub-eval-v1", package_id, version_id, input,
    required: $("eval-required").value, excluded: $("eval-excluded").value, json: $("eval-json").checked };
  if (report) {
    const scores = renderEvaluation();
    data.results = sides.map((side, i) => ({ model: side.model.value.trim(), answer: side.answer.value,
      elapsed_ms: side.elapsed_ms, rating: side.rating.value, passed: scores[i] }));
  }
  saveBlob(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), report ? "result.json" : "case.json");
}
async function importEvaluation(file) {
  const current = evaluation;
  if (!file || !current) return;
  try {
    if (file.size > 8 * 1024 * 1024) throw new Error("文件超过 8 MiB");
    const data = JSON.parse(await file.text());
    if (current !== evaluation) return;
    if (data.format !== "contexthub-eval-v1" || data.package_id !== current.package_id || data.version_id !== current.version_id) {
      throw new Error("请选择同一提示词、同一版本的评测结果。");
    }
    const text = (s, max) => typeof s === "string" && s.length <= max;
    if (!text(data.input, 1000000) || !data.input.trim() || !text(data.required, 1000) || !text(data.excluded, 1000)
        || typeof data.json !== "boolean" || !Array.isArray(data.results) || data.results.length !== 2
        || !data.results.every(r => r && text(r.model, 128) && r.model.trim() && text(r.answer, 100000) && r.answer.trim()
          && (r.elapsed_ms == null || (Number.isSafeInteger(r.elapsed_ms) && r.elapsed_ms >= 0))
          && ["", "1", "2", "3", "4", "5"].includes(r.rating ?? ""))) throw new Error("结果文件格式不正确，请检查模型、回答和规则。");
    if ((current.input && data.input !== current.input || current.sides.some(s => s.answer.value))
        && !window.confirm("导入将替换当前评测输入、规则和回答。是否继续？")) return;
    current.input = data.input;
    $("eval-required").value = data.required;
    $("eval-excluded").value = data.excluded;
    $("eval-json").checked = data.json;
    current.sides.forEach((side, i) => {
      const row = data.results[i];
      side.model.value = row.model; side.answer.value = row.answer;
      side.elapsed_ms = row.elapsed_ms ?? null; side.rating.value = row.rating ?? "";
    });
    renderEvaluation();
    $("eval-source").open = true;
    $("eval-status").textContent = "已导入并重新计算规则。请核对文件中的输入。";
  } catch (error) {
    if (current === evaluation) $("eval-status").textContent = errorMessage(error);
  }
}
function bindEvaluationEvents() {
  $("evaluation-dialog").addEventListener("input", event => {
    if (event.target !== $("eval-file")) { $("eval-status").textContent = ""; renderEvaluation(); }
  });
  $("eval-copy").addEventListener("click", async () => {
    try { await copyText(evaluation.input); $("eval-status").textContent = "已复制输入"; }
    catch (error) { $("eval-status").textContent = errorMessage(error); }
  });
  $("eval-task").addEventListener("click", () => exportEvaluation(false));
  $("eval-save").addEventListener("click", () => exportEvaluation(true));
  $("eval-load").addEventListener("click", () => $("eval-file").click());
  $("eval-file").addEventListener("change", event => {
    importEvaluation(event.target.files[0]); event.target.value = "";
  });
}
