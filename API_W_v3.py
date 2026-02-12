import requests
import json
import time
import os
from datetime import datetime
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
    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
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
	def get_latest_created_folder(base_path="./static/data/data_ndjson"):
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

def Main_aggregate_table(folder_path, target_folder):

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
			print(f"[WARNING] 路徑: {folder_path} 的 ndjson 檔案。")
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
	# --------------------------------------------------------------------- 共用def
	# 計算 total / 列百分比 / 欄百分比
	def add_total_and_pct(cross_df):
		df = cross_df.copy()
	    
	    # 列總和
		df['row_total'] = df.sum(axis=1)
	    
	    # 欄總和
		col_total = df.sum(axis=0)
		df.loc['col_total'] = col_total
	    
	    # 列百分比
		df_row_pct = df.div(df['row_total'], axis=0) * 100
		df_row_pct = df_row_pct.round(1)
	    
	    # 欄百分比
		df_col_pct = df.div(df.loc['col_total'], axis=1) * 100
		df_col_pct = df_col_pct.round(1)
	    
	    # 合併三種資訊 (欄位加後綴)
		combined = pd.concat(
	        [df.astype(int).add_suffix('_count'), 
	         df_row_pct.add_suffix('_row%'), 
	         df_col_pct.add_suffix('_col%')],
	        axis=1
	    )
	    
		return combined

	# --------------------------------------------------------------------- all of us Condition
	# 處理 Condition(subject字串處理->去除空診斷->去除重複診斷(歸出實際人數))
	Condition_df_us = Condition_df[['Condition.resourceType','Condition.id','Condition.subject.reference','Condition.code.coding[0].code']].copy()
	Condition_df_us['Condition.subject.reference2'] = Condition_df_us['Condition.subject.reference'].str.replace('Patient/', '', regex=False)
	Condition_df_us = Condition_df_us[Condition_df_us['Condition.code.coding[0].code'].notna() & (Condition_df_us['Condition.code.coding[0].code'] != '')]
	Condition_df_us = Condition_df_us.drop_duplicates(subset=['Condition.subject.reference2', 'Condition.code.coding[0].code'],keep='first')

	# 處理 Patient(get當前年->算出當前年紀->算出死亡年紀->比對得出取用年紀->年齡區間分組)
	current_year = datetime.now().year
	Patient_df_us = Patient_df[['Patient.resourceType','Patient.id','Patient.gender','Patient.birthDate','Patient.deceasedDateTime']].copy()
	Patient_df_us["Patient.birthDate"] = pd.to_datetime(Patient_df_us["Patient.birthDate"], errors="coerce")
	Patient_df_us["Patient.deceasedDateTime"] = pd.to_datetime(Patient_df_us["Patient.deceasedDateTime"], errors="coerce")
	Patient_df_us["Current_Age"] = current_year - Patient_df_us["Patient.birthDate"].dt.year
	Patient_df_us["Death_Age"] = Patient_df_us["Patient.deceasedDateTime"].dt.year - Patient_df_us["Patient.birthDate"].dt.year
	Patient_df_us["Age"] = Patient_df_us[["Current_Age", "Death_Age"]].min(axis=1)
	bins = [-1, 17, 29, 39, 49, 59, 69, 79, 89, float("inf")]
	labels = ["<18", "18-29", "30-39", "40-49", "50-59", "60-69", "70-79", "80-89", "89+"]
	Patient_df_us["Age_Group"] = pd.cut(Patient_df_us["Age"], bins=bins, labels=labels)

	# join
	Us_Condition_df = pd.merge(Condition_df_us, Patient_df_us, how='left', left_on='Condition.subject.reference2', right_on='Patient.id')
	Us_Condition_df['AgeGender'] = Us_Condition_df['Patient.gender'].astype(str) +"_"+ Us_Condition_df['Age_Group'].astype(str)

	# Crosstab
	AgeGender_Condition_cross = pd.crosstab(
	    index = Us_Condition_df['AgeGender'],
	    columns = Us_Condition_df['Condition.code.coding[0].code']
	)

	AgeGender_Condition_cross_full = add_total_and_pct(AgeGender_Condition_cross)
	AgeGender_Condition_cross_full.to_csv(target_folder+"\\AgeGender_Condition_cross_full.csv",index=True,encoding='utf-8-sig')
	print(f"[OK] AgeGender_Condition_cross_full 計算完成")

	# --------------------------------------------------------------------- all of us MedicationRequest
	# 處理 MedicationRequest(subject字串處理->去除空藥物值->去除重複用藥(歸出實際人數))
	MedicationRequest_df_us = MedicationRequest_df[['MedicationRequest.resourceType','MedicationRequest.id','MedicationRequest.medicationCodeableConcept.coding[0].code','MedicationRequest.subject.reference']].copy()
	MedicationRequest_df_us['MedicationRequest.subject.reference2'] = MedicationRequest_df_us['MedicationRequest.subject.reference'].str.replace('Patient/', '', regex=False)
	MedicationRequest_df_us = MedicationRequest_df_us[MedicationRequest_df_us['MedicationRequest.medicationCodeableConcept.coding[0].code'].notna() & (MedicationRequest_df_us['MedicationRequest.medicationCodeableConcept.coding[0].code'] != '')]
	MedicationRequest_df_us = MedicationRequest_df_us.drop_duplicates(subset=['MedicationRequest.subject.reference2', 'MedicationRequest.medicationCodeableConcept.coding[0].code'],keep='first')

	# 處理 Patient(get當前年->算出當前年紀->算出死亡年紀->比對得出取用年紀->年齡區間分組)
	current_year = datetime.now().year
	Patient_df_us = Patient_df[['Patient.resourceType','Patient.id','Patient.gender','Patient.birthDate','Patient.deceasedDateTime']].copy()
	Patient_df_us["Patient.birthDate"] = pd.to_datetime(Patient_df_us["Patient.birthDate"], errors="coerce")
	Patient_df_us["Patient.deceasedDateTime"] = pd.to_datetime(Patient_df_us["Patient.deceasedDateTime"], errors="coerce")
	Patient_df_us["Current_Age"] = current_year - Patient_df_us["Patient.birthDate"].dt.year
	Patient_df_us["Death_Age"] = Patient_df_us["Patient.deceasedDateTime"].dt.year - Patient_df_us["Patient.birthDate"].dt.year
	Patient_df_us["Age"] = Patient_df_us[["Current_Age", "Death_Age"]].min(axis=1)
	bins = [-1, 17, 29, 39, 49, 59, 69, 79, 89, float("inf")]
	labels = ["<18", "18-29", "30-39", "40-49", "50-59", "60-69", "70-79", "80-89", "89+"]
	Patient_df_us["Age_Group"] = pd.cut(Patient_df_us["Age"], bins=bins, labels=labels)

	# join
	Us_MedicationRequest_df = pd.merge(MedicationRequest_df_us, Patient_df_us, how='left', left_on='MedicationRequest.subject.reference2', right_on='Patient.id')
	Us_MedicationRequest_df['AgeGender'] = Us_MedicationRequest_df['Patient.gender'].astype(str) +"_"+ Us_MedicationRequest_df['Age_Group'].astype(str)
	Us_MedicationRequest_df

	# Crosstab
	AgeGender_MedicationRequest_cross = pd.crosstab(
	    index = Us_MedicationRequest_df['AgeGender'],
	    columns = Us_MedicationRequest_df['MedicationRequest.medicationCodeableConcept.coding[0].code']
	)

	AgeGender_MedicationRequest_cross_full = add_total_and_pct(AgeGender_MedicationRequest_cross)
	AgeGender_MedicationRequest_cross_full.to_csv(target_folder+"\\AgeGender_MedicationRequest_cross_full.csv",index=True,encoding='utf-8-sig')
	print(f"[OK] AgeGender_MedicationRequest_cross_full 計算完成")
	
	# --------------------------------------------------------------------- all of us Procedure
	# 處理 Procedure
	Procedure_df_us = Procedure_df[['Procedure.resourceType','Procedure.subject.reference','Procedure.code.coding[0].display','Procedure.code.coding[0].code']].copy()
	Procedure_df_us = Procedure_df_us[Procedure_df_us['Procedure.code.coding[0].display'] == "醫令代碼"]
	Procedure_df_us['Procedure_df.subject.reference2'] = Procedure_df_us['Procedure.subject.reference'].str.replace('Patient/', '', regex=False)
	Procedure_df_us = Procedure_df_us[Procedure_df_us['Procedure.code.coding[0].code'].notna() & (Procedure_df_us['Procedure.code.coding[0].code'] != '')]
	Procedure_df_us = Procedure_df_us.drop_duplicates(subset=['Procedure_df.subject.reference2', 'Procedure.code.coding[0].code'],keep='first')
	Procedure_df_us

	# 處理 Patient(get當前年->算出當前年紀->算出死亡年紀->比對得出取用年紀->年齡區間分組)
	current_year = datetime.now().year
	Patient_df_us = Patient_df[['Patient.resourceType','Patient.id','Patient.gender','Patient.birthDate','Patient.deceasedDateTime']].copy()
	Patient_df_us["Patient.birthDate"] = pd.to_datetime(Patient_df_us["Patient.birthDate"], errors="coerce")
	Patient_df_us["Patient.deceasedDateTime"] = pd.to_datetime(Patient_df_us["Patient.deceasedDateTime"], errors="coerce")
	Patient_df_us["Current_Age"] = current_year - Patient_df_us["Patient.birthDate"].dt.year
	Patient_df_us["Death_Age"] = Patient_df_us["Patient.deceasedDateTime"].dt.year - Patient_df_us["Patient.birthDate"].dt.year
	Patient_df_us["Age"] = Patient_df_us[["Current_Age", "Death_Age"]].min(axis=1)
	bins = [-1, 17, 29, 39, 49, 59, 69, 79, 89, float("inf")]
	labels = ["<18", "18-29", "30-39", "40-49", "50-59", "60-69", "70-79", "80-89", "89+"]
	Patient_df_us["Age_Group"] = pd.cut(Patient_df_us["Age"], bins=bins, labels=labels)

	# join
	Us_Procedure_df = pd.merge(Procedure_df_us, Patient_df_us, how='left', left_on='Procedure_df.subject.reference2', right_on='Patient.id')
	Us_Procedure_df['AgeGender'] = Us_Procedure_df['Patient.gender'].astype(str) +"_"+ Us_Procedure_df['Age_Group'].astype(str)
	Us_Procedure_df

	# Crosstab
	AgeGender_Procedure_cross = pd.crosstab(
	    index = Us_Procedure_df['AgeGender'],
	    columns = Us_Procedure_df['Procedure.code.coding[0].code']
	)

	AgeGender_Procedure_cross_full = add_total_and_pct(AgeGender_Procedure_cross)
	AgeGender_Procedure_cross_full.to_csv(target_folder+"\\AgeGender_Procedure_cross_full.csv",index=True,encoding='utf-8-sig')
	print(f"[OK] AgeGender_Procedure_cross_full 計算完成")

	# --------------------------------------------------------------------- all of us Observation
	# 處理 Observation
	Observation_df_us = Observation_df[['Observation.resourceType','Observation.subject.reference','Observation.code.coding[0].display','Observation.code.coding[0].code']].copy()
	Observation_df_us = Observation_df_us[Observation_df_us['Observation.code.coding[0].display'] == "檢驗項目名稱"]
	Observation_df_us['Observation.subject.reference2'] = Observation_df_us['Observation.subject.reference'].str.replace('Patient/', '', regex=False)
	Observation_df_us = Observation_df_us[Observation_df_us['Observation.code.coding[0].code'].notna() & (Observation_df_us['Observation.code.coding[0].code'] != '')]
	Observation_df_us = Observation_df_us.drop_duplicates(subset=['Observation.subject.reference2', 'Observation.code.coding[0].code'],keep='first')
	Observation_df_us

	# 處理 Patient(get當前年->算出當前年紀->算出死亡年紀->比對得出取用年紀->年齡區間分組)
	current_year = datetime.now().year
	Patient_df_us = Patient_df[['Patient.resourceType','Patient.id','Patient.gender','Patient.birthDate','Patient.deceasedDateTime']].copy()
	Patient_df_us["Patient.birthDate"] = pd.to_datetime(Patient_df_us["Patient.birthDate"], errors="coerce")
	Patient_df_us["Patient.deceasedDateTime"] = pd.to_datetime(Patient_df_us["Patient.deceasedDateTime"], errors="coerce")
	Patient_df_us["Current_Age"] = current_year - Patient_df_us["Patient.birthDate"].dt.year
	Patient_df_us["Death_Age"] = Patient_df_us["Patient.deceasedDateTime"].dt.year - Patient_df_us["Patient.birthDate"].dt.year
	Patient_df_us["Age"] = Patient_df_us[["Current_Age", "Death_Age"]].min(axis=1)
	bins = [-1, 17, 29, 39, 49, 59, 69, 79, 89, float("inf")]
	labels = ["<18", "18-29", "30-39", "40-49", "50-59", "60-69", "70-79", "80-89", "89+"]
	Patient_df_us["Age_Group"] = pd.cut(Patient_df_us["Age"], bins=bins, labels=labels)

	# join
	Observation_df_us = pd.merge(Observation_df_us, Patient_df_us, how='left', left_on='Observation.subject.reference2', right_on='Patient.id')
	Observation_df_us['AgeGender'] = Observation_df_us['Patient.gender'].astype(str) +"_"+ Observation_df_us['Age_Group'].astype(str)
	Observation_df_us

	# Crosstab
	AgeGender_Observation_cross = pd.crosstab(
	    index = Observation_df_us['AgeGender'],
	    columns = Observation_df_us['Observation.code.coding[0].code']
	)

	AgeGender_Observation_cross_full = add_total_and_pct(AgeGender_Observation_cross)
	AgeGender_Observation_cross_full.to_csv(target_folder+"\\AgeGender_Observation_cross_full.csv",index=True,encoding='utf-8-sig')
	print(f"[OK] AgeGender_Observation_cross_full 計算完成")

	# --------------------------------------------------------------------- single Patient(basic_stats)
	Patient_sig = Patient_df[['Patient.resourceType','Patient.id','Patient.gender','Patient.birthDate','Patient.deceasedDateTime']].copy()

	# 確保出生日期轉成 datetime
	Patient_df["Patient.birthDate"] = pd.to_datetime(Patient_df["Patient.birthDate"], errors="coerce")

	# 總病人數
	total_patients = len(Patient_df)

	# 性別比例
	gender_counts = Patient_df["Patient.gender"].value_counts(normalize=True) * 100
	male_ratio = f"{gender_counts.get('male', 0):.1f}%"
	female_ratio = f"{gender_counts.get('female', 0):.1f}%"

	# 出生年份
	birth_years = Patient_df["Patient.birthDate"].dt.year.dropna()
	min_year = int(birth_years.min())
	max_year = int(birth_years.max())
	median_year = int(birth_years.median())
	mean_year = round(birth_years.mean(), 0)

	# 建立統計表
	basic_stats = pd.DataFrame({
	    "指標": [
	        "總病人數",
	        "男性比例",
	        "女性比例",
	        "出生年份最小值",
	        "出生年份最大值",
	        "出生年份中位數",
	        "出生年份平均值",
	    ],
	    "數值": [
	        total_patients,
	        male_ratio,
	        female_ratio,
	        min_year,
	        max_year,
	        median_year,
	        mean_year,
	    ]
	})

	basic_stats.to_csv(target_folder+"\\basic_stats.csv",index=False,encoding='utf-8-sig')
	print(f"[OK] basic_stats 計算完成")

	# --------------------------------------------------------------------- single Patient(age_gender_cross)
	current_year = datetime.now().year
	Patient_sig = Patient_df[['Patient.resourceType','Patient.id','Patient.gender','Patient.birthDate','Patient.deceasedDateTime']].copy()

	Patient_sig["Patient.birthDate"] = pd.to_datetime(Patient_sig["Patient.birthDate"], errors="coerce")
	Patient_sig["Patient.deceasedDateTime"] = pd.to_datetime(Patient_sig["Patient.deceasedDateTime"], errors="coerce")
	Patient_sig["Current_Age"] = current_year - Patient_sig["Patient.birthDate"].dt.year
	Patient_sig["Death_Age"] = Patient_sig["Patient.deceasedDateTime"].dt.year - Patient_sig["Patient.birthDate"].dt.year
	Patient_sig["Age"] = Patient_sig[["Current_Age", "Death_Age"]].min(axis=1)
	bins = [-1, 17, 29, 39, 49, 59, 69, 79, 89, float("inf")]
	labels = ["<18", "18-29", "30-39", "40-49", "50-59", "60-69", "70-79", "80-89", "89+"]
	Patient_sig["Age_Group"] = pd.cut(Patient_sig["Age"], bins=bins, labels=labels)

	age_gender_cross = pd.crosstab(Patient_sig["Age_Group"], Patient_sig["Patient.gender"], margins=True)
	age_gender_cross.to_csv(target_folder+"\\age_gender_cross.csv",index=True,encoding='utf-8-sig')
	print(f"[OK] age_gender_cross 計算完成")

	# --------------------------------------------------------------------- single Patient(deceasedDateTime)
	Patient_sig = Patient_df[['Patient.resourceType','Patient.id','Patient.gender','Patient.birthDate','Patient.deceasedDateTime']].copy()

	Patient_sig["Patient.deceasedDateTime"] = pd.to_datetime(Patient_sig["Patient.deceasedDateTime"], errors="coerce").dt.year

	# 死亡人數按年度統計
	death_year_table = Patient_sig.groupby("Patient.deceasedDateTime").size().reset_index(name="當年度死亡人數")

	# 計算總人數
	total_patients = len(Patient_sig)

	# 加上存活人數
	death_year_table["當年度存活人數"] = total_patients - death_year_table["當年度死亡人數"]

	# 改欄位名稱
	death_year_table = death_year_table.rename(columns={"Patient.deceasedDateTime": "年度"})

	death_year_table.to_csv(target_folder+"\\death_year_table.csv",index=False,encoding='utf-8-sig')
	print(f"[OK] death_year_table 計算完成")

	# --------------------------------------------------------------------- single Condition
	Condition_df_sig = Condition_df[['Condition.resourceType','Condition.id','Condition.subject.reference','Condition.encounter.reference','Condition.code.coding[0].code','Condition.code.coding[0].display']].copy()

	# 統計
	total_records = len(Condition_df_sig)
	unique_patients = Condition_df_sig["Condition.subject.reference"].nunique()
	total_encounters = Condition_df_sig["Condition.encounter.reference"].nunique()
	unique_diagnosis_codes = Condition_df_sig["Condition.code.coding[0].code"].nunique()

	# 建立統計表
	Condition_basic_stats = pd.DataFrame({"指標": ["總診斷紀錄筆數", "涉及病人數", "涉及事件數", "唯一診斷碼數"],"數值": [total_records, unique_patients, total_encounters, unique_diagnosis_codes]})
	Condition_basic_stats.to_csv(target_folder+"\\Condition_basic_stats.csv",index=False,encoding='utf-8-sig')
	print(f"[OK] Condition_basic_stat 計算完成")

	# --------------------------------------------------------------------- single Encounter
	Encounter_df_sig = Encounter_df[['Encounter.resourceType','Encounter.id','Encounter.subject.reference']]

	# 統計
	total_encounters = len(Encounter_df_sig)
	unique_patients = Encounter_df_sig["Encounter.subject.reference"].nunique()

	# 建立統計表
	Encounter_basic_stats = pd.DataFrame({"指標": ["總就診事件紀錄筆數", "病人數"],"數值": [total_encounters, unique_patients]})
	Encounter_basic_stats.to_csv(target_folder+"\\Encounter_basic_stats.csv",index=False,encoding='utf-8-sig')
	print(f"[OK] Encounter_basic_stats 計算完成")

	# --------------------------------------------------------------------- single MedicationRequest
	MedicationRequest_df_sig = MedicationRequest_df[['MedicationRequest.resourceType','MedicationRequest.id','MedicationRequest.encounter.reference','MedicationRequest.subject.reference','MedicationRequest.medicationCodeableConcept.coding[0].code']]

	# 統計
	total_medications = len(MedicationRequest_df_sig)
	unique_patients = MedicationRequest_df_sig["MedicationRequest.subject.reference"].nunique()
	unique_encounters = MedicationRequest_df_sig["MedicationRequest.encounter.reference"].nunique()
	unique_drugs = MedicationRequest_df_sig["MedicationRequest.medicationCodeableConcept.coding[0].code"].nunique()

	# 建立統計表
	MedicationRequest_basic_stats = pd.DataFrame({"指標": ["總用藥紀錄筆數", "涉及病人數", "涉及事件數", "唯一藥物代碼數"],"數值": [total_medications, unique_patients, unique_encounters, unique_drugs]})
	MedicationRequest_basic_stats.to_csv(target_folder+"\\MedicationRequest_basic_stats.csv",index=False,encoding='utf-8-sig')
	print(f"[OK] MedicationRequest_basic_stats 計算完成")

	# --------------------------------------------------------------------- single Procedure
	Procedure_df_sig = Procedure_df[['Procedure.resourceType','Procedure.id','Procedure.encounter.reference','Procedure.subject.reference','Procedure.code.coding[0].display','Procedure.code.coding[0].code']]
	main_treatment_df = Procedure_df_sig[Procedure_df_sig["Procedure.code.coding[0].display"].str.contains("醫令代碼", na=False)]

	# 統計
	total_records = len(Procedure_df_sig)
	unique_patients = Procedure_df_sig["Procedure.subject.reference"].nunique()
	total_encounters = Procedure_df_sig["Procedure.encounter.reference"].nunique()
	unique_diagnosis_codes = main_treatment_df["Procedure.code.coding[0].code"].nunique()

	# 建立統計表
	Procedure_basic_stats = pd.DataFrame({"指標": ["總處置紀錄筆數", "涉及病人數", "涉及事件數", "唯一醫令代碼數"],"數值": [total_records, unique_patients, total_encounters, unique_diagnosis_codes]})
	Procedure_basic_stats.to_csv(target_folder+"\\Procedure_basic_stats.csv",index=False,encoding='utf-8-sig')
	print(f"[OK] Procedure_basic_stats 計算完成")

	# --------------------------------------------------------------------- single Observation
	Observation_df_sig = Observation_df[['Observation.resourceType','Observation.id','Observation.subject.reference','Observation.encounter.reference','Observation.code.coding[0].display','Observation.code.coding[0].code']]
	main_test_df = Observation_df_sig[Observation_df_sig["Observation.code.coding[0].display"].str.contains("檢驗項目名稱", na=False)]

	# 統計
	total_records = len(Observation_df_sig)
	unique_patients = Observation_df_sig["Observation.subject.reference"].nunique()
	total_encounters = Observation_df_sig["Observation.encounter.reference"].nunique()
	unique_diagnosis_codes = main_test_df["Observation.code.coding[0].code"].nunique()

	# 建立統計表
	Observation_basic_stats = pd.DataFrame({"指標": ["總觀察值紀錄筆數", "涉及病人數", "涉及事件數", "唯一檢驗項目代碼數"],"數值": [total_records, unique_patients, total_encounters, unique_diagnosis_codes]})
	Observation_basic_stats.to_csv(target_folder+"\\Observation_basic_stats.csv",index=False,encoding='utf-8-sig')
	print(f"[OK] Observation_basic_stats 計算完成")

	# --------------------------------------------------------------------- single Organization
	Organization_df_sig = Organization_df[['Organization.resourceType','Organization.id']]
	total_records = len(Organization_df_sig)

	unique_org_ids = Organization_df_sig["Organization.id"].nunique()
	Organization_basic_stats = pd.DataFrame({"指標": ["總機構紀錄筆數", "唯一機構ID數"],"數值": [total_records, unique_org_ids]})
	Organization_basic_stats.to_csv(target_folder+"\\Organization_basic_stats.csv",index=False,encoding='utf-8-sig')
	print(f"[OK] Organization_basic_stats 計算完成")

if __name__ == "__main__":
	Export_data()
	Main_vision_table()
	Main_aggregate_table("D:\\冠文筆電備份\\E\\白板系統\\data_ndjson\\20250912_105440","D:\\冠文筆電備份\\E\\白板系統\\data_ndjson\\test")