# services/project_config.py
import os, re, json, time, uuid
from typing import List, Dict, Any
from flask import current_app

_PROJ_RE = re.compile(r"^[A-Za-z0-9_\-]{1,64}$")
_NAME_RE = re.compile(r"^[A-Za-z0-9_\-\s]{1,64}$")

def _base_dir() -> str:
    return current_app.config["PROJECT_CONFIG_DIR"]

def _project_dir(project_id: str) -> str:
    if not _PROJ_RE.match(project_id or ""):
        raise ValueError("project_id 僅允許英數、底線、連字號（1~64字）")
    d = os.path.join(_base_dir(), project_id)
    os.makedirs(d, exist_ok=True)
    return d

def _slug(name: str) -> str:
    if not name:
        return "unnamed"
    s = re.sub(r"[^A-Za-z0-9_\-]+", "_", name.strip())
    return s[:64] or "unnamed"

def save_project_config(project_id: str, items: List[str], name: str = "", meta: Dict[str, Any] = None) -> Dict[str, Any]:
    """存檔並回傳檔案資訊。"""
    if not isinstance(items, list):
        raise ValueError("items 必須為 list")
    pdir = _project_dir(project_id)
    ts = int(time.time())
    rid = f"{ts}_{uuid.uuid4().hex[:8]}"
    fname = f"{rid}_{_slug(name)}.json" if name else f"{rid}.json"
    path = os.path.join(pdir, fname)
    payload = {
        "project_id": project_id,
        "name": name or "",
        "created_at": ts,
        "items": [str(x) for x in items],
        "meta": meta or {},
        "id": rid,
        "filename": fname,
    }
    with open(path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    return payload

def list_project_configs(project_id: str) -> List[Dict[str, Any]]:
    pdir = _project_dir(project_id)
    out = []
    for fn in os.listdir(pdir):
        if not fn.lower().endswith(".json"):
            continue
        path = os.path.join(pdir, fn)
        try:
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)
            out.append({
                "id": data.get("id") or os.path.splitext(fn)[0],
                "name": data.get("name") or "",
                "created_at": data.get("created_at"),
                "count": len(data.get("items") or []),
                "filename": fn,
            })
        except Exception:
            # 壞檔案就略過
            continue
    # 依建立時間新→舊
    out.sort(key=lambda x: x.get("created_at") or 0, reverse=True)
    return out

def get_project_config(project_id: str, cfg_id: str) -> Dict[str, Any]:
    pdir = _project_dir(project_id)
    # 以 id 開頭配對檔名（id_...json 或 id.json）
    candidates = [fn for fn in os.listdir(pdir) if fn.startswith(cfg_id) and fn.lower().endswith(".json")]
    if not candidates:
        raise FileNotFoundError("找不到指定設定檔")
    path = os.path.join(pdir, candidates[0])
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)

def latest_project_config(project_id: str) -> Dict[str, Any]:
    lst = list_project_configs(project_id)
    if not lst:
        raise FileNotFoundError("此專案尚無設定檔")
    return get_project_config(project_id, lst[0]["id"])
