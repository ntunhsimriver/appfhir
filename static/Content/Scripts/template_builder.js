const $ = s => document.querySelector(s);
const out = $("#out");
const namesSel = $("#tpl-names");
const nameInput = $("#tpl-name");
const fileInput = $("#tpl-file");
const msgInput = $("#tpl-msg");
const btnUpload = $("#btn-upload");
// const btnReload = $("#btn-reload");
const currentName = $("#current-name");
const editMsg = $("#edit-msg");
const fieldList = $("#field-list");
const newField = $("#new-field");
const btnAddField = $("#btn-add-field");
const btnSaveVersion = $("#btn-save-version");

// 僅保留需要的 API
const EP_NAMES = "{{ url_for('api_data.tpl_names') }}";
const EP_TPL_GET = "{{ url_for('api_data.tpl_get') }}";
const EP_TPL_UPLOAD = "{{ url_for('api_data.tpl_upload') }}";
const EP_TPL_SAVE = "{{ url_for('api_data.tpl_save') }}";

const setOut = t => out.textContent = typeof t === "string" ? t : JSON.stringify(t, null, 2);

function makeFieldItem(value) {
  const li = document.createElement("li");
  li.className = "list-group-item d-flex align-items-center gap-2";
  const inp = document.createElement("input");
  inp.className = "form-control";
  inp.value = value;
  inp.placeholder = "欄位名稱";
  const del = document.createElement("button");
  del.className = "btn btn-outline-danger";
  del.textContent = "刪除";
  del.addEventListener("click", () => li.remove());
  li.appendChild(inp);
  li.appendChild(del);
  return li;
}

function getFields() {
  return Array.from(fieldList.querySelectorAll("input.form-control"))
    .map(i => i.value.trim())
    .filter(Boolean);
}

// 載入所有模板名稱
async function loadNames() {
  const r = await fetch(EP_NAMES);
  const d = await r.json();
  namesSel.innerHTML = "";
  (d.names || []).forEach(n => {
    const o = document.createElement("option");
    o.value = n; o.textContent = n; namesSel.appendChild(o);
  });
  // 預設選第一個並自動載入
  if (!namesSel.value && namesSel.options.length) namesSel.selectedIndex = 0;
  if (namesSel.value) await loadTemplate(); // 自動載入
}

// 依名稱載入「最新」模板欄位
async function loadTemplate() {
  const name = namesSel.value;
  if (!name) { setOut("請先選擇模板"); return; }
  const url = `${EP_TPL_GET}?name=${encodeURIComponent(name)}`; // 不帶 id = 最新
  const r = await fetch(url);
  const d = await r.json();
  if (!r.ok) { setOut(d.error || r.statusText); return; }
  currentName.value = d.template_name || name;
  fieldList.innerHTML = "";
  (d.fields || []).forEach(f => fieldList.appendChild(makeFieldItem(f)));
  setOut(`已載入模板：${currentName.value}（${(d.fields || []).length} 項）`);
}

// 上傳 JSON 建立新版本（自動成為最新）
async function uploadTemplate() {
  const name = (nameInput.value || "").trim();
  const f = fileInput.files?.[0];
  const message = (msgInput.value || "").trim();
  if (!name) { setOut("請輸入模板名稱"); return; }
  if (!f) { setOut("請選擇 JSON 檔"); return; }
  const fd = new FormData();
  fd.append("name", name);
  fd.append("file", f, f.name);
  fd.append("message", message);
  const r = await fetch(EP_TPL_UPLOAD, { method: "POST", body: fd });
  const d = await r.json();
  if (!r.ok) { setOut(d.error || r.statusText); return; }
  setOut(`已建立版本：${d.id}`);
  // 重新載入名稱清單並選中該名稱
  await loadNames();
  namesSel.value = name;
  await loadTemplate();
}

// 以目前欄位儲存為新版本（最新）
async function saveVersion() {
  const name = (currentName.value || "").trim();
  const message = (editMsg.value || "").trim();
  const fields = getFields();
  if (!name) { setOut("目前模板名稱為空"); return; }
  if (!fields.length) { setOut("欄位不可為空"); return; }
  const r = await fetch(EP_TPL_SAVE, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, fields, message })
  });
  const d = await r.json();
  if (!r.ok) { setOut(d.error || r.statusText); return; }
  setOut(`已儲存新版本：${d.id}`);
  await loadTemplate(); // 直接以最新覆蓋顯示
}

// 事件繫結
namesSel.addEventListener("change", loadTemplate);
// btnReload.addEventListener("click", loadTemplate);
btnUpload.addEventListener("click", uploadTemplate);
btnAddField.addEventListener("click", () => {
  const val = (newField.value || "").trim();
  if (!val) return;
  fieldList.appendChild(makeFieldItem(val));
  newField.value = "";
});
btnSaveVersion.addEventListener("click", saveVersion);

// 初始執行

function markInvalid(el, msg) {
  el.classList.add("is-invalid");
  // 若你有使用 Bootstrap 的 .invalid-feedback，可在 DOM 內加對應提示
  alert(msg);      // 跳出提醒
  el.focus();      // 聚焦到錯誤欄位
}

function clearInvalid(...els) {
  els.forEach(el => el.classList.remove("is-invalid"));
}

// 上傳 JSON 建立新版本（自動成為最新）
async function uploadTemplate() {
  const name = (nameInput.value || "").trim();
  const f = fileInput.files?.[0];
  const message = (msgInput.value || "").trim();

  // 先清除可能的紅框
  clearInvalid(nameInput, fileInput);

  // 必填檢查：模板名稱
  if (!name) {
    markInvalid(nameInput, "請輸入模板名稱");
    return;
  }
  // 必填檢查：檔案
  if (!f) {
    markInvalid(fileInput, "請選擇 JSON 檔");
    return;
  }

  // 防手抖：上傳期間停用按鈕
  btnUpload.disabled = true;
  btnUpload.textContent = "上傳中…";

  try {
    const fd = new FormData();
    fd.append("name", name);
    fd.append("file", f, f.name);
    fd.append("message", message);

    const r = await fetch(EP_TPL_UPLOAD, { method: "POST", body: fd });
    const d = await r.json();
    if (!r.ok) {
      alert(d.error || r.statusText || "上傳失敗");
      setOut(d.error || r.statusText);
      return;
    }

    setOut(`已建立版本：${d.id}`);
    // 重新載入名稱清單並選中該名稱
    await loadNames();
    namesSel.value = name;
    await loadTemplate();

    // 成功後清空上傳欄位
    fileInput.value = "";
    msgInput.value = "";
    nameInput.classList.remove("is-invalid");
    fileInput.classList.remove("is-invalid");
  } catch (err) {
    alert("上傳時發生錯誤");
    setOut(String(err));
  } finally {
    btnUpload.disabled = false;
    btnUpload.textContent = "上傳並建立版本";
  }
}


loadNames();
