const $ = s => document.querySelector(s);
const out = $("#out");
const namesSel = $("#tpl-names");
const fieldBox = $("#field-box");
const btnFillText1 = $("#btn-fill-text1");

const groupsBox = $("#groups");
const btnAddGroup = $("#btn-add-group");
const btnSaveLatest = $("#btn-save-latest");

// 只保留需要的 API
const EP_NAMES = "{{ url_for('api_data.tpl_names') }}";
const EP_TPL_GET = "{{ url_for('api_data.tpl_get') }}";
const EP_SEL_GET = "{{ url_for('api_data.sel_get') }}";   // 不帶 id -> 回最新
const EP_SEL_SAVE = "{{ url_for('api_data.sel_save') }}";  // 覆蓋/更新最新

const setOut = t => out.textContent = typeof t === "string" ? t : JSON.stringify(t, null, 2);

let activeGroup = null; // 目前作用中的那一組（DOM 節點）
let nextIdSeq = 1;      // 下一個預設流水號（ID1, ID2, ...）

function setActiveGroup(wrap) {
  if (activeGroup && activeGroup !== wrap) activeGroup.classList.remove("border-primary");
  activeGroup = wrap || null;
  if (activeGroup) activeGroup.classList.add("border-primary"); // 需 bootstrap 樣式
}

function recomputeNextIdSeq() {
  let maxNum = 0;
  groupsBox.querySelectorAll(".g-id").forEach(inp => {
    const m = String(inp.value || "").match(/^ID(\d+)$/i);
    if (m) {
      const n = parseInt(m[1], 10);
      if (!Number.isNaN(n) && n > maxNum) maxNum = n;
    }
  });
  nextIdSeq = maxNum + 1;
}

async function loadNames() {
  const r = await fetch(EP_NAMES); const d = await r.json();
  namesSel.innerHTML = "";
  (d.names || []).forEach(n => {
    const o = document.createElement("option"); o.value = n; o.textContent = n; namesSel.appendChild(o);
  });
  if (!namesSel.value && namesSel.options.length) namesSel.selectedIndex = 0;
  if (namesSel.value) await onTemplateChanged(); // 進頁自動載入
}

async function loadFields() {
  const name = namesSel.value; if (!name) { setOut("請選擇模板"); return; }
  const r = await fetch(`${EP_TPL_GET}?name=${encodeURIComponent(name)}`); // 取最新欄位
  const d = await r.json();
  if (!r.ok) { setOut(d.error || r.statusText); return; }
  fieldBox.innerHTML = "";
  (d.fields || []).forEach((f, i) => {
    const div = document.createElement("div");
    div.className = "col-sm-4 form-check";
    div.innerHTML = `<input class="form-check-input" type="checkbox" id="f_${i}" value="${f}">
                     <label class="form-check-label" for="f_${i}">${f}</label>`;
    fieldBox.appendChild(div);
  });
  setOut(`已載入欄位 ${(d.fields || []).length} 筆（模板：${name}）`);
}

// 讀「最新一筆」內容（無則回 false）
async function loadLatest() {
  const name = namesSel.value; if (!name) return false;
  const r = await fetch(`${EP_SEL_GET}?template=${encodeURIComponent(name)}`); // 不帶 id -> 最新
  if (r.status === 404) return false; // 後端可用 404 表示沒有資料
  const d = await r.json();
  if (!r.ok) { setOut(d.error || r.statusText); return false; }
  renderGroups(d.groups || []);
  setOut(`已載入最新內容（${(d.groups || []).length} 組）`);
  return true;
}

// 統一渲染 groups（若空就建一組預設）
function renderGroups(groups) {
  groupsBox.innerHTML = "";
  nextIdSeq = 1;
  const data = (groups && groups.length) ? groups : [{}];
  data.forEach(g => {
    const el = addGroup({
      id: g.id,
      text1: g.text1,
      text2: g.text2,
      text3: g.text3
    });
    setActiveGroup(el); // 最後一筆成為作用中
  });
  recomputeNextIdSeq(); // 避免之後新增重複
}

function makeGroup(init) {
  const wrap = document.createElement("div");
  wrap.className = "border rounded p-3 mb-3";
  wrap.innerHTML = `
    <div class="row g-2 mb-2">
      <div class="col-sm-2">
        <label class="form-label">識別欄位（可編輯）</label>
        <input class="form-control g-id" placeholder="ID">
      </div>
      <div class="col-sm-3">
        <label class="form-label">文字框1（欄位）</label>
        <input class="form-control g-text1" placeholder="欄位（可手動編輯）">
      </div>
      <div class="col-sm-3">
        <label class="form-label">文字框2（模板名稱）</label>
        <input class="form-control g-text2" placeholder="模板名稱">
      </div>
      <div class="col-sm-3">
        <label class="form-label">文字框3（Other）</label>
        <input class="form-control g-text3" placeholder="Other">
      </div>
      <div class="col-sm-1 d-flex align-items-end">
        <button class="btn btn-outline-danger g-del">刪除</button>
      </div>
    </div>`;
  const idInp = wrap.querySelector(".g-id");
  const t1 = wrap.querySelector(".g-text1");
  const t2 = wrap.querySelector(".g-text2");
  const t3 = wrap.querySelector(".g-text3");
  const del = wrap.querySelector(".g-del");

  t2.value = namesSel.value || "";
  t3.value = "other";
  if (init) {
    if (init.id !== undefined) idInp.value = init.id;
    if (init.text1 !== undefined) t1.value = init.text1;
    if (init.text2 !== undefined) t2.value = init.text2;
    if (init.text3 !== undefined) t3.value = init.text3;
  }

  // 任一輸入獲得焦點就把這組設為作用中
  wrap.addEventListener("focusin", () => setActiveGroup(wrap));

  // 刪除該組
  del.addEventListener("click", () => {
    const wasActive = (wrap === activeGroup);
    wrap.remove();
    if (wasActive) {
      const last = groupsBox.querySelector(".border:last-of-type");
      setActiveGroup(last || null);
    }
  });

  return wrap;
}

function addGroup(init) {
  const g = makeGroup(init);
  groupsBox.appendChild(g);

  // 未指定 id → 自動帶入 ID<nextIdSeq>
  if (!init || init.id === undefined || init.id === "") {
    const idInp = g.querySelector(".g-id");
    idInp.value = `ID${nextIdSeq}`;
    nextIdSeq += 1;
  }
  return g;
}

function getCheckedFields() {
  return Array.from(fieldBox.querySelectorAll("input.form-check-input:checked")).map(i => i.value);
}

btnAddGroup.addEventListener("click", () => {
  const g = addGroup();
  setActiveGroup(g);
  g.querySelector(".g-text1").focus();
});

// 將勾選欄位填到「作用中組」的文字框1
btnFillText1.addEventListener("click", () => {
  const checked = getCheckedFields();
  if (!checked.length) { setOut("請先勾選欄位"); return; }

  let targetGroup = activeGroup;
  if (!targetGroup) {
    targetGroup = addGroup();
    setActiveGroup(targetGroup);
  }
  const input = targetGroup.querySelector(".g-text1");
  input.value = checked.join(",");
  input.focus();
});

// 蒐集目前畫面上的 groups
function collectGroups() {
  return Array.from(groupsBox.querySelectorAll(".border")).map(box => ({
    id: box.querySelector(".g-id").value || "",
    text1: box.querySelector(".g-text1").value || "",
    text2: box.querySelector(".g-text2").value || "",
    text3: box.querySelector(".g-text3").value || "",
  })).filter(g => (g.id || g.text1 || g.text2 || g.text3));
}

// 儲存為「最新」（覆蓋）
btnSaveLatest.addEventListener("click", async () => {
  const name = namesSel.value; if (!name) { setOut("請選擇模板"); return; }
  const groups = collectGroups();
  if (!groups.length) { setOut("目前沒有任何組可儲存"); return; }

  btnSaveLatest.disabled = true; btnSaveLatest.textContent = "儲存中…";
  try {
    const r = await fetch(EP_SEL_SAVE, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ template: name, groups, latest: true }) // latest: true 供後端判斷覆蓋
    });
    const d = await r.json();
    if (!r.ok) { setOut(d.error || r.statusText); alert(d.error || "儲存失敗"); return; }
    setOut(`已儲存（覆蓋最新）：${d.id || "latest"}`);
    alert("已儲存最新！");
  } catch (err) {
    setOut(String(err)); alert("儲存時發生錯誤");
  } finally {
    btnSaveLatest.disabled = false; btnSaveLatest.textContent = "儲存（覆蓋最新）";
  }
});

// 模板變更 → 1) 載欄位 2) 嘗試載入最新 3) 無資料則建立一組空白
async function onTemplateChanged() {
  await loadFields();
  const ok = await loadLatest();
  if (!ok) renderGroups([]);
}

// 初始
loadNames();
namesSel.addEventListener("change", onTemplateChanged);
