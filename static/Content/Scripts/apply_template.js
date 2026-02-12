const $ = s => document.querySelector(s);

const namesSel = $("#tpl-names");
const groupsInfo = $("#groups-info");
const tplOut = $("#tpl-out");

const fileInput = $("#file");
const btnApply = $("#btn-apply");
const btnDownload = $("#btn-download");
const applyOut = $("#apply-out");

const EP_NAMES = "{{ url_for('api_data.tpl_names') }}";
const EP_SEL_LATEST = "{{ url_for('api_data.sel_latest') }}";   // 讀最新 groups
const EP_APPLY = "{{ url_for('api_data.apply_compose') }}"; // 開始轉換

let latestSel = null; // 目前載入的最新 groups（包含 id、groups 等）

const setTplOut = t => tplOut.textContent = typeof t === "string" ? t : JSON.stringify(t, null, 2);
const setApplyOut = t => applyOut.textContent = typeof t === "string" ? t : JSON.stringify(t, null, 2);

async function loadNames() {
  const r = await fetch(EP_NAMES);
  const d = await r.json();
  namesSel.innerHTML = "";
  (d.names || []).forEach(n => {
    const o = document.createElement("option");
    o.value = n; o.textContent = n; namesSel.appendChild(o);
  });
  if (!namesSel.value && namesSel.options.length) namesSel.selectedIndex = 0;

  // 初次載入就自動讀最新 groups
  if (namesSel.value) await loadLatest();
}

async function loadLatest() {
  const name = namesSel.value;
  if (!name) {
    groupsInfo.textContent = "請先選擇樣板";
    latestSel = null;
    btnApply.disabled = true;
    setTplOut("");
    return;
  }

  groupsInfo.textContent = "讀取最新 groups 中…";
  btnApply.disabled = true;

  const r = await fetch(`${EP_SEL_LATEST}?template=${encodeURIComponent(name)}`);
  const d = await r.json();

  if (!r.ok) {
    latestSel = null;
    groupsInfo.textContent = d.error || r.statusText || "讀取失敗";
    setTplOut(d);
    return;
  }

  latestSel = d;
  const g = d.groups || [];
  groupsInfo.textContent = `已載入最新一筆：id=${d.id}，groups=${g.length}`;
  // 樣板預覽（與轉換結果分開顯示）
  setTplOut({
    template: name,
    selection_id: d.id,
    groups_count: g.length,
    preview: Array.isArray(g) ? g.slice(0, 3) : g
  });

  // 有載到最新 groups 才允許轉換
  btnApply.disabled = false;
}

async function applyCompose() {
  const name = namesSel.value;
  if (!name) { setApplyOut("請先選擇樣板"); return; }
  if (!latestSel) { setApplyOut("請先載入此樣板的最新 groups（下拉選擇後會自動讀取）"); return; }

  const f = fileInput.files?.[0];
  if (!f) { setApplyOut("請選擇 JSON 檔"); return; }

  btnApply.disabled = true;
  btnApply.textContent = "轉換中…";
  btnDownload.classList.add("disabled");
  btnDownload.removeAttribute("href");
  setApplyOut("轉換中…");

  try {
    const fd = new FormData();
    fd.append("template", name);
    // 不帶 sel_id 代表請後端用最新；若要指定則：fd.append("sel_id", latestSel.id)
    fd.append("file", f, f.name);

    const r = await fetch(EP_APPLY, { method: "POST", body: fd });
    const d = await r.json();

    if (!r.ok) {
      setApplyOut(d.error || r.statusText || "轉換失敗");
      return;
    }

    // 轉換結果預覽（與樣板預覽分開）
    const preview = Array.isArray(d.data) ? d.data.slice(0, 3) : d.data;
    setApplyOut({
      summary: {
        template: d.template,
        selection_id: d.selection_id,
        groups: d.groups,
        count: d.count
      },
      preview
    });

    // 下載檔案
    const blob = new Blob([JSON.stringify(d.data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    btnDownload.href = url;
    btnDownload.classList.remove("disabled");
  } catch (err) {
    setApplyOut(String(err));
  } finally {
    btnApply.disabled = false;
    btnApply.textContent = "開始轉換";
  }
}

// 事件
namesSel.addEventListener("change", loadLatest);
btnApply.addEventListener("click", applyCompose);

// 初始
loadNames();
