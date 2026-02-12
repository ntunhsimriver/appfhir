// relativetime.js（相對日時間軸：使用 diff_days）

// 全域資料與 D3 目標
let allData = [];
let svg = d3.select("svg");

// 讀取資料（請讓後端提供 /relativeOutput，回傳 load_relative_from_csv() 的結果）
fetch('/relativeOutput')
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
    const sys = it.system ? `${it.system} · ` : '';
    const val = it.value || '—';
    return `<span style="display:inline-block;padding:2px 8px;margin:2px;">${sys}${val}</span>`;
  }).join(' ');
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

// 時間格式
const _fmt = {
  gender(g) {
    const s = String(g || '').toLowerCase();
    return s === 'male' ? '男' :
           s === 'female' ? '女' :
           s === 'other' ? '其他' :
           s === 'unknown' ? '未知' : (g || '—');
  },
  dLabel(day) { // D-10 / D0 / D+14
    const n = Number(day);
    if (!isFinite(n)) return String(day ?? '—');
    return n === 0 ? 'D0' : (n > 0 ? `D+${n}` : `D${n}`); // n<0 會自帶負號
  }
};

// period 顯示
function periodDisplay(p) {
  if (!p) return '—';
  const s = p.start ? p.start : '—';
  const e = p.end ? p.end : '—';
  return `${s} ~ ${e}`;
}

/* ========= 各資源渲染 ========= */

// Patient
function renderPatientHTML(p) {
  return [
    kv('ID', p.id || '—'),
    kv('姓名', nameDisplay(p.name)),
    kv('性別', _fmt.gender(p.gender)),
    kv('生日', p.birthDate || '—'),
    kv('死亡', p.deceasedBoolean === true ? '是' : (p.deceasedDateTime ? p.deceasedDateTime : '否')),
    kv('識別碼', identifiersDisplay(p.identifier)),
    kv('地址', addressDisplay(p.address)),
    kv('聯絡', Array.isArray(p.telecom) ? p.telecom.map(t => `${t.system || ''}:${t.value || ''}`).join('，') || '—' : '—'),
    kv('版本/更新', `v${p?.meta?.versionId ?? '—'} / ${p?.meta?.lastUpdated ?? '—'}`)
  ].join('');
}

// Condition
function renderConditionHTML(c) {
  return [
    kv('ID', c.id || '—'),
    kv('診斷', codingDisplay(c.code)),
    kv('臨床狀態', codingDisplay(c.clinicalStatus)),
    kv('驗證狀態', codingDisplay(c.verificationStatus)),
    kv('起始時間', c.onsetDateTime || c.onsetDate || c.onsetPeriod?.start || '—'),
    kv('結束時間', c.abatementDateTime || c.abatementDate || c.abatementPeriod?.end || '—'),
    kv('主體', c?.subject?.reference || '—')
  ].join('');
}

// Medication / MedicationRequest / MedicationStatement 皆可能
function renderMedicationHTML(m) {
  const rt = m.resourceType || '';
  const medDisplay =
    m.medicationCodeableConcept ? codingDisplay(m.medicationCodeableConcept) :
    m.code ? codingDisplay(m.code) :
    (m.medication && typeof m.medication === 'object'
      ? (m.medication.display || (m.medication.reference ? `ref:${m.medication.reference}` : '—'))
      : '—');

  const dosage = Array.isArray(m.dosageInstruction)
    ? m.dosageInstruction.map(d => d.text || [
        d?.timing?.code ? codingDisplay(d.timing.code) : '',
        d?.doseAndRate?.[0]?.dose?.value ? `${d.doseAndRate[0].dose.value}${d.doseAndRate[0].dose.unit || ''}` : ''
      ].filter(Boolean).join(' · ')).filter(Boolean).join('<br>') : '—';

  const when = rt === 'MedicationRequest'
    ? (m?.dispenseRequest?.validityPeriod ? periodDisplay(m.dispenseRequest.validityPeriod) : (m?.authoredOn || '—'))
    : (m?.effectivePeriod ? periodDisplay(m.effectivePeriod) : (m?.effectiveDateTime || '—'));

  return [
    kv('ID', m.id || '—'),
    kv('藥品/處方', medDisplay),
    kv('劑量說明', dosage),
    kv('期間/日期', when),
    kv('狀態', m.status || '—'),
    kv('對象', m?.subject?.reference || '—')
  ].join('');
}

// Procedure
function renderProcedureHTML(p) {
  return [
    kv('ID', p.id || '—'),
    kv('處置', codingDisplay(p.code)),
    kv('狀態', p.status || '—'),
    kv('執行日期', p.performedDateTime || p.performedDate || p.performedPeriod?.start || '—'),
    kv('期間', periodDisplay(p.performedPeriod)),
    kv('對象', p?.subject?.reference || '—')
  ].join('');
}

// Observation（死因）
function renderObservationHTML(o) {
  const value =
    (o.valueCodeableConcept ? codingDisplay(o.valueCodeableConcept) :
     (o.valueString ?? o.valueInteger ?? o.valueQuantity?.value ?? o.valueBoolean ?? '—'));
  return [
    kv('ID', o.id || '—'),
    kv('檢驗項目', codingDisplay(o.code)),
    kv('結果值', String(value)),
    kv('時間', o.effectiveDateTime || o.issued || '—'),
    kv('解讀', codingDisplay(o.interpretation)),
    kv('備註', Array.isArray(o.note) ? o.note.map(n => n.text).filter(Boolean).join(' / ') || '—' : '—'),
    kv('對象', o?.subject?.reference || '—')
  ].join('');
}

/* ========= 依 resourceType/呼叫類別分派 ========= */
function renderFHIRResource(res, fallbackType = '') {
  const rt = (res && res.resourceType) ? String(res.resourceType) : '';
  let html = '';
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
      html = [
        kv('resourceType', res?.resourceType || '—'),
        kv('id', res?.id || '—'),
        kv('status', res?.status || '—'),
        kv('subject', res?.subject?.reference || '—'),
      ].join('');
  }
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

// 後端 FHIR 代理：同 timeline.js
async function fetchAndShow(type, id, codeLabel) {
  if (!id) return;
  try {
    const r = await fetch(`/api/fhir/${type}/${encodeURIComponent(id)}`);
    const j = await r.json().catch(() => ({}));
    const res = (j && typeof j === 'object' && 'data' in j) ? j.data : j;

    if (!r.ok || j?.ok === false || !res) {
      showDetail(`${type} ${codeLabel || id}`, { error: j?.message || r.statusText || '取得失敗' });
      return;
    }

    const html = renderFHIRResource(res, type);
    showDetail(`${res?.resourceType || type} ${codeLabel || id}`, html || res);
  } catch (e) {
    showDetail(`${type} ${codeLabel || id}`, { error: String(e) });
  }
}

// ====== 主渲染（相對日） ======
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
    left: Math.min(20 + maxLabelLength * 6, 200)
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

  // 將 events 攤平成「事件點」清單，x 用 day（數值）
  const allEvents = data.flatMap(p =>
    (p.events || []).map((e, i) => ({
      id: p.id,
      gender: p.gender,
      birth: p.birth,
      day: Number(e.day ?? e.date), // 兼容你輸出的 {day, date}
      items: e.items || [],
      index: i + 1
    }))
  ).filter(d => Number.isFinite(d.day));

  if (allEvents.length === 0) {
    document.getElementById('eventList').textContent = '此篩選無事件可顯示。';
    return;
  }

  const minDay = d3.min(allEvents, d => d.day);
  const maxDay = d3.max(allEvents, d => d.day);

  // 讓左右各多一點空白
  const pad = Math.max(5, Math.ceil((maxDay - minDay) * 0.05));
  const xScale = d3.scaleLinear()
    .domain([minDay - pad, maxDay + pad])
    .range([0, chartWidth * 1.5]);

  const yScale = d3.scaleBand()
    .domain([...new Set(data.map(d => d.id))])
    .range([0, chartHeight])
    .padding(0.6);

  // x 軸：以 D-10/D0/D+10 呈現
  const xAxisGroup = svg.append("g")
    .attr("transform", `translate(${margin.left}, ${svgHeight - margin.bottom})`);
  xAxisGroup.call(
    d3.axisBottom(xScale)
      .ticks(20)
      .tickFormat(d => _fmt.dLabel(d))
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

  // 病人的事件期間線（以最小/最大 day 作為起訖）
  const patientLines = data.map(p => {
    const days = (p.events || [])
      .map(e => Number(e.day ?? e.date))
      .filter(v => Number.isFinite(v));
    return {
      id: p.id,
      start: d3.min(days),
      end: d3.max(days)
    };
  });

  chartGroup.selectAll(".line")
    .data(patientLines)
    .enter()
    .append("line")
    .attr("x1", d => (Number.isFinite(d.start) ? xScale(d.start) : 0))
    .attr("x2", d => (Number.isFinite(d.end) ? xScale(d.end) : 0))
    .attr("y1", d => yScale(d.id) + yScale.bandwidth() / 2)
    .attr("y2", d => yScale(d.id) + yScale.bandwidth() / 2)
    .attr("stroke", "#bbb");

  // 各事件點
  const eventGroup = chartGroup.selectAll(".event-group")
    .data(allEvents)
    .enter()
    .append("g")
    .attr("class", "event-group")
    .attr("transform", d => `translate(${xScale(d.day)}, ${yScale(d.id) + yScale.bandwidth() / 2})`);

  // 點擊行為（同 timeline.js，只是顯示時間改為相對日）
  const handleClick = (event, d) => {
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
    pidLine.append('Patient：', makeInlineLink(pid, () => fetchAndShow('patient', pid, pid)));
    header.appendChild(pidLine);
    header.insertAdjacentHTML('beforeend', `
      <div>性別：${d.gender ?? '-'}</div>
      <div>出生日期：${d.birth ?? '-'}</div>
      <div>相對日：${_fmt.dLabel(d.day)}</div>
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
    if (document.getElementById('details').style.display === 'none') {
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

  // 縮放（相對日：線性刻度）
  const zoom = d3.zoom()
    .scaleExtent([0.05, 5])
    .on("zoom", event => {
      const newX = event.transform.rescaleX(xScale);
      xAxisGroup.call(
        d3.axisBottom(newX)
          .ticks(20)
          .tickFormat(d => _fmt.dLabel(d))
      );
      xAxisGroup.selectAll("text")
        .attr("text-anchor", "end")
        .attr("dx", "-0.8em")
        .attr("dy", "0.15em")
        .attr("transform", "rotate(-40)");

      chartGroup.selectAll("line")
        .attr("x1", d => (Number.isFinite(d.start) ? newX(d.start) : 0))
        .attr("x2", d => (Number.isFinite(d.end) ? newX(d.end) : 0));

      chartGroup.selectAll(".event-group")
        .attr("transform", d => `translate(${newX(d.day)}, ${yScale(d.id) + yScale.bandwidth() / 2})`);
    });

  svg.call(zoom).call(zoom.transform, d3.zoomIdentity.scale(0.2));
}
