# blueprints/history_routes.py
import os, json
from flask import Blueprint, request, jsonify, render_template, current_app
from extensions import db
from models.history import History

import os, json, shutil
from flask import Blueprint, request, jsonify, render_template, current_app
from extensions import db
from models.history import History

bp = Blueprint("history", __name__)

def _history_dir(idx:int) -> str:
    return os.path.join(current_app.root_path, "data", "history", str(idx))

def _cond_file(idx:int) -> str:
    return os.path.join(_history_dir(idx), "condition", "condition.json")

def _result_file(idx:int) -> str:
    return os.path.join(_history_dir(idx), "result", "result.json")

def _bundle_file(idx:int) -> str:
    return os.path.join(_history_dir(idx), "bundle", "bundle.json")

@bp.route("/history")
def history_page():
    return render_template("history.html")


@bp.route("/api/history", methods=["POST"])
def create_history():
    """
    body:
    {
      "applicant": "...",
      "project": "...",
      "conditions": {...},
      "list": [...],
      "resultCount": 123,
      "bundle": {...}   # ✅ 新增 bundle
    }
    """
    data = request.get_json(silent=True) or {}
    h = History(
        applicant=data.get("applicant"),
        project=data.get("project"),
        result_count=data.get("resultCount"),
    )
    db.session.add(h)
    db.session.flush()  # 先拿到 h.index

    base = _history_dir(h.index)
    os.makedirs(os.path.join(base, "condition"), exist_ok=True)
    os.makedirs(os.path.join(base, "result"),    exist_ok=True)
    os.makedirs(os.path.join(base, "bundle"),    exist_ok=True)  # ✅

    with open(_cond_file(h.index), "w", encoding="utf-8") as f:
        json.dump(data.get("conditions") or {}, f, ensure_ascii=False, indent=2)
    with open(_result_file(h.index), "w", encoding="utf-8") as f:
        json.dump(data.get("list") or [], f, ensure_ascii=False, indent=2)
    # ✅ bundle
    if data.get("bundle") is not None:
        with open(_bundle_file(h.index), "w", encoding="utf-8") as f:
            json.dump(data["bundle"], f, ensure_ascii=False, indent=2)

    db.session.commit()
    return jsonify({"ok": True, "data": h.to_dict()}), 201

@bp.route("/api/history/<int:idx>", methods=["GET"])
def get_history(idx:int):
    h = History.query.get(idx)
    if not h:
        return jsonify({"ok": False, "message": "not found"}), 404

    try:
        with open(_cond_file(idx), "r", encoding="utf-8") as f:
            conditions = json.load(f)
    except Exception:
        conditions = {}
    try:
        with open(_result_file(idx), "r", encoding="utf-8") as f:
            result_list = json.load(f)
    except Exception:
        result_list = []
    try:
        with open(_bundle_file(idx), "r", encoding="utf-8") as f:
            bundle = json.load(f)
    except Exception:
        bundle = {}

    data = h.to_dict()
    data["conditions"] = conditions
    data["list"] = result_list
    data["bundle"] = bundle   # ✅ 包含 bundle
    if data.get("resultCount") is None:
        data["resultCount"] = len(result_list)
    return jsonify({"ok": True, "data": data})

@bp.route("/api/history", methods=["GET"])
def list_history():
    rows = History.query.order_by(History.created_at.desc()).all()
    return jsonify({"ok": True, "data": [r.to_dict() for r in rows]})

# @bp.route("/api/history/<int:idx>", methods=["GET"])
# def get_history(idx:int):
#     h = History.query.get(idx)
#     if not h:
#         return jsonify({"ok": False, "message": "not found"}), 404

#     # 從檔案讀回條件與結果
#     try:
#         with open(_cond_file(idx), "r", encoding="utf-8") as f:
#             conditions = json.load(f)
#     except Exception:
#         conditions = {}
#     try:
#         with open(_result_file(idx), "r", encoding="utf-8") as f:
#             result_list = json.load(f)
#     except Exception:
#         result_list = []

#     data = h.to_dict()
#     data["conditions"] = conditions
#     data["list"] = result_list
#     if data.get("resultCount") is None:
#         data["resultCount"] = len(result_list)
#     return jsonify({"ok": True, "data": data})

@bp.route("/api/history/<int:idx>", methods=["DELETE"])
def delete_history(idx:int):
    h = History.query.get(idx)
    if not h:
        return jsonify({"ok": False, "message": "not found"}), 404

    base = _history_dir(idx)
    try:
        if os.path.exists(base):
            shutil.rmtree(base)
    except Exception:
        pass

    db.session.delete(h)
    db.session.commit()
    return jsonify({"ok": True})