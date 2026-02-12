// ===== Endpoints =====
const ENDPOINT_LIST = "{{ url_for('api_data.get_json_list') }}";
const ENDPOINT_JOIN = "{{ url_for('api_data.join_strings') }}";
const ENDPOINT_UPLOAD = "{{ url_for('api_data.upload_json_list') }}";
const ENDPOINT_RESET = "{{ url_for('api_data.reset_json_list') }}";
const ENDPOINT_PRESETS = "{{ url_for('api_data.list_json_presets') }}";
const EP_PRESET_SELECT = "{{ url_for('api_data.select_json_preset') }}";
const EP_PRESET_CREATE = "{{ url_for('api_data.create_json_preset') }}";

const EP_CFG_SAVE = "{{ url_for('api_data.save_project_cfg') }}";
const EP_CFG_LIST = "{{ url_for('api_data.list_project_cfg') }}";
const EP_CFG_GET = "{{ url_for('api_data.get_project_cfg') }}";
const EP_CFG_LATEST = "{{ url_for('api_data.latest_project_cfg') }}";

// ===== DOM helpers =====
const $ = (s) => document.querySelector(s);

// 主要元素
const out = $("#out");
const multi = $("#multi");
const sepEl = $("#sep");              // 注意用 sepEl 避免和分隔字串重名
const badge = $("#source-badge");

// 預設相關
const presetSel = $("#preset");
const btnLoadPresets = $("#btn-load-presets");
const btnApplyPreset = $("#btn-apply-preset");
const nameInput = $("#preset-name");
const filePreset = $("#preset-file");
const overwrite = $("#preset-overwrite");
const btnCreatePreset = $("#btn-create-preset");

// 匿名上傳
const fileAnon = $("#file");
const btnUpload = $("#btn-upload");
const btnReset = $("#btn-reset");

// 專案設定
const projInput = $("#project-id");
const cfgName = $("#cfg-name");
const btnSaveCfg = $("#btn-save-cfg");
const btnLoadLatest = $("#btn-load-latest");
const btnLoadList = $("#btn-load-list");
const cfgList = $("#cfg-list");
const btnApplyCfg = $("#btn-apply-cfg");

// ===== Utils =====
const setOut = (t) => out.textContent = typeof t === "string" ? t : JSON.stringify(t, null, 2);
const setBadge = (src, label) => {
  let text = src === "preset" ? `預設：${label}` : (src === "uploaded" ? "使用者上傳" : "系統預設");
  badge.textContent = text;
  badge.className = "badge " + (src === "uploaded" ? "bg-success" : src === "preset" ? "bg-info" : "bg-secondary");
};
const selectedValues = () => Array.from(multi.selectedOptions).map(o => o.value);
const setSelected = (values) => {
  const set = new Set(values || []);
  Array.from(multi.options).forEach(o => o.selected = set.has(o.value));
};

// ===== List loading =====
async function loadList() {
  setOut("清單載入中…");
  try {
    const r = await fetch(ENDPOINT_LIST, { cache: "no-store" });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || r.statusText);
    multi.innerHTML = "";
    (d.items || []).forEach(v => {
      const o = document.createElement("option");
      o.value = v; o.textContent = v;
      multi.appendChild(o);
    });
    setBadge(d.source, d.label);
    setOut(`已載入 ${d.count} 筆（${badge.textContent}）`);
  } catch (e) { setOut("載入失敗：" + e.message); }
}

// ===== Presets =====
async function loadPresets() {
  try {
    const r = await fetch(ENDPOINT_PRESETS, { cache: "no-store" });
    const d = await r.json();
    presetSel.innerHTML = "";
    (d.presets || []).forEach(name => {
      const o = document.createElement("option"); o.value = name; o.textContent = name; presetSel.appendChild(o);
    });
    if (d.current) { presetSel.value = d.current; }
    if (!presetSel.value && presetSel.options.length) presetSel.selectedIndex = 0;
  } catch (e) { setOut("取得預設清單失敗：" + e.message); }
}

async function applyPreset() {
  const name = presetSel.value;
  if (!name) { setOut("請先選擇一個預設名稱"); return; }
  try {
    const r = await fetch(EP_PRESET_SELECT, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name })
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || r.statusText);
    setOut(d.message);
    await loadList();
  } catch (e) { setOut("套用預設失敗：" + e.message); }
}

async function createPreset() {
  const name = (nameInput.value || "").trim();
  const f = filePreset.files?.[0];
  if (!name) { setOut("請輸入預設名稱"); return; }
  if (!f) { setOut("請選擇要建立的 JSON 檔"); return; }
  const fd = new FormData();
  fd.append("name", name);
  fd.append("file", f, f.name);
  fd.append("overwrite", overwrite.checked ? "1" : "0");
  try {
    const r = await fetch(EP_PRESET_CREATE, { method: "POST", body: fd });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || r.statusText);
    setOut(d.message + `（${d.count} 筆）`);
    await loadPresets();
    presetSel.value = name;
    await loadList();
  } catch (e) { setOut("建立預設失敗：" + e.message); }
}

// ===== Upload / Reset =====
async function uploadAnon() {
  const f = fileAnon.files?.[0];
  if (!f) { setOut("請選擇 JSON 檔"); return; }
  const fd = new FormData(); fd.append("file", f, f.name);
  try {
    const r = await fetch(ENDPOINT_UPLOAD, { method: "POST", body: fd });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || r.statusText);
    setOut(d.message + `（${d.count} 筆）`);
    await loadList();
  } catch (e) { setOut("上傳失敗：" + e.message); }
}

async function resetAll() {
  const r = await fetch(ENDPOINT_RESET, { method: "POST" });
  const d = await r.json();
  setOut(d.message || "已重置");
  await loadList();
}

// ===== Join strings =====
async function joinSelected() {
  const items = selectedValues();
  const delimiter = sepEl.value ?? ",";
  if (!items.length) { setOut("請先選取至少一個項目。"); return; }
  try {
    const r = await fetch(ENDPOINT_JOIN, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items, sep: delimiter })
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || r.statusText);
    setOut(d.joined);
  } catch (e) { setOut("串接失敗：" + e.message); }
}

// ===== Project Configs =====
async function loadCfgListForProject() {
  const project_id = (projInput.value || "").trim();
  if (!project_id) { setOut("請先輸入 Project ID"); return; }
  try {
    const r = await fetch(`${EP_CFG_LIST}?project_id=${encodeURIComponent(project_id)}`);
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || r.statusText);
    cfgList.innerHTML = "";
    (d.configs || []).forEach(c => {
      const opt = document.createElement("option");
      const dt = c.created_at ? new Date(c.created_at * 1000).toLocaleString() : "";
      opt.value = c.id;
      opt.textContent = `[${dt}] ${c.name || c.id} (${c.count})`;
      cfgList.appendChild(opt);
    });
    setOut(`已載入歷史設定 ${(d.configs || []).length} 筆`);
  } catch (e) { setOut("載入歷史設定失敗：" + e.message); }
}

async function loadLatestForProject() {
  const project_id = (projInput.value || "").trim();
  if (!project_id) { setOut("請先輸入 Project ID"); return; }
  try {
    const r = await fetch(`${EP_CFG_LATEST}?project_id=${encodeURIComponent(project_id)}`);
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || r.statusText);
    setSelected(d.items || []);
    setOut(`已套用「上次選取」：${(d.name || d.id || "")}`);
  } catch (e) { setOut("沒有上次選取或讀取失敗：" + e.message); }
}

async function applySelectedCfg() {
  const project_id = (projInput.value || "").trim();
  const cfg_id = cfgList.value;
  if (!project_id) { setOut("請先輸入 Project ID"); return; }
  if (!cfg_id) { setOut("請從歷史設定清單選一筆"); return; }
  try {
    const r = await fetch(`${EP_CFG_GET}?project_id=${encodeURIComponent(project_id)}&id=${encodeURIComponent(cfg_id)}`);
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || r.statusText);
    setSelected(d.items || []);
    setOut(`已套用設定：${(d.name || d.id || "")}`);
  } catch (e) { setOut("套用設定失敗：" + e.message); }
}

async function saveCurrentCfg() {
  const project_id = (projInput.value || "").trim();
  if (!project_id) { setOut("請先輸入 Project ID"); return; }
  const items = selectedValues();
  if (!items.length) { setOut("請先在多選清單選至少一個項目再儲存"); return; }
  const name = (cfgName.value || "").trim();
  const metaSource = { // 只是展示，可依需求調整
    label: badge.textContent
  };
  const sepVal = (sepEl.value ?? ",");

  try {
    const r = await fetch(EP_CFG_SAVE, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ project_id, name, items, sep: sepVal, source: metaSource })
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || r.statusText);
    setOut(`已儲存設定：${d.filename}`);
    await loadCfgListForProject();
  } catch (e) { setOut("儲存失敗：" + e.message); }
}

// ===== Bind events =====
btnLoadPresets.addEventListener("click", loadPresets);
btnApplyPreset.addEventListener("click", applyPreset);
btnCreatePreset.addEventListener("click", createPreset);

btnUpload.addEventListener("click", uploadAnon);
btnReset.addEventListener("click", resetAll);

$("#btn-refresh").addEventListener("click", loadList);
$("#btn-join").addEventListener("click", joinSelected);

btnLoadList.addEventListener("click", loadCfgListForProject);
btnLoadLatest.addEventListener("click", loadLatestForProject);
btnApplyCfg.addEventListener("click", applySelectedCfg);
btnSaveCfg.addEventListener("click", saveCurrentCfg);

// 初始載入
loadPresets().then(loadList);
