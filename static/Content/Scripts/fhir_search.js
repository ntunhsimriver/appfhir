const $ = s => document.querySelector(s);
const btn = $("#btnSearch");
const btnReset = $("#btnReset");
const summary = $("#summary");
const list = $("#list");
const raw = $("#raw");

// ===== 前端分頁狀態 =====
let localDataMode = false;   // true：用本地資料清單分頁（從歷史載回）
let localFullList = [];

const paging = {
  page: 1,
  pageSize: 10,
  total: 0
};

// 本地資料（歷史載回）每頁上限與偏好 key
const MAX_LOCAL_PAGE_SIZE = 100;
const LS_HISTORY_PAGE_SIZE = 'history_page_size';

// ===== 分頁 UI =====
function ensurePagerUI() {
  if (!summary || !summary.parentNode) return; // 防止掛載點找不到
  if (document.getElementById('pagerWrap')) return;

  const wrap = document.createElement('div');
  wrap.id = 'pagerWrap';
  wrap.className = 'd-flex align-items-center justify-content-between my-2';
  wrap.innerHTML = `
    <div id="pageInfo" class="text-muted small"></div>
    <div class="d-flex align-items-center gap-2">
      <label for="pageSizeSelect" class="small mb-0">每頁</label>
      <select id="pageSizeSelect" class="form-select form-select-sm" style="width:auto">
        <option value="10">10</option>
        <option value="20">20</option>
        <option value="50">50</option>
        <option value="100">100</option>
      </select>
      <div class="btn-group ms-2">
        <button id="btnPrev" type="button" class="btn btn-sm btn-outline-secondary">上一頁</button>
        <button id="btnNext" type="button" class="btn btn-sm btn-outline-secondary">下一頁</button>
      </div>
    </div>
  `;

  // 放在 summary 後面
  summary.parentNode.insertBefore(wrap, summary.nextSibling);

  // 事件
  document.getElementById('btnPrev').addEventListener('click', () => changePage(paging.page - 1));
  document.getElementById('btnNext').addEventListener('click', () => changePage(paging.page + 1));

  const sel = document.getElementById('pageSizeSelect');
  sel.addEventListener('change', () => {
    let v = Number(sel.value) || 10;
    if (localDataMode) {
      v = Math.min(MAX_LOCAL_PAGE_SIZE, Math.max(1, v));
      paging.pageSize = v;
      paging.page = 1; // 換每頁筆數回到第 1 頁
      localStorage.setItem(LS_HISTORY_PAGE_SIZE, String(v));
      renderLocalPage();
    } else {
      // 伺服器模式不動作（僅同步顯示）
      sel.value = String(paging.pageSize);
    }
  });
}

function updatePagerUI() {
  ensurePagerUI();
  const pageInfo = document.getElementById('pageInfo');
  const btnPrev  = document.getElementById('btnPrev');
  const btnNext  = document.getElementById('btnNext');
  const sel      = document.getElementById('pageSizeSelect');
  if (!pageInfo || !btnPrev || !btnNext || !sel) return;

  const lastPage = Math.max(1, Math.ceil((paging.total || 0) / (paging.pageSize || 1)));
  const start = paging.total === 0 ? 0 : (paging.page - 1) * paging.pageSize + 1;
  const end   = Math.min(paging.total, paging.page * paging.pageSize);

  pageInfo.textContent = (paging.total > 0)
    ? `第 ${paging.page} / ${lastPage} 頁．顯示第 ${start}-${end} 筆，共 ${paging.total} 筆`
    : `沒有資料`;

  btnPrev.disabled = (paging.page <= 1 || paging.total === 0);
  btnNext.disabled = (paging.page >= lastPage || paging.total === 0);

  // 下拉：本地模式可選、伺服器模式禁用；同步目前 pageSize
  sel.disabled = !localDataMode;
  const current = String(paging.pageSize);
  if ([...sel.options].every(o => o.value !== current)) {
    // 若不是預設選項（例如 15），就挑最近的（這裡用 40 當兜底）
    sel.value = '40';
  } else {
    sel.value = current;
  }
}

// 只保留一個 changePage（依模式決定切頁方式）
async function changePage(nextPage) {
  const lastPage = Math.max(1, Math.ceil((paging.total || 0) / (paging.pageSize || 1)));
  const p = Math.min(Math.max(1, nextPage), lastPage);
  if (p === paging.page) return;
  paging.page = p;
  if (localDataMode) {
    renderLocalPage();      // 本地清單直接切片渲染
  } else {
    await doSearch();       // 伺服器分頁：重送查詢
  }
}

// ===== 查詢（伺服器分頁）=====
btn.addEventListener("click", async () => {
  paging.page = 1;
  paging.pageSize = $("#count")?.value ? Number($("#count").value) : paging.pageSize;
  await doSearch();
});

async function doSearch() {
  localDataMode = false; // 回到伺服器分頁模式
  btn.disabled = true;

  summary.textContent = "查詢中…";
  list.innerHTML = "";
  raw.textContent = "";  // 清空 Raw 區塊

  const payload = {
    gender: $("#gender")?.value || "",
    birthYearFrom: $("#by_from")?.value ? Number($("#by_from").value) : null,
    birthYearTo: $("#by_to")?.value ? Number($("#by_to").value) : null,
    conditionCodes: ($("#cond_codes")?.value || "").split(",").map(s => s.trim()).filter(Boolean),
    conditionDateFrom: $("#cond_from")?.value || "",
    conditionDateTo: $("#cond_to")?.value || "",
    procedureCodes: ($("#proc_codes")?.value || "").split(",").map(s => s.trim()).filter(Boolean),
    medicationCodes: ($("#med_codes")?.value || "").split(",").map(s => s.trim()).filter(Boolean),

    // 分頁參數
    page: paging.page,
    pageSize: paging.pageSize,
    _count: paging.pageSize // 相容舊參數
  };

  let resp = null;
  try {
    const r = await fetch("/api/fhir/search/patients", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    try { resp = await r.json(); } catch { resp = {}; }

    if (!r.ok || resp.ok === false) {
      summary.textContent = `❌ 查詢失敗：${(resp && resp.message) || r.statusText}`;
      raw.textContent = '(無 bundle 或伺服器未回傳)';
      updatePagerUI();
      return;
    }

    // 總筆數
    paging.total = Number(resp.total ?? 0);

    // 除錯
    console.log(resp.request_url_count);
    console.log(resp.request_url);

    const start = paging.total === 0 ? 0 : (paging.page - 1) * paging.pageSize + 1;
    const end   = Math.min(paging.total, paging.page * paging.pageSize);

    summary.textContent = `✅ HTTP ${resp.http}．總筆數 ${paging.total} ｜ 本頁 ${resp.count} 筆（顯示第 ${start}-${end} 筆）`;

    // Raw 顯示
    raw.textContent = (resp && resp.bundle)
      ? JSON.stringify(resp.bundle, null, 2)
      : (resp && resp.bundleSummary)
        ? JSON.stringify(resp.bundleSummary, null, 2)
        : '(無 bundle 或伺服器未回傳)';

    // 渲染列表
    list.innerHTML = (resp.patients || []).map(p => {
      const pid = String(p.id || "");
      const url = `/api/fhir/patient/${encodeURIComponent(pid)}`;
      return (
        '<div class="border rounded p-2 mb-2">'
        + `<div><b>Patient</b>：<a href="${url}" target="_blank" rel="noopener">${pid}</a></div>`
        + `<div>gender：${p.gender ?? "-"}</div>`
        + `<div>birthDate：${p.birthDate ?? "-"}</div>`
        + '</div>'
      );
    }).join("") || "<div class='text-muted'>無符合資料</div>";

    updatePagerUI();

    // 記住最後一次查詢（供儲存）
    setLastQuery({ ...payload }, resp.patients || [], resp.count, resp.bundle || resp.bundleSummary || null);
    $("#saveHistoryBtn").style.display = 'inline-block';

  } catch (e) {
    summary.textContent = `❌ 查詢例外：${String(e)}`;
    console.error(e);
    raw.textContent = '(無 bundle 或伺服器未回傳)';
    updatePagerUI();
  } finally {
    btn.disabled = false;
  }
}

// ===== 一次抓回全部資料（用於儲存）=====
async function fetchAllPatientsForSave() {
  const base = {
    gender: $("#gender")?.value || "",
    birthYearFrom: $("#by_from")?.value ? Number($("#by_from").value) : null,
    birthYearTo: $("#by_to")?.value ? Number($("#by_to").value) : null,
    conditionCodes: ($("#cond_codes")?.value || "").split(",").map(s => s.trim()).filter(Boolean),
    conditionDateFrom: $("#cond_from")?.value || "",
    conditionDateTo: $("#cond_to")?.value || "",
    procedureCodes: ($("#proc_codes")?.value || "").split(",").map(s => s.trim()).filter(Boolean),
    medicationCodes: ($("#med_codes")?.value || "").split(",").map(s => s.trim()).filter(Boolean)
  };

  // 依後端可承受值調整（HAPI/FHIR 常見 100~200）
  const pageSize = 200;
  let page  = 1;
  let total = 0;
  let all   = [];

  while (true) {
    const payload = { ...base, page, pageSize, _count: pageSize };
    const r = await fetch("/api/fhir/search/patients", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.ok === false) {
      throw new Error((j && j.message) || r.statusText || "查詢失敗");
    }

    if (page === 1) {
      total = Number(j.total ?? 0);
      if (!total) total = (j.patients || []).length; // 退而求其次
    }

    const arr = j.patients || [];
    all.push(...arr);

    if (all.length >= total || arr.length === 0) break;
    page++;
  }

  return { all, total, conditions: base };
}

// ===== Reset =====
btnReset.addEventListener("click", () => {
  ["gender","by_from","by_to","cond_codes","cond_from","cond_to","proc_codes","med_codes","count"].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    if (el.tagName === "SELECT") el.selectedIndex = 0;
    else el.value = "";
  });
  paging.page = 1;
  paging.pageSize = 10;
  paging.total = 0;
  summary.textContent = "";
  list.innerHTML = "";
  raw.textContent = "";
  updatePagerUI();
});

// ===== 歷史儲存小工具（保留一致的 key 名稱）=====
function loadHistory() {
  try { return JSON.parse(localStorage.getItem('fhirHistory') || '[]'); }
  catch { return []; }
}
function saveHistory(hist) {
  localStorage.setItem('fhirHistory', JSON.stringify(hist));
}

// ===== 記住最後一次查詢（沿用）=====
let lastQueryConditions = null;
let lastQueryList = null;
let lastQueryCount = null;
let lastQueryBundle = null;

function setLastQuery(conditions, list, count, bundle) {
  lastQueryConditions = conditions || null;
  lastQueryList = Array.isArray(list) ? list : null;
  lastQueryCount = (typeof count === "number") ? count : (lastQueryList?.length || 0);
  lastQueryBundle = bundle || null;
}

// ===== 儲存到歷史（改為儲存「全部筆數」）=====
const saveBtn = document.getElementById('saveHistoryBtn');
const saveModal = document.getElementById('saveModal');
const cancelSave = document.getElementById('cancelSave');
const confirmSave = document.getElementById('confirmSave');

saveBtn?.addEventListener('click', () => {
  if (!lastQueryConditions) {
    alert('目前沒有可儲存的查詢條件，請先完成一次查詢。');
    return;
  }
  $("#applicantInput").value = '';
  $("#projectInput").value = '';
  saveModal.style.display = 'flex';
});

cancelSave?.addEventListener('click', () => {
  saveModal.style.display = 'none';
});

confirmSave?.addEventListener('click', async function () {
  const applicant = ($("#applicantInput")?.value || '').trim();
  const project   = ($("#projectInput")?.value || '').trim();

  const HISTORY_API  = (window.APP_ROUTES && window.APP_ROUTES.historyApi)  || "/api/history";
  const HISTORY_PAGE = (window.APP_ROUTES && window.APP_ROUTES.historyPage) || "/history";

  try {
    // 抓全部頁
    const { all, total, conditions } = await fetchAllPatientsForSave();

    // 送到歷史
    const res = await fetch(HISTORY_API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        applicant,
        project,
        conditions,
        list: all,            // 全部資料
        resultCount: total,   // 總筆數
        bundle: null          // 如需除錯可改存 lastQueryBundle 或精簡版
      })
    });
    const j = await res.json();
    if (!res.ok || j.ok === false) {
      alert("儲存失敗：" + (j.message || res.statusText));
      return;
    }
    window.location.href = HISTORY_PAGE;
  } catch (e) {
    alert("儲存例外：" + (e.message || e));
  }
});

// ===== 從歷史載回（本地分頁模式）=====
(function restoreFromHistoryIfAny(){
  const rawSel = localStorage.getItem('fhirHistory_selected');
  if (!rawSel) { updatePagerUI(); return; }
  try {
    const item = JSON.parse(rawSel);
    const c = item.conditions || {};

    // 還原條件
    $("#gender").value   = c.gender || '';
    $("#by_from").value  = c.birthYearFrom != null ? c.birthYearFrom : '';
    $("#by_to").value    = c.birthYearTo != null ? c.birthYearTo : '';
    $("#cond_codes").value = (c.conditionCodes || []).join(',');
    $("#cond_from").value  = c.conditionDateFrom || '';
    $("#cond_to").value    = c.conditionDateTo || '';
    $("#proc_codes").value = (c.procedureCodes || []).join(',');
    $("#med_codes").value  = (c.medicationCodes || []).join(',');
    $("#count").value      = c._count != null ? c._count : 50;

    // 啟用本地資料分頁
    localDataMode  = true;
    localFullList  = Array.isArray(item.list) ? item.list : [];
    paging.total   = localFullList.length;
    paging.page    = 1;

    // 讀偏好（預設 100），限制上限 100
    const pref = Number(localStorage.getItem(LS_HISTORY_PAGE_SIZE)) || MAX_LOCAL_PAGE_SIZE;
    paging.pageSize = Math.min(
      MAX_LOCAL_PAGE_SIZE,
      isFinite(pref) && pref > 0 ? pref : MAX_LOCAL_PAGE_SIZE
    );

    renderLocalPage();

    const cnt = (typeof item.resultCount === "number") ? item.resultCount : localFullList.length;
    summary.textContent = "📄 已載入「" + (item.project || '未命名計畫') + "」，總筆數：" + cnt;

    // 顯示 Raw（若歷史有存）
    if (item && item.bundle) {
      raw.textContent = JSON.stringify(item.bundle, null, 2);
    } else {
      raw.textContent = '(歷史未儲存 bundle，或為避免過大已省略)';
    }
  } catch(e) {
    console.warn('Restore failed:', e);
  } finally {
    localStorage.removeItem('fhirHistory_selected');
  }
})();

function renderLocalPage() {
  const startIdx = (paging.page - 1) * paging.pageSize;
  const slice = localFullList.slice(startIdx, startIdx + paging.pageSize);

  list.innerHTML = slice.map(p => {
    const pid = String(p.id || "");
    const url = `/api/fhir/patient/${encodeURIComponent(pid)}`;
    return (
      '<div class="border rounded p-2 mb-2">'
      + `<div><b>Patient</b>：<a href="${url}" target="_blank" rel="noopener">${pid}</a></div>`
      + `<div>gender：${p.gender ?? "-"}</div>`
      + `<div>birthDate：${p.birthDate ?? "-"}</div>`
      + '</div>'
    );
  }).join('') || "<div class='text-muted'>無符合資料</div>";

  updatePagerUI();
}
