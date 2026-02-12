import requests
import json
import time
import os
import datetime
import pandas as pd
from flatten_json import flatten
import re
from config import BaseConfig as cfg  # ← 關鍵：讀 config
from pathlib import Path


def Export_data():
    """啟動 $export，輪詢，下載 NDJSON；全程回傳可偵錯的 JSON"""
    def get_token():
        resp = requests.post(
            cfg.OAUTH_URL,
            data={
                "grant_type": "client_credentials",
                "client_id": cfg.OAUTH_CLIENT_ID,
                "client_secret": cfg.OAUTH_CLIENT_SECRET,
            },
            timeout=cfg.REQUEST_TIMEOUT, #requests 逾時秒數  30sec
            verify=cfg.VERIFY_TLS,  # $export 輪詢間隔秒  20sec
        )
        try:
            resp.raise_for_status()
            data = resp.json()
        except Exception as e:
            return None, {"ok": False, "stage": "oauth", "http": getattr(resp, "status_code", None),
                          "message": f"取得 token 失敗: {e}", "text": getattr(resp, "text", "")}
        return data.get("access_token"), {"ok": True, "stage": "oauth"}

    # 1) 取得 token
    token, odebug = get_token()
    if not token:
        return odebug

    FHIR_BASE = cfg.FHIR_SERVER_URL.rstrip("/") + "/"
    headers = {
        "Prefer": "respond-async",
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
        "Accept": "application/fhir+json"
    }

    # 2) 啟動 $export
    try:
        r = requests.get(FHIR_BASE + "$export", headers=headers,
                         timeout=cfg.REQUEST_TIMEOUT, verify=cfg.VERIFY_TLS)
    except Exception as e:
        return {"ok": False, "stage": "kickoff", "message": f"$export 請求失敗: {e}"}

    kickoff_info = {
        "status": r.status_code,
        "content_location": r.headers.get("Content-Location"),
        "body_sample": r.text[:500]
    }
    if r.status_code != 202:
        return {"ok": False, "stage": "kickoff", "http": r.status_code,
                "message": "啟動 $export 未回 202，請確認伺服器是否支援或權限是否足夠",
                "detail": kickoff_info}

    job_url = r.headers.get("Content-Location")
    if not job_url:
        return {"ok": False, "stage": "kickoff", "http": r.status_code,
                "message": "未收到 Content-Location（工作查詢網址）", "detail": kickoff_info}

    # 3) 輪詢
    last = {}
    while True:
        try:
            # 每次輪詢可更新 token（避免過期）
            token, _ = get_token()
            if not token:
                return {"ok": False, "stage": "poll", "message": "輪詢時重新取得 token 失敗"}
            headers["Authorization"] = f"Bearer {token}"

            p = requests.get(job_url, headers=headers,
                             timeout=cfg.REQUEST_TIMEOUT, verify=cfg.VERIFY_TLS)
            last = {"status": p.status_code, "body_sample": p.text[:500]}
            if p.status_code == 202:
                time.sleep(cfg.POLL_INTERVAL)
                continue
            if p.status_code != 200:
                return {"ok": False, "stage": "poll", "http": p.status_code,
                        "message": "輪詢未完成或發生錯誤", "detail": last}
            # 200：成功
            result = p.json()
            break
        except Exception as e:
            time.sleep(cfg.POLL_INTERVAL)

    if not isinstance(result, dict) or "output" not in result:
        return {"ok": False, "stage": "poll", "message": "完成回應缺少 output", "detail": result}

    # 4) 下載 NDJSON
    ts = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    out_root = cfg.NDJSON_DIR
    out_root.mkdir(parents=True, exist_ok=True)
    folder = out_root / ts
    folder.mkdir(exist_ok=True)
    (folder / "JobId.txt").write_text(job_url, encoding="utf-8")

    files = []
    for i, item in enumerate(result["output"], start=1):
        try:
            token, _ = get_token()
            if not token:
                return {"ok": False, "stage": "download", "message": "下載前取得 token 失敗"}
            h = {"Authorization": f"Bearer {token}", "Accept": "application/x-ndjson"}
            nd = requests.get(item["url"], headers=h,
                              timeout=max(cfg.REQUEST_TIMEOUT, 60),
                              verify=cfg.VERIFY_TLS)
            if nd.status_code == 200:
                path = folder / f"{i}_{item['type']}.ndjson"
                path.write_bytes(nd.content)
                files.append(path.name)
            else:
                return {"ok": False, "stage": "download", "http": nd.status_code,
                        "message": f"下載 {item.get('type')} 失敗", "url": item.get("url")}
        except Exception as e:
            return {"ok": False, "stage": "download", "message": f"下載異常: {e}"}

    return {
        "ok": True,
        "stage": "done",
        "folder": str(folder.resolve()),
        "ndjson_count": len(files),
        "ndjson_files": files[:10],  # 預覽前 10 筆
        "job_url": job_url
    }

def Main_vision_table():
	#找到最新的資料夾
	def get_latest_created_folder(base_path="./data_ndjson"):
	    # 找出 base_path 底下的所有子資料夾
		folders = [os.path.join(base_path, f) for f in os.listdir(base_path) if os.path.isdir(os.path.join(base_path, f))]
	    
		if not folders:
			raise ValueError("沒有找到任何資料夾")

	    # 依照建立時間排序，取最新的
		folder_path = max(folders, key=os.path.getctime)
		return folder_path
	folder_path = get_latest_created_folder()

	#正則化欄位名稱&插入resourceType
	def normalize_column_name(col, resourceType):
	    # 將 _<數字>_ 轉為 [數字].
		col = re.sub(r'_(\d+)_', r'[\1].', col)
		# 將 _<數字> (尾端) 轉為 [數字]
		col = re.sub(r'_(\d+)$', r'[\1]', col)
	    # 剩下的 _ 轉為 .
		col = col.replace('_', '.')
		col = resourceType + '.' + col
		return col

	#主要合併函數：將所有相同類型的 ndjson 合併成一個 DataFrame
	def merge_ndjson_files_by_keyword(keyword, folder_path=folder_path):
		all_data = []

	    #尋找所有符合關鍵字的檔案
		for filename in os.listdir(folder_path):
			if filename.endswith(".ndjson") and keyword in filename:
				file_path = os.path.join(folder_path, filename)
				with open(file_path, "r", encoding="utf-8") as f:
					for line in f:
						all_data.append(json.loads(line))

		if not all_data:
			print(f"[WARNING] 找不到任何包含關鍵字 {keyword} 的 ndjson 檔案。")
			print(f"[WARNING] 路徑是: {folder_path} 的 ndjson 檔案。")
			return None

	    #取得 resourceType
		resourceType = all_data[0].get("resourceType", "Unknown")

	    #扁平化 JSON
		flattened_data = [flatten(record) for record in all_data]

		df = pd.DataFrame(flattened_data)

	    #call
		df.columns = [normalize_column_name(col, resourceType) for col in df.columns]

		print(f"[OK] {keyword}_df 合併完成，共 {len(df)} 筆資料")
		return df

	#先宣告所有df空變數
	Condition_df = pd.DataFrame()
	MedicationRequest_df = pd.DataFrame()
	Composition_df = pd.DataFrame()
	CarePlan_df = pd.DataFrame()
	Organization_df = pd.DataFrame()
	ChargeItem_df = pd.DataFrame()
	Observation_df = pd.DataFrame()
	Procedure_df = pd.DataFrame()
	Encounter_df = pd.DataFrame()
	Patient_df = pd.DataFrame()

	#依照結果取代空 df
	if (df := merge_ndjson_files_by_keyword("Condition")) is not None:
		Condition_df = df
	    
	if (df := merge_ndjson_files_by_keyword("MedicationRequest")) is not None:
		MedicationRequest_df = df

	if (df := merge_ndjson_files_by_keyword("Composition")) is not None:
		Composition_df = df

	if (df := merge_ndjson_files_by_keyword("CarePlan")) is not None:
		CarePlan_df = df

	if (df := merge_ndjson_files_by_keyword("Organization")) is not None:
		Organization_df = df

	if (df := merge_ndjson_files_by_keyword("ChargeItem")) is not None:
		ChargeItem_df = df

	if (df := merge_ndjson_files_by_keyword("Observation")) is not None:
		Observation_df = df

	if (df := merge_ndjson_files_by_keyword("Procedure")) is not None:
		Procedure_df = df

	if (df := merge_ndjson_files_by_keyword("Encounter")) is not None:
		Encounter_df = df
	    
	if (df := merge_ndjson_files_by_keyword("Patient")) is not None:
		Patient_df = df

	# ================== Condition_df 處理 ==================
	Condition_df = Condition_df[['Condition.resourceType','Condition.id','Condition.code.coding[0].code','Condition.bodySite[0].coding[0].code','Condition.extension[0].valueDateTime','Condition.subject.reference','Condition.encounter.reference']]
	Condition_df = Condition_df[
	    (
	        Condition_df['Condition.code.coding[0].code'].notna() &
	        Condition_df['Condition.code.coding[0].code'].str.startswith('C')
	    ) |
	    Condition_df['Condition.bodySite[0].coding[0].code'].notna()
	]

	# ================== Encounter_df 處理 ==================
	Encounter_df = Encounter_df[['Encounter.resourceType','Encounter.id','Encounter.subject.reference','Encounter.period.start']]

	# ================== MedicationRequest_df 處理 ==================
	MedicationRequest_df = MedicationRequest_df[['MedicationRequest.resourceType','MedicationRequest.id','MedicationRequest.medicationCodeableConcept.coding[0].code','MedicationRequest.subject.reference','MedicationRequest.encounter.reference']]

	# ================== Procedure_df 處理 ==================
	Procedure_df = Procedure_df[['Procedure.resourceType','Procedure.id','Procedure.subject.reference','Procedure.encounter.reference','Procedure.code.coding[0].display','Procedure.code.coding[0].code']]
	Procedure_df = Procedure_df[
	    (
	        Procedure_df['Procedure.code.coding[0].code'].notna() &
	        Procedure_df['Procedure.code.coding[0].display'].str.startswith('項目代號')
	    )
	]

	# ================== Patient_df 處理 ==================
	Patient_df = Patient_df[['Patient.resourceType','Patient.id','Patient.gender','Patient.birthDate','Patient.deceasedDateTime']]
	# Patient_df = Patient_df[['Patient.resourceType','Patient.id','Patient.gender','Patient.birthDate']]

	# ================== Observation_df 處理 ==================
	Observation_df = Observation_df[['Observation.resourceType','Observation.id','Observation.subject.reference','Observation.valueCodeableConcept.coding[0].display','Observation.valueCodeableConcept.coding[0].code']]
	Observation_df = Observation_df[Observation_df['Observation.valueCodeableConcept.coding[0].display'] == '死因分類一']

	# ================== Join 處理 ==================
	# Condition_df join Encounter_df
	# 鍵值去掉網址頭的字串..
	Condition_df['Condition.subject.reference2'] = Condition_df['Condition.subject.reference'].str.replace('Patient/', '', regex=False)
	Condition_df['Condition.encounter.reference2'] = Condition_df['Condition.encounter.reference'].str.replace('Encounter/', '', regex=False)

	merged_df = pd.merge(Condition_df, Encounter_df, how='left', left_on='Condition.encounter.reference2', right_on='Encounter.id')
	merged_df_2 = merged_df.copy() #藥與手術皆為多筆對多筆，連續join會膨脹，分開與大表合併再垂直錯位

	# join MedicationRequest_df
	MedicationRequest_df['MedicationRequest.encounter.reference2'] = MedicationRequest_df['MedicationRequest.encounter.reference'].str.replace('Encounter/', '', regex=False)

	merged_df = pd.merge(merged_df, MedicationRequest_df, how='left', left_on='Encounter.id', right_on='MedicationRequest.encounter.reference2')
	merged_df

	# join Procedure_df
	Procedure_df['Procedure.encounter.reference2'] = Procedure_df['Procedure.encounter.reference'].str.replace('Encounter/', '', regex=False)

	merged_df_2 = pd.merge(merged_df_2, Procedure_df, how='left', left_on='Encounter.id', right_on='Procedure.encounter.reference2')
	merged_df_2

	#垂直concat 
	merged_df = pd.concat([merged_df, merged_df_2], ignore_index=True)

	# join Patient_df
	merged_df = pd.merge(merged_df, Patient_df, how='left', left_on='Condition.subject.reference2', right_on='Patient.id')
	merged_df

	# join Observation_df
	Observation_df['Observation.subject.reference2'] = Observation_df['Observation.subject.reference'].str.replace('Patient/', '', regex=False)
	merged_df = pd.merge(merged_df, Observation_df, how='left', left_on='Condition.subject.reference2', right_on='Observation.subject.reference2')
	merged_df

	# site & didiag <-> d19 & d9 兩組欄位不一樣，合併錯位問題(site補進d19;didiag補進d9)
	merged_df['Condition.code.coding[0].code'] = merged_df['Condition.code.coding[0].code'].combine_first(merged_df['Condition.bodySite[0].coding[0].code'])
	merged_df['Encounter.period.start'] = merged_df['Encounter.period.start'].combine_first(merged_df['Condition.extension[0].valueDateTime'])

	merged_df = merged_df.drop(columns=[
	    'Condition.bodySite[0].coding[0].code', # site
	    'Condition.extension[0].valueDateTime', # didiag
	    'Procedure.code.coding[0].display' # 項目代號中文欄位名稱
	])

	merged_df

	# 時間格式統一(didiag & d9)
	merged_df['Encounter.period.start'] = (
	    pd.to_datetime(merged_df['Encounter.period.start'].astype(str).str.strip(), errors='coerce')
	    .dt.strftime('%Y-%m-%d')
	)

	# ================== 定義index_date 製造事件日期差 ==================
	merged_df['Encounter.period.start'] = pd.to_datetime(merged_df['Encounter.period.start'], errors='coerce')
	# 新增一欄只保留有效日期（排除 NaT 和 1900-01-01）
	merged_df['valid_start'] = merged_df['Encounter.period.start'].where(
	    (merged_df['Encounter.period.start'].notna()) &
	    (merged_df['Encounter.period.start'] != pd.Timestamp("1900-01-01"))
	)

	# 用 valid_start 計算每位病患的 Index_date（最早的事件）
	index_date_series = (
	    merged_df.dropna(subset=['valid_start'])
	             .groupby('Patient.id')['valid_start']
	             .min()
	             .rename('Index_date')
	)

	# 合併回 merged_df
	merged_df = merged_df.merge(index_date_series, on='Patient.id', how='left')
	merged_df['diff_days'] = (merged_df['valid_start'] - merged_df['Index_date']).dt.days.astype('Int64')

	# ================== 輸出 ==================
	# merged_df.to_json('Main2.json', orient='records', force_ascii=False)
	# merged_df.to_csv('Main2.csv', encoding='utf-8-sig', index=False)
	merged_df.to_csv(os.path.dirname(folder_path) + '/Main2.csv', encoding='utf-8-sig', index=False)
	
if __name__ == "__main__":
    Export_data()
    Main_vision_table()