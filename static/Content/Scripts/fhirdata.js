const $ = (id) => document.getElementById(id);
const resultEl = $("result"), metaEl = $("meta");

function showResult(obj, status, timingMs) {
  resultEl.textContent = typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2);
  metaEl.textContent = status ? `HTTP ${status} ｜ ${timingMs} ms` : '';
}

function addKV() {
  const grid = $("kv-list");
  const key = document.createElement('input'); key.type = "text"; key.placeholder = "key";
  const val = document.createElement('input'); val.type = "text"; val.placeholder = "value";
  const del = document.createElement('button'); del.className = "btn secondary"; del.textContent = "－";
  del.onclick = () => { key.remove(); val.remove(); del.remove(); };
  grid.appendChild(key); grid.appendChild(val); grid.appendChild(del);
}

async function apiPost(url, payload) {
  const t0 = performance.now();
  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const timing = Math.max(1, Math.round(performance.now() - t0));
  let data;
  try { data = await resp.json(); } catch (e) { data = await resp.text(); }
  return { resp, data, timing };
}

$("btn-get").addEventListener("click", async () => {
  showResult("載入中…");
  const { resp, data, timing } = await apiPost("{{ url_for('fhir_api.get_resource', rtype='Patient', rid=pid) }}", {
    resource_type: $("get-type").value.trim(),
    resource_id: $("get-id").value.trim()
  });
  showResult(data, resp.status, timing);
});

$("btn-search").addEventListener("click", async () => {
  showResult("載入中…");
  const inputs = Array.from($("kv-list").querySelectorAll("input"));
  const params = {};
  for (let i = 0; i < inputs.length; i += 2) {
    const k = inputs[i]?.value.trim(); const v = inputs[i + 1]?.value.trim();
    if (k) params[k] = v ?? "";
  }
  const { resp, data, timing } = await apiPost("{{ url_for('fhir_api.search', rtype='Patient', rid=pid) }}", {
    resource_type: $("search-type").value.trim(),
    params
  });
  showResult(data, resp.status, timing);
});

$("btn-put").addEventListener("click", async () => {
  showResult("送出中…");
  let obj;
  try { obj = JSON.parse($("put-json").value); }
  catch (e) { showResult("JSON 解析錯誤：" + e.message); return; }
  const { resp, data, timing } = await apiPost("{{ url_for('fhir_api.put_resource') }}", {
    resource_type: $("put-type").value.trim(),
    resource_id: $("put-id").value.trim(),
    resource: obj
  });
  showResult(data, resp.status, timing);
});

$("btn-sample").addEventListener("click", () => {
  $("put-json").value = JSON.stringify({
    resourceType: "Patient",
    id: $("put-id").value || "Liang",
    name: [{ use: "official", family: "Liang", given: ["Shin"] }],
    gender: "male"
  }, null, 2);
});
