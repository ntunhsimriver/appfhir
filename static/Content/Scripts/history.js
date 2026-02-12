(function () {
  // ===== 小工具 =====
  function pad(n) { return String(n).padStart(2, '0'); }
  function formatTime(tsMs) {
    var d = new Date(tsMs);
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
  }
  function escapeHtml(str) {
    return String(str ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  }

  // ===== API =====
  async function fetchHistory() {
    const res = await fetch("/api/history");
    const j = await res.json();
    if (!res.ok || j.ok === false) throw new Error(j.message || res.statusText);
    return j.data || [];
  }

  function start() {
    // 直接抓取模板中既有的元素（不再需要 #historyList）
    const $tbody   = document.getElementById('historyTbody');
    const $empty   = document.getElementById('historyEmpty');
    const $loading = document.getElementById('historyLoading');
    const $count   = document.getElementById('historyCount');
    const $pager   = document.getElementById('historyPager');
    const $search  = document.getElementById('historySearch');

    if (!$tbody || !$empty || !$loading || !$count || !$pager) {
      console.error('[history] 必要的 DOM 元素缺少，請確認模板是否包含 historyTbody/historyEmpty/historyLoading/historyCount/historyPager');
      return;
    }

    // 狀態
    const state = { raw: [], filtered: [], page: 1, pageSize: 10, keyword: "" };

    // 渲染
    function applyFilter() {
      const kw = state.keyword.trim().toLowerCase();
      state.filtered = kw
        ? state.raw.filter(it =>
            (it.project || '(未命名計畫)').toLowerCase().includes(kw) ||
            (it.applicant || '-').toLowerCase().includes(kw)
          )
        : [...state.raw];
      state.page = 1;
    }

    function renderRows(items) {
      if (!items.length) { $tbody.innerHTML = ''; return; }
      $tbody.innerHTML = items.map(it => `
        <tr data-id="${escapeHtml(it.index)}">
          <td>
            <div class="small text-muted">${escapeHtml(it.index)}</div>
          </td>
          <td>
            <div class="fw-semibold">${escapeHtml(it.project || '(未命名計畫)')}</div>
          </td>
          <td><span class="badge-soft">${escapeHtml(it.applicant || '-')}</span></td>
          <td>${escapeHtml(formatTime(it.createdAt))}</td>
          <td class="text-end">${typeof it.resultCount === 'number' ? it.resultCount.toLocaleString() : '-'}</td>
          <td class="text-center">
            <div class="d-inline-flex gap-2">
              <button class="btn btn-sm btn-icon" data-action="load"><span><i class="bi bi-folder2-open"></i> 載入</span></button>
              <button class="btn btn-sm btn-icon" data-action="delete"><span><i class="bi bi-trash"></i> 刪除</span></button>
            </div>
          </td>
        </tr>
      `).join('');
    }

    function renderPager(total, page, pageSize) {
      const pages = Math.max(1, Math.ceil(total / pageSize));
      const make = (p, label = p, disabled = false, active = false) => `
        <li class="page-item ${disabled ? 'disabled' : ''} ${active ? 'active' : ''}">
          <a class="page-link" href="#" data-page="${p}">${label}</a>
        </li>`;
      let html = '';
      html += make(Math.max(1, page - 1), '«', page === 1);
      for (let p = 1; p <= pages; p++) {
        if (p === 1 || p === pages || Math.abs(p - page) <= 1) {
          html += make(p, String(p), false, p === page);
        }
      }
      html += make(Math.min(pages, page + 1), '»', page === pages);
      $pager.innerHTML = html;
    }

    function updateCount(total, page, pageSize) {
      const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
      const end   = Math.min(total, page * pageSize);
      $count.textContent = total ? `顯示第 ${start}-${end} 筆，共 ${total} 筆` : '';
    }

    function toggleStates({ loading = false, empty = false }) {
      $loading.classList.toggle('d-none', !loading);
      $empty.classList.toggle('d-none', !empty);
    }

    function render() {
      const total = state.filtered.length;
      const pages = Math.max(1, Math.ceil(total / state.pageSize));
      state.page = Math.min(state.page, pages);

      const start = (state.page - 1) * state.pageSize;
      const items = state.filtered.slice(start, start + state.pageSize);

      toggleStates({ loading: false, empty: total === 0 });
      renderRows(items);
      renderPager(total, state.page, state.pageSize);
      updateCount(total, state.page, state.pageSize);
    }

    // 事件
    $search?.addEventListener('input', (e) => {
      state.keyword = e.target.value || "";
      applyFilter();
      render();
    });

    $pager.addEventListener('click', (e) => {
      const a = e.target.closest('a[data-page]');
      if (!a) return;
      e.preventDefault();
      state.page = Number(a.dataset.page);
      render();
    });

    document.addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const tr = btn.closest('tr[data-id]');
      if (!tr) return;
      const id = tr.getAttribute('data-id');
      const action = btn.dataset.action;

      if (action === 'load') {
        try {
          const res = await fetch("/api/history/" + encodeURIComponent(id));
          const j = await res.json();
          if (!res.ok || j.ok === false) throw new Error(j.message || res.statusText);
          localStorage.setItem("fhirHistory_selected", JSON.stringify(j.data));
          window.location.href = window.fhir_search_page_URL;
        } catch (err) {
          alert("載入失敗：" + (err.message || err));
        }
      } else if (action === 'delete') {
        if (!confirm("確定刪除此筆？")) return;
        try {
          const res = await fetch("/api/history/" + encodeURIComponent(id), { method: "DELETE" });
          const j = await res.json();
          if (!res.ok || j.ok === false) throw new Error(j.message || res.statusText);
          const idx = state.raw.findIndex(x => String(x.index) === String(id));
          if (idx >= 0) state.raw.splice(idx, 1);
          applyFilter();
          render();
        } catch (err) {
          alert("刪除失敗：" + (err.message || err));
        }
      }
    });

    // 初始化
    (async function init() {
      try {
        toggleStates({ loading: true, empty: false });
        state.raw = await fetchHistory();
        applyFilter();
        render();
      } catch (e) {
        // 若初始化就失敗，至少讓頁面顯示錯誤
        $tbody.innerHTML = `<tr><td colspan="5" class="text-danger">讀取失敗：${escapeHtml(e.message || e)}</td></tr>`;
        toggleStates({ loading: false, empty: false });
      }
    })();
  }

  // 確保 DOMReady
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
