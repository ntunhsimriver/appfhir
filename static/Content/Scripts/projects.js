async function loadProjects() {
  try {
    const res = await fetch("/projects?limit=1000");
    const json = await res.json();
    const select = document.getElementById("projectSelect");
    if (!json || !Array.isArray(json.data)) return;

    json.data
      .filter(item => item && item.Name != null && String(item.Name).trim() !== "")
      .forEach(item => {
        const opt = document.createElement("option");
        opt.value = item.Id; // 這裡是 Pro_Id
        opt.textContent = String(item.Name).trim();
        select.appendChild(opt);
      });

    // 當使用者選擇專案時
    select.addEventListener("change", async () => {
      const proId = select.value;
      if (!proId) {
        document.getElementById("countResult").textContent = "";
        return;
      }
      try {
        const res = await fetch(`/project_resource_count/${proId}`);
        const json = await res.json();
        if (json.count != null) {
          document.getElementById("countResult").textContent =
            `共有 ${json.count} 筆資料`;
        } else {
          document.getElementById("countResult").textContent = "查詢失敗";
        }
      } catch (err) {
        console.error("查詢失敗:", err);
      }
    });
  } catch (err) {
    console.error("載入專案失敗:", err);
  }
}

document.addEventListener("DOMContentLoaded", loadProjects);