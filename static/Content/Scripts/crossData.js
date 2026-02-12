

// ===== 共用：CSV =====
const CSV_URL = window.COND_CSV_URL || '/static/data/Agg_tables/AgeGender_Condition_cross_full.csv';
console.log(window.COND_CSV_URL)
let _csvCachePromise = null;
function getCsv() { if (!_csvCachePromise) _csvCachePromise = d3.csv(CSV_URL, d3.autoType); return _csvCachePromise; }

// 代碼→顯示名稱（可留空）
const CONDITION_NAME_MAP = { /* '0':'Pain', '10':'Metabolic disease', ... */ };

// ===== 啟動：先畫表格（讓 Top10 點擊能展開對應列），再畫 Top10 =====
document.addEventListener('DOMContentLoaded', () => {
  if (!window.d3) {
    ['top10-conditions-status', 'conditions-table-status'].forEach(id => {
      const el = document.getElementById(id); el && (el.textContent = '找不到 D3，請在 base.html 載入 d3@7。');
    });
    return;
  }
  const tableHost = document.getElementById('conditions-table');
  const topHost = document.getElementById('top10-conditions-chart');

  tableHost && renderAllConditionsTable(tableHost).then(() => {
    topHost && renderTop10Conditions(topHost); // 表格完成後再掛 Top10 點擊行為
  });

  window.addEventListener('resize', debounce(() => {
    topHost && renderTop10Conditions(topHost);
  }, 200));
});

/* ======================== Top 10 橫條圖（點擊 → 展開對應表格列下方） ======================== */
async function renderTop10Conditions(host) {
  const statusEl = document.getElementById('top10-conditions-status');
  statusEl && (statusEl.textContent = '載入中…');

  let raw;
  try { raw = await getCsv(); }
  catch (e) { statusEl && (statusEl.textContent = '請先至更新資料更新'); return; }
  if (!raw || !raw.length) { statusEl && (statusEl.textContent = '沒有資料可顯示。'); return; }

  const countCols = raw.columns.filter(c => c.endsWith('_count') && c !== 'row_total_count');
  const totalRow = raw.find(r => String(r.AgeGender).toLowerCase() === 'col_total');
  const totals = countCols.map(col => ({ code: col.replace(/_count$/, ''), value: Number(totalRow?.[col]) || 0 }));
  const top10 = totals.sort((a, b) => d3.descending(a.value, b.value)).slice(0, 10);

  host.innerHTML = '';
  console.log(host.clientWidth)
  const W = Math.min(host.clientWidth || 960, 1200);
  const barH = 34, innerH = barH * top10.length;
  const labels = top10.map(d => CONDITION_NAME_MAP[d.code] || d.code);
  const leftPad = measureLeftMargin(labels);
  const margin = { top: 24, right: 24, bottom: 56, left: leftPad };
  const H = margin.top + innerH + margin.bottom;

  const svg = d3.select(host).append('svg').attr('width', W).attr('height', H);
  const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);
  const innerW = W - margin.left - margin.right;

  const x = d3.scaleLinear().domain([0, d3.max(top10, d => d.value)]).nice().range([0, innerW]);
  const y = d3.scaleBand().domain(labels).range([0, innerH]).padding(0.2);

  g.append('g').attr('transform', `translate(0,${innerH})`)
    .call(d3.axisBottom(x).ticks(5).tickSize(-innerH).tickFormat(d3.format('~s')))
    .call(g => { g.selectAll('.domain').remove(); g.selectAll('.tick line').attr('stroke', '#e5e7eb'); });

  // ★★ 可點：展開對應表格列下方
  g.selectAll('rect.bar')
    .data(top10).enter().append('rect')
    .attr('class', 'bar')
    .attr('x', 0)
    .attr('y', d => y(CONDITION_NAME_MAP[d.code] || d.code))
    .attr('height', y.bandwidth())
    .attr('width', d => x(d.value))
    .attr('fill', '#2f80ed')
    .style('cursor', 'pointer')
    .on('click', (evt, d) => {
      const code = d.code, name = CONDITION_NAME_MAP[code] || code;
      const row = document.getElementById('cond-row-' + codeSlug(code));
      if (row) {
        toggleAgeSexUnderRow(code, name, row);
        row.scrollIntoView({ behavior: 'smooth', block: 'start' });
        row.classList.add('table-active'); setTimeout(() => row.classList.remove('table-active'), 900);
      }
    });

  g.selectAll('text.value')
    .data(top10).enter().append('text')
    .attr('class', 'value')
    .attr('x', d => x(d.value) + 6)
    .attr('y', d => (y(CONDITION_NAME_MAP[d.code] || d.code) + y.bandwidth() / 2) + 4)
    .text(d => d3.format(',')(d.value))
    .attr('font-size', 12).attr('fill', '#374151');

  g.append('g').call(d3.axisLeft(y)).call(g => g.selectAll('.domain').attr('opacity', 0));
  g.append('text').attr('x', -innerH / 2).attr('y', -50).attr('transform', 'rotate(-90)').attr('text-anchor', 'middle').attr('fill', '#374151').text('診斷代碼');
  g.append('text').attr('x', innerW / 2).attr('y', innerH + 40).attr('text-anchor', 'middle').attr('fill', '#374151').text('人數');

  statusEl && (statusEl.textContent = '');
}

/* ======================== 全量表格（每列可展開/收合圖表） ======================== */
async function renderAllConditionsTable(host) {
  const statusEl = document.getElementById('conditions-table-status');
  const metaEl = document.getElementById('conditions-table-meta');
  statusEl && (statusEl.textContent = '載入中…');

  let raw;
  try { raw = await getCsv(); }
  catch (e) { statusEl && (statusEl.textContent = '請先至更新資料更新'); return; }
  if (!raw || !raw.length) { statusEl && (statusEl.textContent = '沒有資料可顯示。'); return; }

  const totalRow = raw.find(r => String(r.AgeGender).toLowerCase() === 'col_total');
  const participantsTotal = Number(totalRow?.row_total_count) ||
    d3.sum(raw.filter(r => String(r.AgeGender).toLowerCase() !== 'col_total'), r => Number(r.row_total_count) || 0);

  const countCols = raw.columns.filter(c => c.endsWith('_count') && c !== 'row_total_count');
  const rows = countCols.map(col => {
    const code = col.replace(/_count$/, '');
    const value = Number(totalRow?.[col]) || d3.sum(raw, r => Number(r[col]) || 0);
    const name = CONDITION_NAME_MAP[code] || code;
    const pct = participantsTotal ? (value / participantsTotal) * 100 : 0;
    return { code, name, value, pct };
  }).sort((a, b) => d3.descending(a.value, b.value));

  metaEl && (metaEl.textContent = `${rows.length.toLocaleString()} 種代碼`);

  const fmtInt = d3.format(','), fmtPct = d3.format('.2f');
  host.innerHTML = `
    <div class="table-responsive">
      <table class="table table-sm align-middle" id="conditions-table-tbl" style="min-width:780px;">
        <thead>
          <tr>
            <th style="width:56px;">#</th>
            <th>診斷代碼</th>
            <th class="text-end" style="width:200px;">人數計次</th>
            <th class="text-end" style="width:160px; padding-left: 40px;">%</th>
          </tr>
        </thead>
        <tbody></tbody>
      </table>
    </div>`;
  const tbody = host.querySelector('tbody');

  rows.forEach((r, i) => {
    const tr = document.createElement('tr');
    tr.id = 'cond-row-' + codeSlug(r.code);                   // ★★ 讓 Top10 可以定位
    tr.style.cursor = 'pointer';
    tr.innerHTML = `
      <td>${i + 1}.</td>
      <td>
        <div>${escapeHtml(r.name)}</div>
      </td>
      <td class="text-end">${fmtInt(r.value)} / ${fmtInt(participantsTotal)}</td>
      <td class="text-end">${fmtPct(r.pct)} %</td>`;
    // 點列→在本列下方插入圖表
    tr.addEventListener('click', () => toggleAgeSexUnderRow(r.code, r.name, tr));
    tbody.appendChild(tr);
  });

  statusEl && (statusEl.textContent = '');
}

/* ======================== 展開/收合：在該列下插入一列畫圖 ======================== */
function toggleAgeSexUnderRow(code, name, tr) {
  const slug = codeSlug(code);
  const next = tr.nextElementSibling;
  // 已經展開 → 收合
  if (next && next.classList.contains('age-sex-detail') && next.dataset.for === slug) {
    next.remove(); return;
  }
  // 先把緊鄰的其他 detail 收掉（只保留多開可註解掉）
  // if(next && next.classList.contains('age-sex-detail')) next.remove();

  // 新增 detail 列
  const detailTr = document.createElement('tr');
  detailTr.className = 'age-sex-detail';
  detailTr.dataset.for = slug;
  const td = document.createElement('td');
  td.colSpan = 4;
  td.innerHTML = `
    <div class="p-3 border rounded" style="background:#f8fafc;">
      <div class="d-flex align-items-center justify-content-between mb-2">
        <div style="font-weight:600">Age + Sex — ${escapeHtml(name)} (${escapeHtml(code)})</div>
        <button type="button" class="btn btn-sm btn-outline-secondary" data-action="close">收合</button>
      </div>
      <div id="age-sex-chart-${slug}" style="width:100%;max-width:1200px;"></div>
      <div id="age-sex-status-${slug}" class="small text-muted mt-2"></div>
    </div>`;
  detailTr.appendChild(td);
  tr.parentNode.insertBefore(detailTr, tr.nextSibling);

  // 關閉鈕
  td.querySelector('[data-action="close"]').addEventListener('click', (e) => { e.stopPropagation(); detailTr.remove(); });

  // 畫圖
  const host = document.getElementById(`age-sex-chart-${slug}`);
  const st = document.getElementById(`age-sex-status-${slug}`);
  showAgeSexChartInto(code, name, host, st);
}

/* ======================== 計算並畫 Age+Sex 到指定容器 ======================== */
async function showAgeSexChartInto(code, name, host, statusEl) {
  if (!host) return;
  statusEl && (statusEl.textContent = '載入中…');

  let raw;
  try { raw = await getCsv(); }
  catch (e) { statusEl && (statusEl.textContent = '請先至更新資料更新'); return; }

  const col = `${code}_count`;
  if (!raw.columns.includes(col)) { statusEl && (statusEl.textContent = `找不到欄位 ${col}`); return; }

  const rows = raw.filter(r => {
    const ag = String(r.AgeGender || '');
    return ag.includes('_') && ag.toLowerCase() !== 'col_total';
  });

  // 聚合：age -> {age, male, female, unknown}
  const buckets = new Map();
  for (const r of rows) {
    const [sexRaw, ageRaw] = String(r.AgeGender).split('_');
    const sex = normalizeSex(sexRaw);
    const age = normalizeAge(ageRaw);
    if (!sex || !age) continue;
    const v = Number(r[col]) || 0;
    if (!buckets.has(age)) buckets.set(age, { age, male: 0, female: 0, unknown: 0 });
    buckets.get(age)[sex] += v;
  }
  const ages = Array.from(buckets.keys()).sort((a, b) => ageOrderKey(a) - ageOrderKey(b));
  const data = ages.map(a => buckets.get(a));
  const keys = ['female', 'male', 'unknown'].filter(k => d3.sum(data, d => d[k]) > 0);

  renderAgeSexStacked(host, data, keys);
  statusEl && (statusEl.textContent = '');
}

/* ======================== 堆疊柱狀圖繪製 ======================== */
function renderAgeSexStacked(host, data, keys) {
  host.innerHTML = '';

  const AGESEX_BAR_RATIO = 0.3;   // 想更寬就改 0.9，想更窄就改 0.5
  const AGESEX_BAR_MIN_PX = 1;    // 每根柱子的最小寬度（避免太細）

  const W = Math.min(host.clientWidth || 960, 1200);
  const margin = { top: 40, right: 24, bottom: 56, left: 56 };
  const H = 360, innerH = H - margin.top - margin.bottom;

  const svg = d3.select(host).append('svg').attr('width', W).attr('height', H);
  const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);
  const innerW = W - margin.left - margin.right;

  const x = d3.scaleBand().domain(data.map(d => d.age)).range([0, innerW]).paddingInner(0.2);
  const yMax = d3.max(data, d => keys.reduce((s, k) => s + (d[k] || 0), 0)) || 0;
  const y = d3.scaleLinear().domain([0, yMax]).nice().range([innerH, 0]);
  const color = d3.scaleOrdinal().domain(['female', 'male', 'unknown']).range(['#a855f7', '#1d4ed8', '#9ca3af']);

  g.append('g').attr('transform', `translate(0,${innerH})`).call(d3.axisBottom(x)).call(g => g.selectAll('.domain').attr('opacity', 0));
  g.append('g').call(d3.axisLeft(y).ticks(6).tickFormat(d3.format('~s')))
    .call(g => { g.selectAll('.domain').attr('opacity', 0); g.selectAll('.tick line').clone().attr('x2', innerW).attr('stroke', '#e5e7eb'); });

  const series = d3.stack().keys(keys)(data);
  const groups = g.selectAll('g.layer').data(series, d => d.key).enter().append('g').attr('class', 'layer').attr('fill', d => color(d.key));

  // 計算單根柱子的實際寬度與置中偏移
  const barW = Math.max(AGESEX_BAR_MIN_PX, x.bandwidth() * AGESEX_BAR_RATIO);
  const offset = (x.bandwidth() - barW) / 2;

  groups.selectAll('rect')
    .data(d => d, d => d.data.age)
    .enter().append('rect')
    .attr('x', d => x(d.data.age) + offset) // 置中
    .attr('y', d => y(d[1]))
    .attr('height', d => Math.max(0, y(d[0]) - y(d[1])))
    .attr('width', barW)
    .append('title')
    .text(d => {
      const f = d.data.female || 0, m = d.data.male || 0, u = d.data.unknown || 0, t = f + m + u;
      return `${d.data.age}
Female: ${d3.format(',')(f)}
Male: ${d3.format(',')(m)}
Unknown: ${d3.format(',')(u)}
Total: ${d3.format(',')(t)}`;
    });

  g.append('text').attr('x', -innerH / 2).attr('y', -40).attr('transform', 'rotate(-90)').attr('text-anchor', 'middle').attr('fill', '#374151').text('人數');
  g.append('text').attr('x', innerW / 2).attr('y', innerH + 40).attr('text-anchor', 'middle').attr('fill', '#374151').text('年齡分組下之人數計次');

  const legend = svg.append('g').attr('transform', `translate(${margin.left},12)`);
  const items = keys.map((k, i) => ({ k, x: i * 120 }));
  legend.selectAll('g').data(items).enter().append('g').attr('transform', d => `translate(${d.x},0)`)
    .each(function (d) {
      d3.select(this).append('rect').attr('width', 14).attr('height', 14).attr('rx', 3).attr('fill', color(d.k));
      d3.select(this).append('text').attr('x', 20).attr('y', 12).attr('fill', '#374151').text(d.k.charAt(0).toUpperCase() + d.k.slice(1));
    });
}

/* ======================== 小工具 ======================== */
function measureLeftMargin(labels) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.font = '14px system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans TC", Arial';
  const w = Math.max(...labels.map(s => ctx.measureText(String(s)).width));
  return Math.min(260, Math.ceil(w) + 20);
}
function debounce(fn, wait) { let t; return (...args) => { clearTimeout(t); t = setTimeout(() => fn.apply(this, args), wait); }; }
function escapeHtml(s) { return String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;'); }
function codeSlug(code) { return String(code).replace(/[^A-Za-z0-9_-]/g, '_'); }
function normalizeSex(s) { const t = String(s || '').toLowerCase(); if (t.startsWith('f')) return 'female'; if (t.startsWith('m')) return 'male'; if (t.startsWith('u')) return 'unknown'; return null; }
function normalizeAge(a) { return a ? String(a).replace(/\s+/g, '') : null; }
function ageOrderKey(a) { const m = String(a).match(/^(\d+)/); return m ? +m[1] : Number.MAX_SAFE_INTEGER; }







/* ======================== MED：CSV URL 與快取 ======================== */
const MED_CSV_URL = window.MED_CSV_URL || '/static/data/Agg_tables/AgeGender_MedicationRequest_cross_full.csv';
console.log(window.MED_CSV_URL)
let _medCsvCachePromise = null;
function getMedCsv() {
  if (!_medCsvCachePromise) _medCsvCachePromise = d3.csv(MED_CSV_URL, d3.autoType);
  return _medCsvCachePromise;
}

/* 讓 Age+Sex 計算邏輯可重用（Condition / Medication 都能用） */
async function _showAgeSexChartInto(getCsvFn, code, name, host, statusEl) {
  if (!host) return;
  statusEl && (statusEl.textContent = '載入中…');

  let raw;
  try { raw = await getCsvFn(); }
  catch (e) { statusEl && (statusEl.textContent = '載入 CSV 失敗：' + e); return; }

  const col = `${code}_count`;
  if (!raw.columns.includes(col)) { statusEl && (statusEl.textContent = `找不到欄位 ${col}`); return; }

  const rows = raw.filter(r => {
    const ag = String(r.AgeGender || '');
    return ag.includes('_') && ag.toLowerCase() !== 'col_total';
  });

  const buckets = new Map(); // age -> {age, male, female, unknown}
  for (const r of rows) {
    const [sexRaw, ageRaw] = String(r.AgeGender).split('_');
    const sex = normalizeSex(sexRaw);
    const age = normalizeAge(ageRaw);
    if (!sex || !age) continue;
    const v = Number(r[col]) || 0;
    if (!buckets.has(age)) buckets.set(age, { age, male:0, female:0, unknown:0 });
    buckets.get(age)[sex] += v;
  }
  const ages = Array.from(buckets.keys()).sort((a,b)=>ageOrderKey(a)-ageOrderKey(b));
  const data = ages.map(a => buckets.get(a));
  const keys = ['female','male','unknown'].filter(k => d3.sum(data, d => d[k]) > 0);

  renderAgeSexStacked(host, data, keys);
  statusEl && (statusEl.textContent = '');
}

/* 保留原 Condition 用的入口（不動你的現有程式），再新增一個 Med 用入口 */
async function showAgeSexChartIntoMed(code, name, host, statusEl) {
  return _showAgeSexChartInto(getMedCsv, code, name, host, statusEl);
}

/* ======================== MED：Top 10 橫條圖（點 → 展開對應列） ======================== */
async function renderTop10Medications(host) {
  const statusEl = document.getElementById('top10-medications-status');
  statusEl && (statusEl.textContent = '載入中…');

  let raw;
  try { raw = await getMedCsv(); }
  catch (e) { statusEl && (statusEl.textContent = '請先至更新資料更新'); return; }
  if (!raw || !raw.length) { statusEl && (statusEl.textContent = '沒有資料可顯示。'); return; }

  const countCols = raw.columns.filter(c => c.endsWith('_count') && c !== 'row_total_count');
  const totalRow = raw.find(r => String(r.AgeGender).toLowerCase() === 'col_total');
  const totals = countCols.map(col => ({
    code: col.replace(/_count$/, ''),
    value: Number(totalRow?.[col]) || 0,
  }));
  const top10 = totals.sort((a,b)=>d3.descending(a.value,b.value)).slice(0,10);

  host.innerHTML = '';
  const W = Math.min(host.clientWidth || 960, 1200);
  const barH = 34, innerH = barH * top10.length;
  const labels = top10.map(d => d.code); // 如需代碼→名稱，可做 MED_NAME_MAP
  const leftPad = measureLeftMargin(labels);
  const margin = { top:24, right:24, bottom:56, left:leftPad };
  const H = margin.top + innerH + margin.bottom;

  const svg = d3.select(host).append('svg').attr('width', W).attr('height', H);
  const g   = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);
  const innerW = W - margin.left - margin.right;

  const x = d3.scaleLinear().domain([0, d3.max(top10, d => d.value)]).nice().range([0, innerW]);
  const y = d3.scaleBand().domain(labels).range([0, innerH]).padding(0.2);

  g.append('g').attr('transform', `translate(0,${innerH})`)
    .call(d3.axisBottom(x).ticks(5).tickSize(-innerH).tickFormat(d3.format('~s')))
    .call(g => { g.selectAll('.domain').remove(); g.selectAll('.tick line').attr('stroke','#e5e7eb'); });

  g.selectAll('rect.bar')
    .data(top10).enter().append('rect')
    .attr('class','bar')
    .attr('x',0)
    .attr('y', d => y(d.code))
    .attr('height', y.bandwidth())
    .attr('width', d => x(d.value))
    .attr('fill','#2f80ed')
    .style('cursor','pointer')
    .on('click', (evt, d) => {
      const row = document.getElementById('med-row-' + codeSlug(d.code));
      if (row) {
        toggleAgeSexUnderRowMed(d.code, d.code, row);
        row.scrollIntoView({ behavior:'smooth', block:'start' });
        row.classList.add('table-active'); setTimeout(()=>row.classList.remove('table-active'), 900);
      }
    });

  g.selectAll('text.value')
    .data(top10).enter().append('text')
    .attr('class','value')
    .attr('x', d => x(d.value) + 6)
    .attr('y', d => (y(d.code) + y.bandwidth()/2) + 4)
    .text(d => d3.format(',')(d.value))
    .attr('font-size', 12).attr('fill', '#374151');

  g.append('g').call(d3.axisLeft(y)).call(g=>g.selectAll('.domain').attr('opacity',0));
  g.append('text').attr('x', -innerH / 2).attr('y', -80).attr('transform', 'rotate(-90)').attr('text-anchor', 'middle').attr('fill', '#374151').text('用藥代碼');
  g.append('text').attr('x', innerW/2).attr('y', innerH+40).attr('text-anchor','middle').attr('fill','#374151').text('人數');

  statusEl && (statusEl.textContent = '');
}

/* ======================== MED：全量表格（每列可展開/收合） ======================== */
async function renderAllMedicationsTable(host) {
  const statusEl = document.getElementById('medications-table-status');
  const metaEl   = document.getElementById('medications-table-meta');
  statusEl && (statusEl.textContent = '載入中…');

  let raw;
  try { raw = await getMedCsv(); }
  catch (e) { statusEl && (statusEl.textContent = '請先至更新資料更新'); return; }
  if (!raw || !raw.length) { statusEl && (statusEl.textContent = '沒有資料可顯示。'); return; }

  const totalRow = raw.find(r => String(r.AgeGender).toLowerCase() === 'col_total');
  const participantsTotal = Number(totalRow?.row_total_count) ||
    d3.sum(raw.filter(r => String(r.AgeGender).toLowerCase() !== 'col_total'), r => Number(r.row_total_count) || 0);

  const countCols = raw.columns.filter(c => c.endsWith('_count') && c !== 'row_total_count');
  const rows = countCols.map(col => {
    const code  = col.replace(/_count$/,'');
    const value = Number(totalRow?.[col]) || d3.sum(raw, r => Number(r[col]) || 0);
    const pct   = participantsTotal ? (value / participantsTotal) * 100 : 0;
    return { code, name: code, value, pct };
  }).sort((a,b)=>d3.descending(a.value,b.value));

  metaEl && (metaEl.textContent = `${rows.length.toLocaleString()} 種代碼`);

  const fmtInt = d3.format(','), fmtPct = d3.format('.2f');
  host.innerHTML = `
    <div class="table-responsive">
      <table class="table table-sm align-middle" id="medications-table-tbl" style="min-width:780px;">
        <thead>
          <tr>
            <th style="width:56px;">#</th>
            <th>用藥代碼</th>
            <th class="text-end" style="width:200px;">人數計次</th>
            <th class="text-end" style="width:160px; padding-left: 40px;">%</th>
          </tr>
        </thead>
        <tbody></tbody>
      </table>
    </div>`;
  const tbody = host.querySelector('tbody');

  rows.forEach((r, i) => {
    const tr = document.createElement('tr');
    tr.id = 'med-row-' + codeSlug(r.code);
    tr.style.cursor = 'pointer';
    tr.innerHTML = `
      <td>${i + 1}.</td>
      <td>
        <div>${escapeHtml(r.name)}</div>
      </td>
      <td class="text-end">${fmtInt(r.value)} / ${fmtInt(participantsTotal)}</td>
      <td class="text-end">${fmtPct(r.pct)} %</td>`;
    tr.addEventListener('click', () => toggleAgeSexUnderRowMed(r.code, r.name, tr));
    tbody.appendChild(tr);
  });

  statusEl && (statusEl.textContent = '');
}

/* ======================== MED：在該列下方插入 Age+Sex 圖 ======================== */
function toggleAgeSexUnderRowMed(code, name, tr) {
  const slug = codeSlug(code);
  const next = tr.nextElementSibling;
  if (next && next.classList.contains('age-sex-detail') && next.dataset.for === slug) { next.remove(); return; }

  const detailTr = document.createElement('tr');
  detailTr.className = 'age-sex-detail';
  detailTr.dataset.for = slug;
  const td = document.createElement('td');
  td.colSpan = 4;
  td.innerHTML = `
    <div class="p-3 border rounded" style="background:#f8fafc;">
      <div class="d-flex align-items-center justify-content-between mb-2">
        <div style="font-weight:600">Age + Sex — ${escapeHtml(name)} (${escapeHtml(code)})</div>
        <button type="button" class="btn btn-sm btn-outline-secondary" data-action="close">收合</button>
      </div>
      <div id="med-age-sex-chart-${slug}" style="width:100%;max-width:1200px;"></div>
      <div id="med-age-sex-status-${slug}" class="small text-muted mt-2"></div>
    </div>`;
  detailTr.appendChild(td);
  tr.parentNode.insertBefore(detailTr, tr.nextSibling);

  td.querySelector('[data-action="close"]').addEventListener('click', (e)=>{ e.stopPropagation(); detailTr.remove(); });

  const host = document.getElementById(`med-age-sex-chart-${slug}`);
  const st   = document.getElementById(`med-age-sex-status-${slug}`);
  showAgeSexChartIntoMed(code, name, host, st);
}

/* ======================== 啟動：渲染 MED（和 RWD 重畫） ======================== */
document.addEventListener('DOMContentLoaded', () => {
  const medTableHost = document.getElementById('medications-table');
  const medTopHost   = document.getElementById('top10-medications-chart');

  if (medTableHost) {
    renderAllMedicationsTable(medTableHost).then(() => {
      medTopHost && renderTop10Medications(medTopHost);
    });
  }
  window.addEventListener('resize', debounce(() => {
    medTopHost && renderTop10Medications(medTopHost);
  }, 200));
});




/* ======================== OBS：CSV URL 與快取 ======================== */
const OBS_CSV_URL = window.OBS_CSV_URL || '/static/data/Agg_tables/AgeGender_Observation_cross_full.csv';
let _obsCsvCachePromise = null;
function getObsCsv() {
  if (!_obsCsvCachePromise) _obsCsvCachePromise = d3.csv(OBS_CSV_URL, d3.autoType);
  return _obsCsvCachePromise;
}

// （可選）Observation 代碼 → 友善名稱
const OBS_NAME_MAP = {
  // 'OBS001': 'Blood Pressure', ...
};

/* ===== 共用：若尚未有這個通用函式就補上（Condition/Medication 也可重用） ===== */
if (typeof _showAgeSexChartInto !== 'function') {
  async function _showAgeSexChartInto(getCsvFn, code, name, host, statusEl) {
    if (!host) return;
    statusEl && (statusEl.textContent = '載入中…');

    let raw;
    try { raw = await getCsvFn(); }
    catch (e) { statusEl && (statusEl.textContent = '請先至更新資料更新'); return; }

    const col = `${code}_count`;
    if (!raw.columns.includes(col)) { statusEl && (statusEl.textContent = `找不到欄位 ${col}`); return; }

    // 只取 AgeGender 類列（male_40-49 / female_30-39 / unknown_...）
    const rows = raw.filter(r => {
      const ag = String(r.AgeGender || '');
      return ag.includes('_') && ag.toLowerCase() !== 'col_total';
    });

    const buckets = new Map(); // age -> {age, male, female, unknown}
    for (const r of rows) {
      const [sexRaw, ageRaw] = String(r.AgeGender).split('_');
      const sex = normalizeSex(sexRaw);
      const age = normalizeAge(ageRaw);
      if (!sex || !age) continue;
      const v = Number(r[col]) || 0;
      if (!buckets.has(age)) buckets.set(age, { age, male:0, female:0, unknown:0 });
      buckets.get(age)[sex] += v;
    }

    const ages = Array.from(buckets.keys()).sort((a,b)=>ageOrderKey(a)-ageOrderKey(b));
    const data = ages.map(a => buckets.get(a));
    const keys = ['female','male','unknown'].filter(k => d3.sum(data, d => d[k]) > 0);

    renderAgeSexStacked(host, data, keys);
    statusEl && (statusEl.textContent = '');
  }
}

/* ======================== OBS：Top 10 橫條圖（點 → 展開對應列） ======================== */
async function renderTop10Observations(host) {
  const statusEl = document.getElementById('top10-observations-status');
  statusEl && (statusEl.textContent = '載入中…');

  let raw;
  try { raw = await getObsCsv(); }
  catch (e) { statusEl && (statusEl.textContent = '請先至更新資料更新'); return; }
  if (!raw || !raw.length) { statusEl && (statusEl.textContent = '沒有資料可顯示。'); return; }

  const countCols = raw.columns.filter(c => c.endsWith('_count') && c !== 'row_total_count');
  const totalRow = raw.find(r => String(r.AgeGender).toLowerCase() === 'col_total');
  const totals = countCols.map(col => ({
    code: col.replace(/_count$/, ''),
    value: Number(totalRow?.[col]) || 0,
  }));
  const top10 = totals.sort((a,b)=>d3.descending(a.value,b.value)).slice(0,10);

  host.innerHTML = '';
  const W = Math.min(host.clientWidth || 960, 1200);
  const barH = 34, innerH = barH * top10.length;
  const labels = top10.map(d => OBS_NAME_MAP[d.code] || d.code);
  const leftPad = measureLeftMargin(labels);
  const margin = { top:24, right:24, bottom:56, left:leftPad };
  const H = margin.top + innerH + margin.bottom;

  const svg = d3.select(host).append('svg').attr('width', W).attr('height', H);
  const g   = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);
  const innerW = W - margin.left - margin.right;

  const x = d3.scaleLinear().domain([0, d3.max(top10, d => d.value)]).nice().range([0, innerW]);
  const y = d3.scaleBand().domain(labels).range([0, innerH]).padding(0.2);

  g.append('g').attr('transform', `translate(0,${innerH})`)
    .call(d3.axisBottom(x).ticks(5).tickSize(-innerH).tickFormat(d3.format('~s')))
    .call(g => { g.selectAll('.domain').remove(); g.selectAll('.tick line').attr('stroke','#e5e7eb'); });

  g.selectAll('rect.bar')
    .data(top10).enter().append('rect')
    .attr('class','bar')
    .attr('x',0)
    .attr('y', d => y(OBS_NAME_MAP[d.code] || d.code))
    .attr('height', y.bandwidth())
    .attr('width', d => x(d.value))
    .attr('fill', '#2f80ed')
    .style('cursor','pointer')
    .on('click', (evt, d) => {
      const code = d.code, name = OBS_NAME_MAP[code] || code;
      const row  = document.getElementById('obs-row-' + codeSlug(code));
      if (row) {
        toggleAgeSexUnderRowObs(code, name, row);
        row.scrollIntoView({ behavior:'smooth', block:'start' });
        row.classList.add('table-active'); setTimeout(()=>row.classList.remove('table-active'), 900);
      }
    });

  g.selectAll('text.value')
    .data(top10).enter().append('text')
    .attr('class','value')
    .attr('x', d => x(d.value) + 6)
    .attr('y', d => (y(OBS_NAME_MAP[d.code] || d.code) + y.bandwidth()/2) + 4)
    .text(d => d3.format(',')(d.value))
    .attr('font-size', 12).attr('fill', '#374151');

  g.append('g').call(d3.axisLeft(y)).call(g=>g.selectAll('.domain').attr('opacity',0));
  g.append('text').attr('x', -innerH / 2).attr('y', -60).attr('transform', 'rotate(-90)').attr('text-anchor', 'middle').attr('fill', '#374151').text('檢驗/檢查代碼');
  g.append('text').attr('x', innerW/2).attr('y', innerH+40).attr('text-anchor','middle').attr('fill','#374151').text('人數');

  statusEl && (statusEl.textContent = '');
}

/* ======================== OBS：全量表格（每列可展開/收合） ======================== */
async function renderAllObservationsTable(host) {
  const statusEl = document.getElementById('observations-table-status');
  const metaEl   = document.getElementById('observations-table-meta');
  statusEl && (statusEl.textContent = '載入中…');

  let raw;
  try { raw = await getObsCsv(); }
  catch (e) { statusEl && (statusEl.textContent = '請先至更新資料更新'); return; }
  if (!raw || !raw.length) { statusEl && (statusEl.textContent = '沒有資料可顯示。'); return; }

  const totalRow = raw.find(r => String(r.AgeGender).toLowerCase() === 'col_total');
  const participantsTotal = Number(totalRow?.row_total_count) ||
    d3.sum(raw.filter(r => String(r.AgeGender).toLowerCase() !== 'col_total'), r => Number(r.row_total_count) || 0);

  const countCols = raw.columns.filter(c => c.endsWith('_count') && c !== 'row_total_count');
  const rows = countCols.map(col => {
    const code  = col.replace(/_count$/,'');
    const value = Number(totalRow?.[col]) || d3.sum(raw, r => Number(r[col]) || 0);
    const name  = OBS_NAME_MAP[code] || code;
    const pct   = participantsTotal ? (value / participantsTotal) * 100 : 0;
    return { code, name, value, pct };
  }).sort((a,b)=>d3.descending(a.value,b.value));

  metaEl && (metaEl.textContent = `${rows.length.toLocaleString()} 種代碼`);

  const fmtInt = d3.format(','), fmtPct = d3.format('.2f');
  host.innerHTML = `
    <div class="table-responsive">
      <table class="table table-sm align-middle" id="observations-table-tbl" style="min-width:780px;">
        <thead>
          <tr>
            <th style="width:56px;">#</th>
            <th>檢驗/檢查代碼</th>
            <th class="text-end" style="width:200px;">人數計次</th>
            <th class="text-end" style="width:160px; padding-left: 40px;">%</th>
          </tr>
        </thead>
        <tbody></tbody>
      </table>
    </div>`;
  const tbody = host.querySelector('tbody');

  rows.forEach((r, i) => {
    const tr = document.createElement('tr');
    tr.id = 'obs-row-' + codeSlug(r.code);
    tr.style.cursor = 'pointer';
    tr.innerHTML = `
      <td>${i + 1}.</td>
      <td>
        <div">${escapeHtml(r.name)}</div>
      </td>
      <td class="text-end">${fmtInt(r.value)} / ${fmtInt(participantsTotal)}</td>
      <td class="text-end">${fmtPct(r.pct)} %</td>`;
    tr.addEventListener('click', () => toggleAgeSexUnderRowObs(r.code, r.name, tr));
    tbody.appendChild(tr);
  });

  statusEl && (statusEl.textContent = '');
}

/* ======================== OBS：在該列下方插入 Age+Sex 圖 ======================== */
function toggleAgeSexUnderRowObs(code, name, tr) {
  const slug = codeSlug(code);
  const next = tr.nextElementSibling;
  if (next && next.classList.contains('age-sex-detail') && next.dataset.for === slug) { next.remove(); return; }

  const detailTr = document.createElement('tr');
  detailTr.className = 'age-sex-detail';
  detailTr.dataset.for = slug;
  const td = document.createElement('td');
  td.colSpan = 4;
  td.innerHTML = `
    <div class="p-3 border rounded" style="background:#f8fafc;">
      <div class="d-flex align-items-center justify-content-between mb-2">
        <div style="font-weight:600">Age + Sex — ${escapeHtml(name)} (${escapeHtml(code)})</div>
        <button type="button" class="btn btn-sm btn-outline-secondary" data-action="close">收合</button>
      </div>
      <div id="obs-age-sex-chart-${slug}" style="width:100%;max-width:1200px;"></div>
      <div id="obs-age-sex-status-${slug}" class="small text-muted mt-2"></div>
    </div>`;
  detailTr.appendChild(td);
  tr.parentNode.insertBefore(detailTr, tr.nextSibling);

  td.querySelector('[data-action="close"]').addEventListener('click', (e)=>{ e.stopPropagation(); detailTr.remove(); });

  const host = document.getElementById(`obs-age-sex-chart-${slug}`);
  const st   = document.getElementById(`obs-age-sex-status-${slug}`);
  showAgeSexChartIntoObs(code, name, host, st);
}


/* ======================== PROC：Age+Sex 計算入口 ======================== */
async function showAgeSexChartIntoObs(code, name, host, statusEl) {
  return _showAgeSexChartInto(getObsCsv, code, name, host, statusEl);
}



/* ======================== 啟動：渲染 OBS（與 RWD 重畫） ======================== */
document.addEventListener('DOMContentLoaded', () => {
  const obsTableHost = document.getElementById('observations-table');
  const obsTopHost   = document.getElementById('top10-observations-chart');

  if (obsTableHost) {
    renderAllObservationsTable(obsTableHost).then(() => {
      obsTopHost && renderTop10Observations(obsTopHost);
    });
  }
  window.addEventListener('resize', debounce(() => {
    obsTopHost && renderTop10Observations(obsTopHost);
  }, 200));
});






/* ======================== PROC：CSV URL 與快取 ======================== */
const PROC_CSV_URL = window.PROC_CSV_URL || '/static/data/Agg_tables/AgeGender_Procedure_cross_full.csv';
let _procCsvCachePromise = null;
function getProcCsv() {
  if (!_procCsvCachePromise) _procCsvCachePromise = d3.csv(PROC_CSV_URL, d3.autoType);
  return _procCsvCachePromise;
}

// （可選）Procedure 代碼→顯示名稱
const PROC_NAME_MAP = {
  // 'PR001': 'Appendectomy', ...
};

/* ===== 若專案裡還沒有通用 Age+Sex 計算函式，就補上 ===== */
if (typeof _showAgeSexChartInto !== 'function') {
  async function _showAgeSexChartInto(getCsvFn, code, name, host, statusEl) {
    if (!host) return;
    statusEl && (statusEl.textContent = '載入中…');

    let raw;
    try { raw = await getCsvFn(); }
    catch (e) { statusEl && (statusEl.textContent = '請先至更新資料更新'); return; }

    const col = `${code}_count`;
    if (!raw.columns.includes(col)) { statusEl && (statusEl.textContent = `找不到欄位 ${col}`); return; }

    const rows = raw.filter(r => {
      const ag = String(r.AgeGender || '');
      return ag.includes('_') && ag.toLowerCase() !== 'col_total';
    });

    const buckets = new Map(); // age -> { age, male, female, unknown }
    for (const r of rows) {
      const [sexRaw, ageRaw] = String(r.AgeGender).split('_');
      const sex = normalizeSex(sexRaw);
      const age = normalizeAge(ageRaw);
      if (!sex || !age) continue;
      const v = Number(r[col]) || 0;
      if (!buckets.has(age)) buckets.set(age, { age, male:0, female:0, unknown:0 });
      buckets.get(age)[sex] += v;
    }

    const ages = Array.from(buckets.keys()).sort((a,b)=>ageOrderKey(a)-ageOrderKey(b));
    const data = ages.map(a => buckets.get(a));
    const keys = ['female','male','unknown'].filter(k => d3.sum(data, d => d[k]) > 0);

    renderAgeSexStacked(host, data, keys); // 你現有的堆疊畫圖函式
    statusEl && (statusEl.textContent = '');
  }
}

/* ======================== PROC：Top 10 橫條圖（點 → 展開對應列） ======================== */
async function renderTop10Procedures(host) {
  const statusEl = document.getElementById('top10-procedures-status');
  statusEl && (statusEl.textContent = '載入中…');

  let raw;
  try { raw = await getProcCsv(); }
  catch (e) { statusEl && (statusEl.textContent = '請先至更新資料更新'); return; }
  if (!raw || !raw.length) { statusEl && (statusEl.textContent = '沒有資料可顯示。'); return; }

  const countCols = raw.columns.filter(c => c.endsWith('_count') && c !== 'row_total_count');
  const totalRow = raw.find(r => String(r.AgeGender).toLowerCase() === 'col_total');
  const totals = countCols.map(col => ({
    code: col.replace(/_count$/, ''),
    value: Number(totalRow?.[col]) || 0,
  }));
  const top10 = totals.sort((a,b)=>d3.descending(a.value,b.value)).slice(0,10);

  host.innerHTML = '';
  const W = Math.min(host.clientWidth || 960, 1200);
  const barH = 34, innerH = barH * top10.length;
  const labels = top10.map(d => PROC_NAME_MAP[d.code] || d.code);
  const leftPad = measureLeftMargin(labels);
  const margin = { top:24, right:24, bottom:56, left:leftPad };
  const H = margin.top + innerH + margin.bottom;

  const svg = d3.select(host).append('svg').attr('width', W).attr('height', H);
  const g   = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);
  const innerW = W - margin.left - margin.right;

  const x = d3.scaleLinear().domain([0, d3.max(top10, d => d.value)]).nice().range([0, innerW]);
  const y = d3.scaleBand().domain(labels).range([0, innerH]).padding(0.2);

  g.append('g').attr('transform', `translate(0,${innerH})`)
    .call(d3.axisBottom(x).ticks(5).tickSize(-innerH).tickFormat(d3.format('~s')))
    .call(g => { g.selectAll('.domain').remove(); g.selectAll('.tick line').attr('stroke','#e5e7eb'); });

  g.selectAll('rect.bar')
    .data(top10).enter().append('rect')
    .attr('class','bar')
    .attr('x',0)
    .attr('y', d => y(PROC_NAME_MAP[d.code] || d.code))
    .attr('height', y.bandwidth())
    .attr('width', d => x(d.value))
    .attr('fill', '#2f80ed')
    .style('cursor','pointer')
    .on('click', (evt, d) => {
      const code = d.code, name = PROC_NAME_MAP[code] || code;
      const row  = document.getElementById('proc-row-' + codeSlug(code));
      if (row) {
        toggleAgeSexUnderRowProc(code, name, row);
        row.scrollIntoView({ behavior:'smooth', block:'start' });
        row.classList.add('table-active'); setTimeout(()=>row.classList.remove('table-active'), 900);
      }
    });

  g.selectAll('text.value')
    .data(top10).enter().append('text')
    .attr('class','value')
    .attr('x', d => x(d.value) + 6)
    .attr('y', d => (y(PROC_NAME_MAP[d.code] || d.code) + y.bandwidth()/2) + 4)
    .text(d => d3.format(',')(d.value))
    .attr('font-size', 12).attr('fill', '#374151');

  g.append('g').call(d3.axisLeft(y)).call(g=>g.selectAll('.domain').attr('opacity',0));
  g.append('text').attr('x', -innerH / 2).attr('y', -50).attr('transform', 'rotate(-90)').attr('text-anchor', 'middle').attr('fill', '#374151').text('醫療處置代碼');
  g.append('text').attr('x', innerW/2).attr('y', innerH+40).attr('text-anchor','middle').attr('fill','#374151').text('人數');

  statusEl && (statusEl.textContent = '');
}

/* ======================== PROC：全量表格（每列可展開/收合） ======================== */
async function renderAllProceduresTable(host) {
  const statusEl = document.getElementById('procedures-table-status');
  const metaEl   = document.getElementById('procedures-table-meta');
  statusEl && (statusEl.textContent = '載入中…');

  let raw;
  try { raw = await getProcCsv(); }
  catch (e) { statusEl && (statusEl.textContent = '請先至更新資料更新'); return; }
  if (!raw || !raw.length) { statusEl && (statusEl.textContent = '沒有資料可顯示。'); return; }

  const totalRow = raw.find(r => String(r.AgeGender).toLowerCase() === 'col_total');
  const participantsTotal = Number(totalRow?.row_total_count) ||
    d3.sum(raw.filter(r => String(r.AgeGender).toLowerCase() !== 'col_total'), r => Number(r.row_total_count) || 0);

  const countCols = raw.columns.filter(c => c.endsWith('_count') && c !== 'row_total_count');
  const rows = countCols.map(col => {
    const code  = col.replace(/_count$/,'');
    const value = Number(totalRow?.[col]) || d3.sum(raw, r => Number(r[col]) || 0);
    const name  = PROC_NAME_MAP[code] || code;
    const pct   = participantsTotal ? (value/participantsTotal)*100 : 0;
    return { code, name, value, pct };
  }).sort((a,b)=>d3.descending(a.value,b.value));

  metaEl && (metaEl.textContent = `${rows.length.toLocaleString()} 種代碼`);

  const fmtInt = d3.format(','), fmtPct = d3.format('.2f');
  host.innerHTML = `
    <div class="table-responsive">
      <table class="table table-sm align-middle" id="procedures-table-tbl" style="min-width:780px;">
        <thead>
          <tr>
            <th style="width:56px;">#</th>
            <th>醫療處置代碼</th>
            <th class="text-end" style="width:200px;">人數計次</th>
            <th class="text-end" style="width:160px; padding-left: 40px;">%</th>
          </tr>
        </thead>
        <tbody></tbody>
      </table>
    </div>`;
  const tbody = host.querySelector('tbody');

  rows.forEach((r, i) => {
    const tr = document.createElement('tr');
    tr.id = 'proc-row-' + codeSlug(r.code);
    tr.style.cursor = 'pointer';
    tr.innerHTML = `
      <td>${i + 1}.</td>
      <td>
        <div>${escapeHtml(r.name)}</div>
      </td>
      <td class="text-end">${fmtInt(r.value)} / ${fmtInt(participantsTotal)}</td>
      <td class="text-end">${fmtPct(r.pct)} %</td>`;
    tr.addEventListener('click', () => toggleAgeSexUnderRowProc(r.code, r.name, tr));
    tbody.appendChild(tr);
  });

  statusEl && (statusEl.textContent = '');
}

/* ======================== PROC：在該列下方插入 Age+Sex 圖 ======================== */
function toggleAgeSexUnderRowProc(code, name, tr) {
  const slug = codeSlug(code);
  const next = tr.nextElementSibling;
  if (next && next.classList.contains('age-sex-detail') && next.dataset.for === slug) { next.remove(); return; }

  const detailTr = document.createElement('tr');
  detailTr.className = 'age-sex-detail';
  detailTr.dataset.for = slug;
  const td = document.createElement('td');
  td.colSpan = 4;
  td.innerHTML = `
    <div class="p-3 border rounded" style="background:#f8fafc;">
      <div class="d-flex align-items-center justify-content-between mb-2">
        <div style="font-weight:600">Age + Sex — ${escapeHtml(name)} (${escapeHtml(code)})</div>
        <button type="button" class="btn btn-sm btn-outline-secondary" data-action="close">收合</button>
      </div>
      <div id="proc-age-sex-chart-${slug}" style="width:100%;max-width:1200px;"></div>
      <div id="proc-age-sex-status-${slug}" class="small text-muted mt-2"></div>
    </div>`;
  detailTr.appendChild(td);
  tr.parentNode.insertBefore(detailTr, tr.nextSibling);

  td.querySelector('[data-action="close"]').addEventListener('click', (e)=>{ e.stopPropagation(); detailTr.remove(); });

  const host = document.getElementById(`proc-age-sex-chart-${slug}`);
  const st   = document.getElementById(`proc-age-sex-status-${slug}`);
  showAgeSexChartIntoProc(code, name, host, st);
}

/* ======================== PROC：Age+Sex 計算入口 ======================== */
async function showAgeSexChartIntoProc(code, name, host, statusEl) {
  return _showAgeSexChartInto(getProcCsv, code, name, host, statusEl);
}

/* ======================== 啟動：渲染 PROC（並在 resize 時重畫 Top10） ======================== */
document.addEventListener('DOMContentLoaded', () => {
  const procTableHost = document.getElementById('procedures-table');
  const procTopHost   = document.getElementById('top10-procedures-chart');

  if (procTableHost) {
    renderAllProceduresTable(procTableHost).then(() => {
      procTopHost && renderTop10Procedures(procTopHost);
    });
  }
  window.addEventListener('resize', debounce(() => {
    procTopHost && renderTop10Procedures(procTopHost);
  }, 200));
});
