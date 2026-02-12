import json, os, re
from typing import List, Tuple
from flask import current_app

_NAME_RE = re.compile(r"^[A-Za-z0-9_\-]{1,64}$")

def load_list_from_json_path(path: str) -> List[str]:
    with open(path, "r", encoding="utf-8") as f:
        data = json.load(f)
    if not isinstance(data, list):
        raise ValueError("JSON 檔內容必須是 list")
    return [str(x) for x in data]

def load_list_from_json() -> List[str]:
    """使用預設路徑（config.JSON_LIST_PATH）"""
    path = current_app.config["JSON_LIST_PATH"]
    return load_list_from_json_path(path)
 

def preset_dir() -> str:
    return current_app.config["JSON_PRESET_DIR"]

def list_presets() -> List[str]:
    """列出 data/presets 下的 .json，回傳『不含 .json 副檔名』的名稱清單。"""
    d = preset_dir()
    if not os.path.isdir(d):
        return []
    names = []
    for fn in os.listdir(d):
        if fn.lower().endswith(".json"):
            names.append(os.path.splitext(fn)[0])
    names.sort(key=str.lower)
    return names

def preset_path(name: str) -> str:
    if not _NAME_RE.match(name or ""):
        raise ValueError("預設名稱僅允許英數、底線、連字號（1~64字）")
    return os.path.join(preset_dir(), f"{name}.json")

def save_preset(name: str, data_list: List[str], overwrite: bool = False) -> str:
    path = preset_path(name)
    if (not overwrite) and os.path.exists(path):
        raise FileExistsError(f"預設 '{name}' 已存在")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(list(map(str, data_list)), f, ensure_ascii=False, indent=2)
    return path
