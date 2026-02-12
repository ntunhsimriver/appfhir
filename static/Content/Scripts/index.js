document.addEventListener("DOMContentLoaded", function () {
  const tablesRoot = document.getElementById("tablesRoot");
  const files = Array.isArray(window.CSV_FILES) ? window.CSV_FILES : [];
  if (!files.length) {
    tablesRoot.innerHTML = "<p>未設定 CSV 檔案清單。</p>";
    return;
  } else {
    tablesRoot.innerHTML = ""; // 清空「資料載入中...」
  }

  // ========= 工具：建立卡片外觀 =========
  function createCard(titleText) {
    const card = document.createElement("div");
    card.className = "csv-card";

    const header = document.createElement("div");
    header.className = "csv-card__header";

    const title = document.createElement("h4");
    title.className = "csv-card__title";
    title.textContent = titleText;

    const status = document.createElement("span");
    status.className = "csv-card__status";
    status.textContent = "載入中…";

    header.appendChild(title);
    header.appendChild(status);

    const body = document.createElement("div");
    body.className = "csv-card__body";
    body.innerHTML = "<p>準備載入資料…</p>";

    // 圖表容器（表格會顯示在圖表容器下方）
    const chartWrap = document.createElement("div");
    chartWrap.className = "chart-wrap";

    const tableWrap = document.createElement("div");
    tableWrap.className = "table-wrap";

    body.innerHTML = "";
    body.appendChild(chartWrap);
    body.appendChild(tableWrap);

    card.appendChild(header);
    card.appendChild(body);
    return { card, header, title, status, body, chartWrap, tableWrap };
  }

  // ========= 工具：將 d3.csv 資料渲染成表格 =========
  function renderTable(container, data) {
    if (!data || !data.length) {
      container.innerHTML = "<p>沒有資料可顯示。</p>";
      return;
    }

    const table = document.createElement("table");
    table.className = "csv-table";

    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");
    Object.keys(data[0]).forEach(key => {
      const th = document.createElement("th");
      th.textContent = key;
      headerRow.appendChild(th);
    });
    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    data.forEach(row => {
      const tr = document.createElement("tr");
      Object.values(row).forEach(val => {
        const td = document.createElement("td");
        td.textContent = val;
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);

    container.innerHTML = "";
    container.appendChild(table);
  }

  // ========= 小工具：嘗試辨識欄位名稱 =========
  const nameGuesser = {
    age: ["age", "age_group", "agegroup", "年齡", "年齡層", "年齡區間", "Age", "AgeGroup"],
    gender: ["gender", "sex", "性別", "Gender", "Sex"],
    male: ["male", "m", "男", "Male", "M"],
    female: ["female", "f", "女", "Female", "F"],
    year: ["year", "yr", "年份", "Year"],
    count: ["count", "value", "n", "number", "總數", "人數", "次數", "數量", "Count", "Value"]
  };

  function findKey(cands, keys) {
    const lowerKeys = keys.map(k => k.toLowerCase());
    for (const c of cands) {
      const idx = lowerKeys.indexOf(c.toLowerCase());
      if (idx !== -1) return keys[idx];
    }
    return null;
  }

  function firstNumericField(row) {
    for (const [k, v] of Object.entries(row)) {
      const num = +v;
      if (!isNaN(num) && v !== "" && k) return k;
    }
    return null;
  }

  // ========= 圖表 1：年齡 × 性別（群組長條圖） =========
  function renderAgeGenderChart(container, raw) {
    if (!raw || !raw.length) return;

    const keys = Object.keys(raw[0]);
    const ageKey = findKey(nameGuesser.age, keys);
    const genderKey = findKey(nameGuesser.gender, keys);

    let dataLong = [];

    if (ageKey && genderKey) {
      // 形態 A：有 Age 欄、有 Gender 欄 + 一個數值欄
      const valKey = findKey(nameGuesser.count, keys) || firstNumericField(raw[0]);
      if (!valKey) return;
      raw.forEach(d => {
        dataLong.push({
          age: String(d[ageKey]),
          gender: String(d[genderKey]),
          value: +d[valKey] || 0
        });
      });
    } else if (ageKey) {
      // 形態 B：有 Age 欄，但男女是分欄（Male / Female）
      const maleKey = findKey(nameGuesser.male, keys);
      const femaleKey = findKey(nameGuesser.female, keys);
      if (!maleKey && !femaleKey) return;

      raw.forEach(d => {
        if (maleKey) dataLong.push({ age: String(d[ageKey]), gender: "Male", value: +d[maleKey] || 0 });
        if (femaleKey) dataLong.push({ age: String(d[ageKey]), gender: "Female", value: +d[femaleKey] || 0 });
      });
    } else {
      // 無法辨識必要欄位就不畫
      return;
    }

    // 年齡層順序：依資料出現順序
    const ages = Array.from(new Set(dataLong.map(d => d.age)));
    const genders = Array.from(new Set(dataLong.map(d => d.gender)));

    // ---- D3 畫布設定 ----
    container.innerHTML = ""; // 清空
    const wrap = document.createElement("div");
    wrap.className = "chart";
    container.appendChild(wrap);

    const margin = { top: 16, right: 16, bottom: 40, left: 48 };
    const width = container.clientWidth || 600;
    const height = 280;

    const svg = d3.select(wrap)
      .append("svg")
      .attr("viewBox", `0 0 ${width} ${height}`)
      .attr("preserveAspectRatio", "xMidYMid meet");

    const x0 = d3.scaleBand()
      .domain(ages)
      .range([margin.left, width - margin.right])
      .paddingInner(0.2);

    const x1 = d3.scaleBand()
      .domain(genders)
      .range([0, x0.bandwidth()])
      .padding(0.1);

    const y = d3.scaleLinear()
      .domain([0, d3.max(dataLong, d => d.value) || 0]).nice()
      .range([height - margin.bottom, margin.top]);

    const color = d3.scaleOrdinal()
      .domain(genders)
      .range(["#60a5fa", "#f472b6", "#34d399", "#facc15"]); // 藍 / 粉 / 綠 / 黃（如有更多性別）

    // 軸
    svg.append("g")
      .attr("transform", `translate(0,${height - margin.bottom})`)
      .call(d3.axisBottom(x0))
      .selectAll("text")
      .style("font-size", "11px")
      .attr("dy", "0.75em");

    svg.append("g")
      .attr("transform", `translate(${margin.left},0)`)
      .call(d3.axisLeft(y).ticks(6))
      .selectAll("text")
      .style("font-size", "11px");

    // 柱
    const group = d3.group(dataLong, d => d.age);
    for (const [age, rows] of group.entries()) {
      const g = svg.append("g").attr("transform", `translate(${x0(age)},0)`);
      rows.forEach(r => {
        g.append("rect")
          .attr("x", x1(r.gender))
          .attr("y", y(r.value))
          .attr("width", x1.bandwidth())
          .attr("height", Math.max(0, y(0) - y(r.value)))
          .attr("fill", color(r.gender));
      });
    }

    // 圖例
    const legend = svg.append("g")
      .attr("transform", `translate(${width - margin.right - 50},${margin.top - 10})`);
    genders.forEach((g, i) => {
      const y0 = i * 16;
      legend.append("rect").attr("x", 0).attr("y", y0).attr("width", 10).attr("height", 10).attr("fill", color(g));
      legend.append("text").attr("x", 14).attr("y", y0 + 9).text(g).style("font-size", "12px");
    });
  }

  // ========= 圖表 2：死亡年份分佈（折線圖） =========
function renderDeathYearChart(container, raw) {
  if (!raw || !raw.length) {
    container.innerHTML = "<div class='chart-placeholder'>沒有資料</div>";
    return;
  }

  // ---- 小工具 ----
  const norm = s => String(s ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/[_-]+/g, "");
  const parseNum = v => {
    const n = +String(v).replace(/[^\d.-]/g, "");
    return isNaN(n) ? null : n;
  };

  const rows = raw.map(r => {
    const o = {};
    for (const k in r) o[k] = r[k];
    return o;
  });

  const headers = Object.keys(rows[0] || {});
  const normMap = new Map(headers.map(h => [norm(h), h]));
  const has = names => {
    for (const nm of names) {
      const h = normMap.get(norm(nm));
      if (h) return h;
    }
    return null;
  };

  // 1) 優先用名稱猜測
  let yearKey  = has(["year","yr","年份","年度"]);
  let deathKey = has(["death","deaths","dead","死亡","死亡數","死亡人數"]);
  let survKey  = has(["survive","survival","alive","存活","生存","存活人數","生存人數"]);

  // 2) 年份欄容錯：若還沒找到，找「多數值像 4 位數」的欄
  if (!yearKey) {
    let best = null, bestScore = -1;
    for (const h of headers) {
      const score = rows.reduce((acc, r) => {
        const y = String(r[h]).trim();
        const y2 = y.replace(/[^\d]/g, "");
        const ok = /^\d{4}$/.test(y2) && +y2 >= 1900 && +y2 <= 2100;
        return acc + (ok ? 1 : 0);
      }, 0);
      if (score > bestScore) { best = h; bestScore = score; }
    }
    if (bestScore > 0) yearKey = best;
  }

  // 3) 若找不到死亡/存活，從數值型欄位自動猜
  const numericCols = headers.filter(h => {
    // 多數值是數字就當作數值欄
    const score = rows.reduce((acc, r) => acc + (parseNum(r[h]) != null ? 1 : 0), 0);
    return score >= Math.ceil(rows.length * 0.6);
  });

  // 從 numericCols 移除年份欄
  const numNoYear = numericCols.filter(h => h !== yearKey);

  // 若死亡沒找到，試著從欄名包含「死」或 "death" 的挑一個
  if (!deathKey) {
    deathKey = numNoYear.find(h => /死|death|deced/i.test(h)) || null;
  }
  // 若存活沒找到，試著從欄名包含「存活/生存/alive」挑一個
  if (!survKey) {
    survKey = numNoYear.find(h => /存活|生存|alive|surviv/i.test(h) && h !== deathKey) || null;
  }
  // 若仍缺，且剩兩個數值欄，就當作 死亡/存活（優先把含 death 的當死亡）
  if (!deathKey || !survKey) {
    if (numNoYear.length >= 2) {
      const cands = [...numNoYear];
      // 把包含 death 的排前
      cands.sort((a,b) => (/死|death/i.test(b)?1:0) - (/死|death/i.test(a)?1:0));
      deathKey = deathKey || cands[0];
      survKey  = survKey  || cands.find(h => h !== deathKey);
    }
  }

  // 4) 若仍缺死亡或年份，直接提示
  if (!yearKey || !deathKey) {
    console.warn("[death_year_table] 欄位無法辨識", { headers, yearKey, deathKey, survKey, numericCols });
    container.innerHTML = `
      <div class='chart-placeholder'>
        無法辨識必要欄位。請確認檔頭是否包含「年份/年度」與「死亡/死亡人數」。
        <br>目前欄位：${headers.join("、")}
      </div>`;
    return;
  }

  // 5) 組資料
  const data = rows.map(r => {
    const yRaw = String(r[yearKey] ?? "").replace(/[^\d]/g, "");
    const year = +yRaw;
    const deaths = parseNum(r[deathKey]) ?? 0;
    let survives = null;
    if (survKey) {
      survives = parseNum(r[survKey]);
    }
    return { year, deaths, survives };
  }).filter(d => !isNaN(d.year))
    .sort((a,b) => a.year - b.year);

  if (!data.length) {
    container.innerHTML = "<div class='chart-placeholder'>沒有有效年份資料</div>";
    return;
  }

  // ---- 畫圖 ----
  container.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.className = "chart";
  container.appendChild(wrap);

  const margin = { top: 20, right: 30, bottom: 40, left: 56 };
  const width  = container.getBoundingClientRect().width || container.clientWidth || 640;
  const height = 300;

  const svg = d3.select(wrap)
    .append("svg")
    .attr("viewBox", `0 0 ${width} ${height}`)
    .attr("preserveAspectRatio", "xMidYMid meet");

  const x = d3.scaleLinear()
    .domain(d3.extent(data, d => d.year))
    .range([margin.left, width - margin.right]);

  const maxY = d3.max([
    d3.max(data, d => d.deaths || 0),
    d3.max(data, d => (d.survives ?? 0))
  ]) || 0;

  const y = d3.scaleLinear()
    .domain([0, maxY]).nice()
    .range([height - margin.bottom, margin.top]);

  svg.append("g")
    .attr("transform", `translate(0,${height - margin.bottom})`)
    .call(d3.axisBottom(x).ticks(Math.min(10, data.length)).tickFormat(d3.format("d")))
    .selectAll("text").style("font-size","11px");

  svg.append("g")
    .attr("transform", `translate(${margin.left},0)`)
    .call(d3.axisLeft(y).ticks(6))
    .selectAll("text").style("font-size","11px");

  const lineDeaths = d3.line()
    .x(d => x(d.year))
    .y(d => y(d.deaths))
    .curve(d3.curveMonotoneX);

  const lineSurvive = d3.line()
    .defined(d => d.survives != null)
    .x(d => x(d.year))
    .y(d => y(d.survives))
    .curve(d3.curveMonotoneX);

  const color = { deaths: "#ef4444", survives: "#10b981" };

  svg.append("path")
    .datum(data)
    .attr("fill","none")
    .attr("stroke", color.deaths)
    .attr("stroke-width", 2)
    .attr("d", lineDeaths);

  if (data.some(d => d.survives != null)) {
    svg.append("path")
      .datum(data.filter(lineSurvive.defined()))
      .attr("fill","none")
      .attr("stroke", color.survives)
      .attr("stroke-width", 2)
      .attr("d", lineSurvive);
  }

  svg.selectAll(".dot-death")
    .data(data)
    .enter().append("circle")
    .attr("class","dot-death")
    .attr("cx", d => x(d.year))
    .attr("cy", d => y(d.deaths))
    .attr("r", 3)
    .attr("fill", color.deaths);

  if (data.some(d => d.survives != null)) {
    svg.selectAll(".dot-survive")
      .data(data.filter(d => d.survives != null))
      .enter().append("circle")
      .attr("class","dot-survive")
      .attr("cx", d => x(d.year))
      .attr("cy", d => y(d.survives))
      .attr("r", 3)
      .attr("fill", color.survives);
  }

  // 圖例
  const legend = svg.append("g")
    .attr("transform", `translate(${width - margin.right - 50},${margin.top - 20})`);
  const items = [
    { label:"死亡人數", color: color.deaths },
    ...(data.some(d => d.survives != null) ? [{ label:"存活人數", color: color.survives }] : [])
  ];
  items.forEach((it,i) => {
    const y0 = i * 18;
    legend.append("rect").attr("x",0).attr("y",y0).attr("width",12).attr("height",12).attr("fill",it.color);
    legend.append("text").attr("x",16).attr("y",y0+10).text(it.label).style("font-size","12px").style("fill","#334155");
  });

  // Tooltip
  const tip = d3.select(container).append("div")
    .attr("class","chart-tooltip")
    .style("opacity",0);

  const onMove = (event) => {
    const [mx] = d3.pointer(event, svg.node());
    const year = Math.round(x.invert(mx));
    // 找到距離最近的點
    const idx = d3.leastIndex(data, (a,b) => Math.abs(a.year - year) - Math.abs(b.year - year));
    const d = data[Math.max(0, idx ?? 0)];
    if (!d) return;
    tip.style("opacity",1).html(
      `<div><strong>${d.year}</strong></div>` +
      `<div>死亡：${(d.deaths||0).toLocaleString()}</div>` +
      (d.survives!=null ? `<div>存活：${d.survives.toLocaleString()}</div>` : ``)
    );
    const { pageX, pageY } = event;
    tip.style("left", `${pageX + 12}px`).style("top", `${pageY - 20}px`);
  };

  svg.append("rect")
    .attr("fill","transparent")
    .attr("pointer-events","all")
    .attr("x", margin.left)
    .attr("y", margin.top)
    .attr("width", width - margin.left - margin.right)
    .attr("height", height - margin.top - margin.bottom)
    .on("mousemove", onMove)
    .on("mouseleave", () => tip.style("opacity",0));
}


  // ========= 逐一載入每個 CSV，建立卡片、渲染圖表與表格 =========
  files.forEach(file => {
    const { card, status, chartWrap, tableWrap } = createCard(file.title);
    tablesRoot.appendChild(card);

    d3.csv(file.path).then(data => {
      status.textContent = `共 ${data.length} 筆`;

      // 先畫圖（若是指定的兩張表）
      const t = (file.title || "").toLowerCase();
      if (t.includes("age_gender_cross") || t.includes("年齡族群")) {
        renderAgeGenderChart(chartWrap, data);
        return
      } else if (t.includes("death_year_table") || t.includes("死亡年份")) {
        renderDeathYearChart(chartWrap, data);
        return
      } else {
        // 其他表放個小提醒（可移除）
        // chartWrap.innerHTML = "<div class='chart-placeholder'>此表未設定視覺化。</div>";
      }

      // 再畫表格
      renderTable(tableWrap, data);
    }).catch(err => {
      console.error("讀取 CSV 失敗：", file.path, err);
      status.textContent = "載入失敗";
      chartWrap.innerHTML = "<p>讀取資料失敗。</p>";
      tableWrap.innerHTML = "";
    });
  });
});
