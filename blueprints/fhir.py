from routes.fhir_api import create_fhir_blueprint
from mylib.fhir_client import FHIRClient
from extensions import db

def register_fhir(app):
    fhir = FHIRClient()  # 從環境變數讀設定
    app.register_blueprint(create_fhir_blueprint(client=fhir, db=db))
