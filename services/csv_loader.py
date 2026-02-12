import csv
import os
from collections import defaultdict
from datetime import datetime

def load_timeline_from_csv(path="static/data/data_ndjson/Main2.csv"):
    if not os.path.exists(path):
        return []

    results = []
    with open(path, newline='', encoding='utf-8') as csvfile:
        reader = csv.DictReader(csvfile)
        for row in reader:
            results.append(row)

    patients = {}
    for row in results:
        date = row.get('Encounter.period.start') or row.get('Index_date')
        if not date or date.strip() in {"1900/1/1", "0000/00/00", ""}:
            continue

        pid    = row.get('Patient.id')
        birth  = row.get('Patient.birthDate')
        gender = row.get('Patient.gender')

        if pid not in patients:
            patients[pid] = {
                "id": pid,
                "birth": birth,
                "gender": gender,
                "events": defaultdict(list),
                "cond_seen": set(),   # Condition 去重
                "obs_seen": set(),    # ✅ Observation 去重（新增）
            }

        # ---------- Condition 去重 ----------
        cond_code = row.get('Condition.code.coding[0].code')
        cond_id   = row.get('Condition.id')
        if cond_code:
            is_dup = False
            if cond_id:
                key = (cond_id, cond_code)
                if key in patients[pid]["cond_seen"]:
                    is_dup = True
                else:
                    patients[pid]["cond_seen"].add(key)

            if not is_dup:
                patients[pid]["events"][date].append({
                    "type": "condition",
                    "code": cond_code,
                    "cond_id": cond_id,
                    "cond_code": cond_code
                })

        # ---------- Medication ----------
        medi_id  = row.get('MedicationRequest.id')
        med_code = row.get('MedicationRequest.medicationCodeableConcept.coding[0].code')
        if med_code:
            patients[pid]["events"][date].append({
                "type": "medication",
                "code": med_code,
                "cond_id": cond_id,
                "cond_code": cond_code,
                "medi_id": medi_id
            })

        # ---------- Procedure ----------
        proc_id   = row.get('Procedure.id')
        proc_code = row.get('Procedure.code.coding[0].code')
        if proc_code:
            patients[pid]["events"][date].append({
                "type": "procedure",
                "code": proc_code,
                "cond_id": cond_id,
                "cond_code": cond_code,
                "proc_id": proc_id
            })

        # ---------- Observation（含去重：cond_id + cond_code + obs_id + obs_code） ----------
        obs_id    = (row.get('Observation.id') or '').strip()
        obs_code  = (row.get('Observation.valueCodeableConcept.coding[0].code') or '').strip()
        # cond_id_  = (row.get('Condition.id') or '').strip()                    # 用於去重鍵
        # cond_code_ = (row.get('Condition.code.coding[0].code') or '').strip()  # 用於去重鍵
        
        obs_date = (row.get('Patient.deceasedDateTime') or '').strip()  # ✅ 改用 Patient.deceasedDateTime
        if obs_code and obs_date:  # ✅ 判斷有 obs_code 才去重
            if obs_code not in patients[pid]["obs_seen"]:
                patients[pid]["obs_seen"].add(obs_code)
                patients[pid]["events"][obs_date].append({
                    "type": "observation",
                    "code": obs_code,
                    "obs_id": obs_id,      # 保留 id 讓前端可用
                })

    # 輸出
    output_data = []
    for p in patients.values():
        event_list = []
        for date_str, items in p["events"].items():
            try:
                date_obj = datetime.strptime(date_str, "%Y/%m/%d")
                formatted_date = date_obj.strftime("%Y-%m-%d")
            except Exception:
                formatted_date = date_str
            event_list.append({"date": formatted_date, "items": items})
        event_list.sort(key=lambda x: x["date"])
        output_data.append({
            "id": p["id"],
            "birth": p["birth"],
            "gender": p["gender"],
            "events": event_list
        })

    return output_data

import os
import csv
from collections import defaultdict
from datetime import datetime

def load_relative_from_csv(path="static/data/data_ndjson/Main2.csv"):
    """
    以 diff_days（相對 Index_date 的天數差）建立病人的相對事件時間軸。
    回傳格式：
    [
      {
        "id": <Patient.id>,
        "birth": <Patient.birthDate>,
        "gender": <Patient.gender>,
        "events": [
          { "day": <int>, "date": <int>, "items": [ {...}, ... ] },
          ...
        ]
      },
      ...
    ]
    - "day"：數值型的相對日（可直接用於數值排序/繪圖）
    - "date"：為了相容你的前端既有結構，也放同樣的數值（若前端期望字串可自行轉字串）
    """
    if not os.path.exists(path):
        return []

    # 讀 CSV
    results = []
    with open(path, newline='', encoding='utf-8') as csvfile:
        reader = csv.DictReader(csvfile)
        for row in reader:
            results.append(row)

    patients = {}
    for row in results:
        # --- 以 diff_days 當事件座標 ---
        raw_diff = (row.get('diff_days') or '').strip()
        if raw_diff == '' or raw_diff.upper() == 'NAT':
            # 沒有可用的 diff_days 就跳過
            continue

        # 轉為整數；若失敗則跳過
        try:
            # pandas 可能輸出為空字串、"nan"、或字串化的數值
            if raw_diff.lower() in ('nan', 'none'):
                continue
            diff_val = int(float(raw_diff))  # 先轉 float 再轉 int，比較耐髒
        except Exception:
            continue

        pid    = row.get('Patient.id')
        birth  = row.get('Patient.birthDate')
        gender = row.get('Patient.gender')

        if not pid:
            # 沒有病人 ID 無法歸屬
            continue

        if pid not in patients:
            patients[pid] = {
                "id": pid,
                "birth": birth,
                "gender": gender,
                "events": defaultdict(list),
                "cond_seen": set(),  # Condition 去重 (id, code)
                "obs_seen": set(),   # Observation 去重（以 obs_code 去重；可依需求改鍵值）
            }

        # ---------- Condition（去重 id+code） ----------
        cond_code = row.get('Condition.code.coding[0].code')
        cond_id   = row.get('Condition.id')
        if cond_code:
            is_dup = False
            if cond_id:
                key = (cond_id, cond_code)
                if key in patients[pid]["cond_seen"]:
                    is_dup = True
                else:
                    patients[pid]["cond_seen"].add(key)

            if not is_dup:
                patients[pid]["events"][diff_val].append({
                    "type": "condition",
                    "code": cond_code,
                    "cond_id": cond_id,
                    "cond_code": cond_code
                })

        # ---------- Medication ----------
        medi_id  = row.get('MedicationRequest.id')
        med_code = row.get('MedicationRequest.medicationCodeableConcept.coding[0].code')
        if med_code:
            patients[pid]["events"][diff_val].append({
                "type": "medication",
                "code": med_code,
                "cond_id": cond_id,
                "cond_code": cond_code,
                "medi_id": medi_id
            })

        # ---------- Procedure ----------
        proc_id   = row.get('Procedure.id')
        proc_code = row.get('Procedure.code.coding[0].code')
        if proc_code:
            patients[pid]["events"][diff_val].append({
                "type": "procedure",
                "code": proc_code,
                "cond_id": cond_id,
                "cond_code": cond_code,
                "proc_id": proc_id
            })

        # ---------- Observation（去重：以 obs_code 為主；事件點也用 diff_days） ----------
        obs_id   = (row.get('Observation.id') or '').strip()
        obs_code = (row.get('Observation.valueCodeableConcept.coding[0].code') or '').strip()
        if obs_code:
            if obs_code not in patients[pid]["obs_seen"]:
                patients[pid]["obs_seen"].add(obs_code)
                patients[pid]["events"][diff_val].append({
                    "type": "observation",
                    "code": obs_code,
                    "obs_id": obs_id,
                })

    # 組輸出
    output_data = []
    for p in patients.values():
        event_list = []
        # 以「相對日」數值排序
        for d, items in p["events"].items():
            event_list.append({"day": d, "date": d, "items": items})
        event_list.sort(key=lambda x: x["day"])

        output_data.append({
            "id": p["id"],
            "birth": p["birth"],
            "gender": p["gender"],
            "events": event_list
        })

    return output_data


# def load_relative_from_csv(path="static/data/data_ndjson/Main2.csv"):
#     if not os.path.exists(path):
#         return []
    
#     results = []
#     with open(path, newline='', encoding='utf-8') as csvfile:
#         reader = csv.DictReader(csvfile)
#         for row in reader:
#             if not row.get("diff_days"):
#                 continue
#             results.append(row)

#     patients = {}
#     for row in results:
#         pid = row.get('Patient.id')
#         diff_str = row.get('diff_days', '').strip()
#         if not pid or not diff_str.isdigit():
#             continue

#         diff = int(diff_str)
#         if pid not in patients:
#             patients[pid] = {"id": pid, "events": []}

#         items = []
#         cond_code = row.get('Condition.code.coding[0].code', '').strip()
#         if cond_code:
#             items.append({"type": "condition", "code": cond_code})

#         med_code = row.get('MedicationRequest.medicationCodeableConcept.coding[0].code', '').strip()
#         if med_code:
#             items.append({"type": "medication", "code": med_code})

#         if items:
#             patients[pid]["events"].append({"diff_days": diff, "items": items})

#     return list(patients.values())

