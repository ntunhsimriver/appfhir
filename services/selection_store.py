# services/selection_store.py
import os, re, json, time, uuid
from typing import List, Dict, Any
from flask import current_app

_NAME_RE = re.compile(r"^[A-Za-z0-9_\-]{1,64}$")

def _base_dir() -> str:
    return current_app.config["SELECTION_DIR"]

def _sel_dir(template_name: str) -> str:
    if not _NAME_RE.match(template_name or ""):
        raise ValueError("模板名稱僅允許英數、底線、連字號（1~64字）")
    d = os.path.join(_base_dir(), template_name)
    os.makedirs(d, exist_ok=True)
    return d

def save_selection(template_name: str, groups: List[Dict[str, str]], meta: Dict[str, Any] = None) -> Dict[str, Any]:
    if not isinstance(groups, list) or not groups:
        raise ValueError("groups 必須為非空 list")
    d = _sel_dir(template_name)
    ts = int(time.time())
    rid = f"{ts}_{uuid.uuid4().hex[:8]}"
    fname = f"{rid}.json"
    path = os.path.join(d, fname)
    payload = {
        "template_name": template_name,
        "created_at": ts,
        "id": rid,
        "groups": groups,   # [{text1, text2, text3}]
        "meta": meta or {},
    }
    with open(path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    return payload

def list_selections(template_name: str) -> List[Dict[str, Any]]:
    d = _sel_dir(template_name)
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
                "count": len(data.get("groups") or []),
                "filename": fn,
            })
        except Exception:
            continue
    out.sort(key=lambda x: x.get("created_at") or 0, reverse=True)
    return out

def get_selection(template_name: str, sel_id: str) -> Dict[str, Any]:
    d = _sel_dir(template_name)
    for fn in os.listdir(d):
        if fn.startswith(sel_id) and fn.lower().endswith(".json"):
            with open(os.path.join(d, fn), "r", encoding="utf-8") as f:
                return json.load(f)
    raise FileNotFoundError("找不到指定選取紀錄")

