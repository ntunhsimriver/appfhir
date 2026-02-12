// ==== 基礎工具 ====
const $  = s => document.querySelector(s);
const out = $("#out");
const BTN_RUN = $("#btn-run");
const BTN_AGG = $("#btn-agg");

const EP_EXPORT  = (window.W_ENDPOINTS && window.W_ENDPOINTS.export) || "/api/export";
const EP_MAIN    = (window.W_ENDPOINTS && window.W_ENDPOINTS.main)   || "/api/main_table";
const EP_STATUS  = (window.W_ENDPOINTS && window.W_ENDPOINTS.status) || "/api/data_status";

const LAST_MAIN2_EL = $("#last-main2");
const LAST_AGG_EL   = $("#last-agg");

function setOut(lines) {
  out.textContent = Array.isArray(lines)
    ? lines.join("\n")
    : (typeof lines === "string" ? lines : JSON.stringify(lines, null, 2));
}
async function readJsonSafe(resp) { try { return await resp.json(); } catch { return null; } }

function setText(el, text) { if (el) el.textContent = text; }
function formatTWTime(isoStr) {
  const d = new Date(isoStr);
  return d.toLocaleString("zh-TW", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  });
}

// ==== 按鈕控制 ====
function disableButtons(activeBtn) {
  // activeBtn 改文字為更新中，其它按鈕只禁用不改文字
  const buttons = [BTN_RUN, BTN_AGG];
  for (const btn of buttons) {
    if (!btn) continue;
    if (!btn.dataset.origText) btn.dataset.origText = btn.textContent || "更新資料";
    btn.disabled = true;
    if (btn === activeBtn) {
      btn.textContent = "更新中…";
    }
  }
}

function enableButtons() {
  // 恢復所有按鈕
  const buttons = [BTN_RUN, BTN_AGG];
  for (const btn of buttons) {
    if (!btn) continue;
    btn.disabled = false;
    btn.textContent = btn.dataset.origText || "更新資料";
  }
}

// ==== 狀態初始化與更新 ====
async function initStatus() {
  setText(LAST_MAIN2_EL, "讀取中…");
  setText(LAST_AGG_EL, "讀取中…");

  try {
    const res = await fetch(EP_STATUS, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    // 個案歷程 Main2.csv
    if (data?.main2?.exists && data.main2.mtime_iso) {
      setText(LAST_MAIN2_EL, formatTWTime(data.main2.mtime_iso));
    } else {
      setText(LAST_MAIN2_EL, "尚未更新，請先更新");
    }

    // 統計報表 age_gender_cross.csv
    if (data?.agg?.exists && data.agg.mtime_iso) {
      setText(LAST_AGG_EL, formatTWTime(data.agg.mtime_iso));
    } else {
      setText(LAST_AGG_EL, "尚未更新，請先更新");
    }

    // 若沒有 Main2.csv，統計報表按鈕禁用
    if (!data?.main2?.exists) {
      BTN_AGG.disabled = true;
      BTN_AGG.title = "尚未更新個案歷程（Main2.csv），無法進行統計報表更新";
    } else {
      BTN_AGG.disabled = false;
      BTN_AGG.title = "";
    }

  } catch (err) {
    console.error("讀取狀態失敗：", err);
    setText(LAST_MAIN2_EL, "讀取失敗");
    setText(LAST_AGG_EL, "讀取失敗");
    BTN_AGG.disabled = true;
  }
}

// ==== 個案歷程更新 ====
async function runAll() {
  disableButtons(BTN_RUN);
  const logs = [];
  setOut("作業尚在處理中，稍後再試...");
  try {
    logs.push("① 開始匯出資料…");
    setOut(logs);
    let r = await fetch(EP_EXPORT, { method: "POST" });
    let d = await readJsonSafe(r);
    if (!r.ok || !d || d.ok === false) {
      logs.push(`❌ 匯出失敗：${(d && (d.error || d.message)) || r.statusText}`);
      setOut(logs);
      return;
    }
    logs.push(`✅ 匯出成功：${d.ndjson_count ?? "-"} 個檔案，耗時 ${d.duration_ms ?? "-"} ms`);
    setOut(logs);

    logs.push("② 開始產生主表…");
    setOut(logs);
    r = await fetch(EP_MAIN, { method: "POST" });
    d = await readJsonSafe(r);
    if (!r.ok || !d || d.ok === false) {
      logs.push(`❌ 產生主表失敗：${(d && (d.error || d.message)) || r.statusText}`);
      setOut(logs);
      return;
    }
    logs.push(`✅ 主表完成：列數 ${d.rows ?? "-"}、欄數 ${d.cols ?? "-"}，耗時 ${d.duration_ms ?? "-"} ms`);
    logs.push("🎉 全部完成！");
    setOut(logs);

  } catch (e) {
    setOut(["❌ 執行例外：", String(e)]);
  } finally {
    enableButtons();
    await initStatus();
  }
}
BTN_RUN.addEventListener("click", runAll);

// ==== 統計報表更新 ====
async function runAggregate() {
  disableButtons(BTN_AGG);
  try {
    const r = await fetch("/api/aggregate", { method: "POST" });
    const d = await readJsonSafe(r);
    console.log("Aggregate result:", d);
    alert((d && d.message) || (r.ok ? "完成" : `失敗：${r.statusText}`));
  } catch (e) {
    console.error(e);
    alert("執行發生例外：" + String(e));
  } finally {
    enableButtons();
    await initStatus();
  }
}
// 若你的 HTML 已有 onclick="runAggregate()"，這裡不用再 addEventListener。

// ==== 頁面載入初始化 ====
document.addEventListener("DOMContentLoaded", () => {
  initStatus();
});
