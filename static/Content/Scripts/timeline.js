// timeline.js

// 全域資料與 D3 目標
let allData = [];
let svg = d3.select("svg");

// 讀取資料
fetch('/timelineOutput')
  .then(res => res.json())
  .then(data => {
    if (!Array.isArray(data) || data.length === 0) {
      document.getElementById('eventList').textContent = '尚無資料可顯示，請到管理裡面資料更新。';
      d3.select("#details").style("display", "block");
      d3.select("svg").style("display", "none");
      d3.select(".controls").style("display", "none");
      return;
    }
    allData = data;
    populateLimitSelector();
    render(data.slice(0, 10));
  })
  .catch(err => {
    document.getElementById('eventList').textContent = '讀取例外：' + err;
    d3.select("svg").style("display", "none");
  });

// ====== UI：顯示筆數下拉 ======
function populateLimitSelector() {
  const selector = document.getElementById('limitSelect');
  const options = [10, 20, 50, 100, 'all'];
  selector.innerHTML = '';
  options.forEach(opt => {
    const option = document.createElement('option');
    option.value = opt;
    option.textContent = opt === 'all' ? '全部' : opt;
    selector.appendChild(option);
  });
  selector.value = 10;
  selector.addEventListener('change', () => {
    const val = selector.value;
    const limited = val === 'all' ? allData : allData.slice(0, +val);
    render(limited);
  });
}

// ====== 同頁顯示細節（不跳新分頁） ======
function showDetail(titleText, data) {
  const panel = document.getElementById('detailPanel');
  if (!panel) return;

  // 確保顯示
  panel.style.display = 'block';

  // 確保事件委派已建立
  ensureRefDelegation();

  // 設定標題
  let title = document.getElementById('detailPanelTitle');
  if (!title) {
    title = document.createElement('div');
    title.id = 'detailPanelTitle';
    title.style.fontWeight = 'bold';
    title.style.marginBottom = '6px';
    panel.prepend(title);
  }
  title.textContent = titleText || 'Details';

  // 設定內容
  let body = document.getElementById('detailPanelBody');
  if (!body) {
    body = document.createElement('pre');
    body.id = 'detailPanelBody';
    body.style.whiteSpace = 'pre-wrap';
    panel.appendChild(body);
  }

  if (typeof data === 'string') {
    const s = data.trim();
    if (s.startsWith('<') && s.endsWith('>')) {
      body.innerHTML = s;
    } else {
      body.textContent = s;
    }
  } else {
    body.textContent = JSON.stringify(data, null, 2);
  }
}

// 取代舊的 fetchAndShow（其餘程式保持不變）
async function fetchAndShow(type, id, codeLabel) {
  if (!id) return;
  try {
    console.log("type:")
    console.log(type)

    console.log("id:")
    console.log(id)

    const r = await fetch(`/api/fhir/${type}/${encodeURIComponent(id)}`);
    // 有些後端會回 {ok,data}，有些直接回資源；先吃 json，再挑 data 或原物件
    const j = await r.json().catch(() => ({}));
    const res = (j && typeof j === 'object' && 'data' in j) ? j.data : j;

    if (!r.ok || j?.ok === false || !res) {
      showDetail(`${type} ${codeLabel || id}`, { error: j?.message || r.statusText || '取得失敗' });
      return;
    }

    // 嘗試依 resourceType 智慧渲染；若無 resourceType，就用呼叫的 type 當提示
    const html = renderFHIRResource(res, type);
    showDetail(`${res?.resourceType || type} ${codeLabel || id}`, html || res);
  } catch (e) {
    showDetail(`${type} ${codeLabel || id}`, { error: String(e) });
  }
}


/* ========= 安全存取與共用工具 ========= */
const _fmt = {
  date(s) {
    if (!s) return '—';
    // 支援 YYYY-MM-DD 與 ISO；只給日期時避免時區偏移
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const d = new Date(s);
    if (isNaN(d)) return String(s);
    const y = d.getFullYear();
    const m = String(d.getMonth()+1).padStart(2,'0');
    const dd = String(d.getDate()).padStart(2,'0');
    const hh = String(d.getHours()).padStart(2,'0');
    const mi = String(d.getMinutes()).padStart(2,'0');
    return `${y}-${m}-${dd}${(d.getHours()+d.getMinutes()>0) ? ` ${hh}:${mi}` : ''}`;
  },
  gender(g) {
    const s = String(g || '').toLowerCase();
    return s === 'male' ? '男' :
           s === 'female' ? '女' :
           s === 'other' ? '其他' :
           s === 'unknown' ? '未知' : (g || '—');
  }
};

// 取 coding 顯示字串
function codingDisplay(codeable) {
  if (!codeable) return '—';
  const txt = codeable.text;
  const c0 = Array.isArray(codeable.coding) ? codeable.coding[0] : null;
  return txt || c0?.display || c0?.code || '—';
}

// Key-Value 區塊
function kv(title, value) {
  return `<div style="display:grid;grid-template-columns:140px 1fr;gap:8px;margin:4px 0;">
    <div style="color:#6b7280">${title}</div>
    <div>${value ?? '—'}</div>
  </div>`;
}

// 將 name 陣列轉成「姓/名/全名」
function nameDisplay(nameArr) {
  if (!Array.isArray(nameArr) || nameArr.length === 0) return '—';
  const n = nameArr[0];
  const full = n.text || [n.family, ...(n.given || [])].filter(Boolean).join(' ');
  return full || '—';
}

// 將 identifier 陣列做成小膠囊
function identifiersDisplay(ids) {
  if (!Array.isArray(ids) || ids.length === 0) return '—';
  return ids.map((it) => {
    const sys = it.system ? `${it.system} <br>` : '';
    const val = it.value || '—';
    return `${sys}${val}`;
  }).join('\n');
}

// 地址顯示（單筆）
function addressDisplay(addrArr) {
  if (!Array.isArray(addrArr) || addrArr.length === 0) return '—';
  const a = addrArr[0];
  const parts = [
    ...(Array.isArray(a.line) ? a.line : []),
    a.city, a.district, a.state, a.postalCode, a.country
  ].filter(Boolean);
  return parts.join(' ');
}

// period 顯示
function periodDisplay(p) {
  if (!p) return '—';
  const s = p.start ? _fmt.date(p.start) : '—';
  const e = p.end ? _fmt.date(p.end) : '—';
  return `${s} ~ ${e}`;
}

// 把 "ResourceType/ID" 轉成可點 span（用事件委派處理點擊）
function refLinkHTML(ref) {
  if (!ref) return '—';
  const m = String(ref).match(/^([A-Za-z]+)\/([A-Za-z0-9\-.]{1,64})$/);
  if (!m) return String(ref); // 非標準 pattern 就原樣顯示
  const [, typ, id] = m;
  return `<span class="ref-link"
                 data-typ="${typ.toLowerCase()}"
                 data-id="${id}"
                 data-ref="${ref}"
                 style="color:#0d6efd;cursor:pointer;text-decoration:underline;">${ref}</span>`;
}

// Reference[] -> 以頓號串接的可點清單
function refsListHTML(arr) {
  if (!Array.isArray(arr) || arr.length === 0) return '—';
  return arr.map(r => refLinkHTML(r?.reference || r?.display || '')).join('、');
}

// 聯絡資訊：把 phone / email 變可點
function telecomDisplay(ts) {
  if (!Array.isArray(ts) || ts.length === 0) return '—';
  return ts.map(t => {
    const sys = (t.system || '').toLowerCase();
    const val = t.value || '';
    if (!val) return '';
    if (sys === 'phone' || sys === 'tel') return `<a href="tel:${val}">${val}</a>`;
    if (sys === 'email') return `<a href="mailto:${val}">${val}</a>`;
    return `${t.system || ''}:${val}`;
  }).filter(Boolean).join('，') || '—';
}

function ensureRefDelegation() {
  const panel = document.getElementById('detailPanel');
  if (!panel || panel.__hasRefDelegation) return;
  panel.__hasRefDelegation = true;

  panel.addEventListener('click', (e) => {
    const el = e.target.closest('.ref-link');
    if (!el || !panel.contains(el)) return;

    const typ = el.getAttribute('data-typ');
    const id  = el.getAttribute('data-id');
    const lbl = el.getAttribute('data-ref') || `${typ}/${id}`;
    if (typ && id) {
      fetchAndShow(typ, id, lbl);
    }
  });
}

/* ========= 各資源渲染 ========= */

// Patient
function renderPatientHTML(p) {
  return [
    kv('ID', p.id || '—'),
    kv('姓名', nameDisplay(p.name)),
    kv('性別', _fmt.gender(p.gender)),
    kv('生日', _fmt.date(p.birthDate)),
    kv('死亡', p.deceasedBoolean === true ? '是' : (p.deceasedDateTime ? _fmt.date(p.deceasedDateTime) : '否')),
    kv('識別碼', identifiersDisplay(p.identifier)),
    kv('地址', addressDisplay(p.address)),
    // kv('聯絡', Array.isArray(p.telecom) ? p.telecom.map(t => `${t.system || ''}:${t.value || ''}`).join('，') || '—' : '—'),
    kv('聯絡', telecomDisplay(p.telecom)),
    kv('版本/更新', `v${p?.meta?.versionId ?? '—'} / ${p?.meta?.lastUpdated ? _fmt.date(p.meta.lastUpdated) : '—'}`)
  ].join('');
}

// Condition
function renderConditionHTML(c) {
  return [
    kv('ID', c.id || '—'),
    kv('診斷', codingDisplay(c.code)),
    kv('診斷系統', c.code?.coding?.[0]?.system || '—'),
    kv('診斷代碼', c.code?.coding?.[0]?.code || '—'),
    kv('臨床狀態', codingDisplay(c.clinicalStatus)),
    kv('驗證狀態', codingDisplay(c.verificationStatus)),
    kv('起始時間', _fmt.date(c.onsetDateTime || c.onsetDate || c.onsetPeriod?.start)),
    kv('結束時間', _fmt.date(c.abatementDateTime || c.abatementDate || c.abatementPeriod?.end)),
    // kv('主體', c?.subject?.reference || '—'),
    // kv('就診紀錄', c?.encounter?.reference || '—')
    kv('主體', refLinkHTML(c?.subject?.reference) || '—'),
    kv('就診紀錄', refLinkHTML(c?.encounter?.reference) || '—')
  ].join('');
}
// 處理 Medication / MedicationRequest / MedicationStatement
// 取第一個 coding
function firstCoding(x) {
  const c = x?.coding?.[0];
  return c ? { system: c.system, code: c.code, display: c.display } : {};
}

// 顯示 coding 的簡單文字
function codingText(x) {
  if (!x) return '—';
  const c = firstCoding(x);
  const t = x.text || c.display || c.code || '';
  return t || '—';
}

// 劑量字串 (相容 doseQuantity 與 dose.value/unit 兩種寫法)
function doseString(d) {
  const dr0 = d?.doseAndRate?.[0];
  const q = dr0?.doseQuantity || dr0?.dose;
  if (!q) return '';
  const v = q.value ?? q?.numerator?.value; // 兼容 Quantity 或 Ratio
  const u = q.unit ?? q?.numerator?.unit ?? '';
  return (v !== undefined && v !== null) ? `${v}${u || ''}` : '';
}

// 頻率 / 部位
function timingText(d) {
  return d?.timing?.code ? codingText(d.timing.code) : '';
}
function siteText(d) {
  return d?.site ? codingText(d.site) : '';
}

// 期間顯示
function _periodOrDate(p, dt) {
  return p ? periodDisplay(p) : _fmt.date(dt);
}

// Medication / MedicationRequest / MedicationStatement 皆可能
function renderMedicationHTML(m) {
  const rt = m.resourceType || '';

  // 藥品顯示：優先 medicationCodeableConcept / code
  const medDisplay =
    m.medicationCodeableConcept ? codingText(m.medicationCodeableConcept) :
    m.code ? codingText(m.code) :
    (m.medication && typeof m.medication === 'object'
      ? (m.medication.display || (m.medication.reference ? `ref:${m.medication.reference}` : '—'))
      : '—');

  // 取藥品代碼 coding（若需要顯示 system / code）
  const medCode = firstCoding(m.medicationCodeableConcept || m.code || null);

  // 劑量說明（自動組裝：頻率 · 劑量 · 部位）
  const dosage =
    Array.isArray(m.dosageInstruction) && m.dosageInstruction.length
      ? m.dosageInstruction.map(d => {
          const parts = [
            timingText(d),                 // 使用頻率（如 STAT 等）
            doseString(d),                 // 劑量
            siteText(d)                    // 部位/途徑
          ].filter(Boolean);
          // 若 d.text 有值則優先使用 d.text；否則用 parts
          return d.text || parts.join(' · ');
        }).filter(Boolean).join('<br>')
      : '—';

  // 額外拆出：頻率 / 部位 / 劑量（首筆）
  const d0 = Array.isArray(m.dosageInstruction) ? m.dosageInstruction[0] : null;
  const freq = d0 ? (d0.text ? '' : timingText(d0)) : ''; // 若 text 已含說明，可不重複
  const site = d0 ? siteText(d0) : '';
  const doseSolo = d0 ? doseString(d0) : '';

  // 期間/日期：MedicationRequest => validityPeriod 或 authoredOn；其他 => effectivePeriod / effectiveDateTime
  const due =
    rt === 'MedicationRequest'
      ? (_periodOrDate(m?.dispenseRequest?.validityPeriod, m?.authoredOn))
      : (_periodOrDate(m?.effectivePeriod, m?.effectiveDateTime));

  // 類別 / 會診科別
  const categoryText = Array.isArray(m.category) && m.category.length ? codingText(m.category[0]) : '—';
  const performerTypeText = m.performerType ? codingText(m.performerType) : '—';

  // 發藥數量
  const qty = m?.dispenseRequest?.quantity;
  const qtyText = qty ? [qty.value, qty.unit].filter(Boolean).join(' ') : '—';

  // 識別碼（小膠囊）
  // const identifiers = identifiersDisplay(m.identifier);

  return [
    kv('ID', m.id || '—'),
    kv('狀態', m.status || '—'),
    kv('意圖', m.intent || '—'),
    kv('藥品/處方', medDisplay),
    kv('藥品代碼系統', medCode.system || '—'),
    kv('藥品代碼', medCode.code || '—'),
    kv('類別', categoryText),
    kv('會診科別', performerTypeText),
    kv('劑量說明', dosage),
    kv('使用頻率', freq || '—'),
    kv('給藥部位/途徑', site || '—'),
    kv('單次劑量', doseSolo || '—'),
    kv('發藥數量', qtyText),
    kv('期間/日期', due || '—'),
    kv('對象', refLinkHTML(m?.subject?.reference) || '—'),
    kv('就診', refLinkHTML(m?.encounter?.reference) || '—'),
    // kv('對象', m?.subject?.reference || '—'),
    // kv('就診', m?.encounter?.reference || '—'),
    kv('識別碼', identifiersDisplay(m.identifier)),
    kv('版本/更新', `v${m?.meta?.versionId ?? '—'} / ${m?.meta?.lastUpdated ? _fmt.date(m.meta.lastUpdated) : '—'}`)
  ].join('');
}

// Procedure
// 取第一個 coding 的小工具
function firstCoding(x) {
  const c = x?.coding?.[0];
  return c ? { system: c.system || '', code: c.code || '', display: c.display || '' } : { system: '', code: '', display: '' };
}
function codingText(x) {
  if (!x) return '—';
  const c = firstCoding(x);
  return x.text || c.display || c.code || '—';
}

// 將 note[] 合併
function notesText(notes) {
  if (!Array.isArray(notes) || notes.length === 0) return '—';
  return notes.map(n => n.text).filter(Boolean).join('<br>') || '—';
}

// 清理奇怪的期間（例如 end=1900-01-01 視為無效；若 end < start 也忽略 end）
function sanitizePeriod(per) {
  if (!per) return null;
  const start = per.start || null;
  let end = per.end || null;
  if (end && /^1900-01-01/.test(end)) end = null;
  if (start && end && new Date(end) < new Date(start)) end = null;
  return (start || end) ? { start, end } : null;
}

// Procedure
function renderProcedureHTML(p) {
  // 基本欄位
  const codeC = firstCoding(p.code);
  const catC  = firstCoding(p.category);

  // 部位（可能多筆）
  const bodySiteText = Array.isArray(p.bodySite) && p.bodySite.length
    ? p.bodySite.map(bs => codingText(bs)).join('、')
    : '—';
  const bodySiteC = Array.isArray(p.bodySite) && p.bodySite.length
    ? firstCoding(p.bodySite[0])
    : { system: '', code: '' };

  // 期間
  const cleanPeriod = sanitizePeriod(p.performedPeriod);

  return [
    kv('ID', p.id || '—'),
    kv('處置', codingDisplay(p.code)),
    kv('處置代碼系統', codeC.system || '—'),
    kv('處置代碼', codeC.code || '—'),

    kv('類別', codingText(p.category)),
    kv('類別代碼系統', catC.system || '—'),
    kv('類別代碼', catC.code || '—'),

    kv('狀態', p.status || '—'),
    kv('執行日期', _fmt.date(p.performedDateTime || p.performedDate || p.performedPeriod?.start)),
    kv('期間', periodDisplay(cleanPeriod)),
    // kv('開始時間', _fmt.date(cleanPeriod?.start)),
    // kv('結束時間', _fmt.date(cleanPeriod?.end)),

    kv('診療部位', bodySiteText),
    kv('部位代碼系統', bodySiteC.system || '—'),
    kv('部位代碼', bodySiteC.code || '—'),

    kv('對象', refLinkHTML(p?.subject?.reference) || '—'),
    kv('就診', refLinkHTML(p?.encounter?.reference) || '—'),

    // kv('對象', p?.subject?.reference || '—'),
    // kv('就診', p?.encounter?.reference || '—'),

    kv('識別碼', identifiersDisplay(p.identifier)),
    kv('備註', notesText(p.note)),

    kv('版本/更新', `v${p?.meta?.versionId ?? '—'} / ${p?.meta?.lastUpdated ? _fmt.date(p.meta.lastUpdated) : '—'}`)
  ].join('');
}

// Observation（死因）
// 小工具：取第一個 coding
function firstCoding(x) {
  const c = x?.coding?.[0];
  return c ? { system: c.system || '', code: c.code || '', display: c.display || '' } : { system: '', code: '', display: '' };
}
function codingText(x) {
  if (!x) return '—';
  const c = firstCoding(x);
  return x.text || c.display || c.code || '—';
}

// 參考區間顯示
function refRangeText(rrs) {
  if (!Array.isArray(rrs) || rrs.length === 0) return '—';
  return rrs.map(rr => {
    const low  = rr.low  ? `${rr.low.value}${rr.low.unit || ''}`   : '';
    const high = rr.high ? `${rr.high.value}${rr.high.unit || ''}` : '';
    const range = (low || high) ? [low, high].filter(Boolean).join('–') : '';
    const typ = codingText(rr.type);
    return rr.text || range || typ || '';
  }).filter(Boolean).join('<br>') || '—';
}

// 組件顯示（code: value[+unit]）
function componentsText(cs) {
  if (!Array.isArray(cs) || cs.length === 0) return '—';
  return cs.map(c => {
    const name = codingText(c.code);
    const val =
      c.valueCodeableConcept ? codingText(c.valueCodeableConcept) :
      (c.valueString ?? c.valueInteger ?? c.valueBoolean ??
       (c.valueQuantity?.value !== undefined ? `${c.valueQuantity.value}${c.valueQuantity.unit || ''}` : ''));
    return [name, (val !== '' && val !== undefined ? val : '')].filter(Boolean).join(': ');
  }).filter(Boolean).join('<br>') || '—';
}

function renderObservationHTML(o) {
  // 結果值（原本邏輯）
  const value =
    (o.valueCodeableConcept ? codingDisplay(o.valueCodeableConcept) :
     (o.valueString ?? o.valueInteger ?? o.valueQuantity?.value ?? o.valueBoolean ?? '—'));

  // 主要碼與值的 coding
  const codeC  = firstCoding(o.code);
  const valC   = firstCoding(o.valueCodeableConcept);
  const catC   = Array.isArray(o.category) && o.category.length ? firstCoding(o.category[0]) : {system:'', code:'', display:''};

  // 時間 / 期間
  const when  = o.effectivePeriod ? periodDisplay(o.effectivePeriod) : _fmt.date(o.effectiveDateTime || o.issued);
  const start = o.effectivePeriod?.start ? _fmt.date(o.effectivePeriod.start) : '—';
  const end   = o.effectivePeriod?.end   ? _fmt.date(o.effectivePeriod.end)   : '—';

  // 施測者 / 檢體 / 裝置 / 相關關聯
  const performers = Array.isArray(o.performer) ? o.performer.map(p => p.reference || p.display).filter(Boolean).join('、') : '—';
  const basedOn    = Array.isArray(o.basedOn) ? o.basedOn.map(r => r.reference).filter(Boolean).join('、') : '—';
  const derived    = Array.isArray(o.derivedFrom) ? o.derivedFrom.map(r => r.reference).filter(Boolean).join('、') : '—';
  const members    = Array.isArray(o.hasMember) ? o.hasMember.map(r => r.reference).filter(Boolean).join('、') : '—';

  return [
    kv('ID', o.id || '—'),
    kv('狀態', o.status || '—'),

    kv('類別', Array.isArray(o.category) && o.category.length ? codingText(o.category[0]) : '—'),
    kv('類別系統', catC.system || '—'),
    kv('類別代碼', catC.code || '—'),

    kv('檢驗項目', codingDisplay(o.code)),
    kv('檢驗碼系統', codeC.system || '—'),
    kv('檢驗碼', codeC.code || '—'),

    kv('結果值', String(value)),
    kv('結果值系統', valC.system || '—'),
    kv('結果值代碼', valC.code || '—'),

    kv('時間/期間', when || '—'),
    kv('開始時間', start),
    kv('結束時間', end),

    kv('解讀', codingDisplay(o.interpretation)),
    // 若也想看解讀碼，可加上：
    kv('解讀系統', firstCoding(o.interpretation).system || '—'),
    kv('解讀代碼', firstCoding(o.interpretation).code || '—'),

    kv('參考區間', refRangeText(o.referenceRange)),
    kv('組件', componentsText(o.component)),

    // kv('施測者', performers || '—'),
    // kv('檢體', o?.specimen?.reference || '—'),
    // kv('裝置', o?.device?.reference || '—'),
    // kv('就診', o?.encounter?.reference || '—'),

    // kv('基於', basedOn || '—'),
    // kv('衍生自', derived || '—'),
    // kv('成員觀察', members || '—'),

    kv('施測者', refsListHTML(o.performer)),
    kv('檢體', refLinkHTML(o?.specimen?.reference) || '—'),
    kv('裝置', refLinkHTML(o?.device?.reference) || '—'),
    kv('就診', refLinkHTML(o?.encounter?.reference) || '—'),
    kv('基於', Array.isArray(o.basedOn) ? o.basedOn.map(r => refLinkHTML(r.reference)).join('、') || '—' : '—'),
    kv('衍生自', Array.isArray(o.derivedFrom) ? o.derivedFrom.map(r => refLinkHTML(r.reference)).join('、') || '—' : '—'),
    kv('成員觀察', Array.isArray(o.hasMember) ? o.hasMember.map(r => refLinkHTML(r.reference)).join('、') || '—' : '—'),

    kv('識別碼', identifiersDisplay(o.identifier)),
    kv('備註', Array.isArray(o.note) ? o.note.map(n => n.text).filter(Boolean).join(' / ') || '—' : '—'),

    kv('版本/更新', `v${o?.meta?.versionId ?? '—'} / ${o?.meta?.lastUpdated ? _fmt.date(o.meta.lastUpdated) : '—'}`),
    kv('對象', o?.subject?.reference || '—')
  ].join('');
}


/* ========= 依 resourceType/呼叫類別分派 ========= */
function renderFHIRResource(res, fallbackType = '') {
  const rt = (res && res.resourceType) ? String(res.resourceType) : '';
  let html = '';
  console.log("json:")
  console.log(res)

  switch (rt || fallbackType?.toLowerCase()) {
    case 'Patient':
    case 'patient':
      html = renderPatientHTML(res);
      break;

    case 'Condition':
    case 'condition':
      html = renderConditionHTML(res);
      break;

    case 'Medication':
    case 'MedicationRequest':
    case 'MedicationStatement':
    case 'medication':
      html = renderMedicationHTML(res);
      break;

    case 'Procedure':
    case 'procedure':
      html = renderProcedureHTML(res);
      break;

    case 'Observation':
    case 'observation':
      html = renderObservationHTML(res);
      break;

    default:
      // 不認得就顯示常見欄位 + 原始 JSON 按需展開
      html = [
        kv('resourceType', res?.resourceType || '—'),
        kv('id', res?.id || '—'),
        kv('status', res?.status || '—'),
        kv('subject', res?.subject?.reference || '—'),
      ].join('');
      // 你也可以選擇直接 return null 讓 showDetail 走原本 JSON 顯示
  }

  // 包一層好看一點
  return `<div>${html}</div>`;
}


// 產生可點的「文字連結」（不跳頁）
function makeInlineLink(text, onClick) {
  const span = document.createElement('span');
  span.textContent = text;
  span.className = 'inline-link';
  span.style.color = '#0d6efd';
  span.style.cursor = 'pointer';
  span.style.textDecoration = 'underline';
  span.addEventListener('click', onClick);
  return span;
}

// ====== 主渲染 ======
function render(data) {
  svg.selectAll("*").remove();

  const width = +svg.attr("width");
  const patientCount = data.length;
  const rowHeight = 40;

  const maxLabelLength = d3.max(data, d => (d.id ? d.id.length : 0)) || 0;
  const margin = {
    top: 50,
    right: 30,
    bottom: 90,
    left: Math.min(20 + maxLabelLength * 6, 200) // 每字估 6px，上限 200
  };

  const chartHeight = Math.max(100, patientCount * rowHeight);
  const svgHeight = chartHeight + margin.top + margin.bottom;
  svg.attr("height", svgHeight);

  const chartWidth = width - margin.left - margin.right;

  const chartGroup = svg.append("g")
    .attr("transform", `translate(${margin.left},${margin.top})`)
    .attr("clip-path", "url(#clip)");

  svg.append("clipPath")
    .attr("id", "clip")
    .append("rect")
    .attr("width", chartWidth)
    .attr("height", chartHeight);

  const allEvents = data.flatMap(p =>
    (p.events || []).map((e, i) => ({
      id: p.id,
      gender: p.gender,
      birth: p.birth,
      date: e.date,
      dateObj: new Date(e.date),
      items: e.items || [],
      index: i + 1
    }))
  );

  if (allEvents.length === 0) {
    document.getElementById('eventList').textContent = '此篩選無事件可顯示。';
    return;
  }

  const minDate = d3.min(allEvents, d => d.dateObj);
  const maxDate = d3.max(allEvents, d => d.dateObj);
  const start = d3.timeMonth.offset(minDate, -1);
  const end = d3.timeMonth.offset(maxDate, 1);

  const xScale = d3.scaleTime()
    .domain([start, end])
    .range([0, chartWidth * 1.5]);

  const yScale = d3.scaleBand()
    .domain([...new Set(data.map(d => d.id))])
    .range([0, chartHeight])
    .padding(0.6);

  const xAxisGroup = svg.append("g")
    .attr("transform", `translate(${margin.left}, ${svgHeight - margin.bottom})`);
  xAxisGroup.call(
    d3.axisBottom(xScale).ticks(d3.timeMonth.every(1)).tickFormat(d3.timeFormat("%Y/%m"))
  );
  xAxisGroup.selectAll("text")
    .attr("text-anchor", "end")
    .attr("dx", "-0.8em")
    .attr("dy", "0.15em")
    .attr("transform", "rotate(-40)");

  // y 軸：病人 ID（點擊同頁顯示 Patient）
  const yAxisGroup = svg.append("g")
    .attr("transform", `translate(${margin.left},${margin.top})`)
    .call(
      d3.axisLeft(yScale)
        .tickFormat(d => (d && d.length > 16 ? d.substring(0, 16) + "…" : d))
    );

  yAxisGroup.selectAll(".tick text")
    .style("cursor", "pointer")
    .style("fill", "blue")
    .on("click", (event, d) => {
      if (d) fetchAndShow('patient', String(d), d);
    })
    .append("title")
    .text(d => d);

  // 病人的事件期間線
  const patientLines = data.map(p => {
    const dates = (p.events || []).map(e => new Date(e.date));
    return {
      id: p.id,
      start: d3.min(dates),
      end: d3.max(dates)
    };
  });

  chartGroup.selectAll(".line")
    .data(patientLines)
    .enter()
    .append("line")
    .attr("x1", d => (d.start ? xScale(d.start) : 0))
    .attr("x2", d => (d.end ? xScale(d.end) : 0))
    .attr("y1", d => yScale(d.id) + yScale.bandwidth() / 2)
    .attr("y2", d => yScale(d.id) + yScale.bandwidth() / 2)
    .attr("stroke", "#bbb");

  // 各事件點
  const eventGroup = chartGroup.selectAll(".event-group")
    .data(allEvents)
    .enter()
    .append("g")
    .attr("class", "event-group")
    .attr("transform", d => `translate(${xScale(d.dateObj)}, ${yScale(d.id) + yScale.bandwidth() / 2})`);

  // 事件點點擊行為：在右側列表顯示，同頁細節可點
  const handleClick = (event, d) => {
    // 依 cond_id + cond_code 分組（同病灶/同代碼歸一組）
    const keyOf = i => `${i.cond_id || ''}||${i.cond_code || ''}`;
    const grouped = new Map();
    for (const it of (d.items || [])) {
      const k = keyOf(it);
      if (!grouped.has(k)) grouped.set(k, []);
      grouped.get(k).push(it);
    }

    const typeOrder = { condition: 0, medication: 1, procedure: 2, observation: 3 };
    const container = document.createElement('div');

    // 病人資訊（ID 也改為同頁顯示）
    const pid = String(d.id || "");
    const header = document.createElement('div');
    const pidLine = document.createElement('div');
    pidLine.append('個案：', makeInlineLink(pid, () => fetchAndShow('patient', pid, pid)));
    header.appendChild(pidLine);
    header.insertAdjacentHTML('beforeend', `
      <div>性別：${d.gender ?? '-'}</div>
      <div>出生日期：${d.birth ?? '-'}</div>
      <div>時間：${d.date ?? '-'}</div>
    `);
    container.appendChild(header);

    // 各組輸出
    for (const [, items] of grouped) {
      items.sort((a, b) => (typeOrder[a.type] ?? 99) - (typeOrder[b.type] ?? 99));
      const groupBlock = document.createElement('div');
      groupBlock.style.margin = '8px 0';

      const conds = items.filter(x => x.type === 'condition');
      const meds = items.filter(x => x.type === 'medication');
      const procs = items.filter(x => x.type === 'procedure');
      const obs = items.filter(x => x.type === 'observation');

      // condition（僅一次作為組標頭）
      if (conds.length) {
        const c0 = conds[0];
        const line = document.createElement('div');
        line.append('condition: ');
        if (c0.cond_id) line.append(makeInlineLink(c0.code, () => fetchAndShow('condition', String(c0.cond_id), c0.code)));
        else line.append(c0.code);
        groupBlock.appendChild(line);
      }

      // medication
      meds.forEach(m => {
        const line = document.createElement('div');
        line.append('medication: ');
        if (m.medi_id) line.append(makeInlineLink(m.code, () => fetchAndShow('medication', String(m.medi_id), m.code)));
        else line.append(m.code);
        groupBlock.appendChild(line);
      });

      // procedure
      procs.forEach(p => {
        const line = document.createElement('div');
        line.append('procedure: ');
        if (p.proc_id) line.append(makeInlineLink(p.code, () => fetchAndShow('procedure', String(p.proc_id), p.code)));
        else line.append(p.code);
        groupBlock.appendChild(line);
      });

      // observation（死因）
      obs.forEach(o => {
        const line = document.createElement('div');
        line.append('死因: ');
        if (o.obs_id) line.append(makeInlineLink(o.code, () => fetchAndShow('observation', String(o.obs_id), o.code)));
        else line.append(o.code);
        groupBlock.appendChild(line);
      });

      container.appendChild(groupBlock);
    }

    // 把內容塞進 eventList，並清空舊的 detail
    if(document.getElementById('details').style.display === 'none'){
      document.getElementById('details').style.display = 'block';
    }
    const holder = document.getElementById('eventList');
    holder.innerHTML = '';
    holder.appendChild(container);
    const detail = document.getElementById('detailPanel');
    
    if (detail) {
      detail.innerHTML = '';
      detail.style.display = 'none';
    }
  };

  // 圓點：可點
  eventGroup.append("circle")
    .attr("class", "event-circle")
    .attr("r", 6)
    .attr("fill", d => d.items.some(it => it.type === "observation") ? "red" : "#4db6ac")
    .style("cursor", "pointer")
    .on("click", handleClick);

  // 圓點上的索引文字：也可點
  eventGroup.append("text")
    .text(d => d.index)
    .attr("dy", 4)
    .attr("text-anchor", "middle")
    .attr("font-size", "10px")
    .attr("fill", "white")
    .style("pointer-events", "auto")
    .style("cursor", "pointer")
    .on("click", handleClick);

  // 縮放
  const zoom = d3.zoom()
    .scaleExtent([0.1, 0.8])
    .on("zoom", event => {
      const newX = event.transform.rescaleX(xScale);
      xAxisGroup.call(
        d3.axisBottom(newX)
          .ticks(d3.timeMonth.every(1))
          .tickFormat(d3.timeFormat("%Y/%m"))
      );
      xAxisGroup.selectAll("text")
        .attr("text-anchor", "end")
        .attr("dx", "-0.8em")
        .attr("dy", "0.15em")
        .attr("transform", "rotate(-40)");

      chartGroup.selectAll("line")
        .attr("x1", d => (d.start ? newX(d.start) : 0))
        .attr("x2", d => (d.end ? newX(d.end) : 0));

      chartGroup.selectAll(".event-group")
        .attr("transform", d => `translate(${newX(d.dateObj)}, ${yScale(d.id) + yScale.bandwidth() / 2})`);
    });

  svg.call(zoom).call(zoom.transform, d3.zoomIdentity.scale(0.5));
}
