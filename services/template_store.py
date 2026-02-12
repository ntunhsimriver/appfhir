# services/template_store.py
import os, re, json, time, uuid
from typing import List, Dict, Any
from flask import current_app

_NAME_RE = re.compile(r"^[A-Za-z0-9_\-]{1,64}$")

def _base_dir() -> str:
    return current_app.config["TEMPLATE_DIR"]

def _tpl_dir(name: str) -> str:
    if not _NAME_RE.match(name or ""):
        raise ValueError("模板名稱僅允許英數、底線、連字號（1~64字）")
    d = os.path.join(_base_dir(), name)
    os.makedirs(d, exist_ok=True)
    return d

def list_template_names() -> List[str]:
    d = _base_dir()
    if not os.path.isdir(d):
        return []
    names = [n for n in os.listdir(d) if os.path.isdir(os.path.join(d, n))]
    names.sort(key=str.lower)
    return names

def list_template_versions(name: str) -> List[Dict[str, Any]]:
    d = _tpl_dir(name)
    out = []
    for fn in os.listdir(d):
        if not fn.lower().endswith(".json"):
            continue
        path = os.path.join(d, fn)
        try:
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)
            out.append({
                "id": data.get("id") or os.path.splitext(fn)[0],
                "created_at": data.get("created_at"),
                "count": len(data.get("fields") or []),
                "message": data.get("message") or "",
                "filename": fn,
            })
        except Exception:
            continue
    out.sort(key=lambda x: x.get("created_at") or 0, reverse=True)
    return out

def save_template(name: str, fields: List[str], message: str = "") -> Dict[str, Any]:
    if not isinstance(fields, list):
        raise ValueError("fields 必須為 list")
    d = _tpl_dir(name)
    ts = int(time.time())
    rid = f"{ts}_{uuid.uuid4().hex[:8]}"
    fname = f"{rid}.json"
    path = os.path.join(d, fname)
    payload = {
        "template_name": name,
        "created_at": ts,
        "id": rid,
        "fields": [str(x) for x in fields],
        "message": message or "",
    }
    with open(path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    return payload

def get_template(name: str, cfg_id: str = None) -> Dict[str, Any]:
    d = _tpl_dir(name)
    if cfg_id:
        # 找 id 開頭的檔
        for fn in os.listdir(d):
            if fn.startswith(cfg_id) and fn.lower().endswith(".json"):
                with open(os.path.join(d, fn), "r", encoding="utf-8") as f:
                    return json.load(f)
        raise FileNotFoundError("找不到指定模板版本")
    # 沒給 id → 回傳最新
    lst = list_template_versions(name)
    if not lst:
        raise FileNotFoundError("此模板尚無版本")
    return get_template(name, lst[0]["id"])
