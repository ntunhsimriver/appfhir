import os, sys, signal, time
from flask import Flask
from config import BaseConfig
from extensions import db
from blueprints.auth import bp as auth_bp
from blueprints.pages import bp as pages_bp
from blueprints.api_data import bp as api_data_bp
from blueprints.api_w import bp as api_w_bp
from blueprints.fhir import register_fhir
from services.mysql_pool import init_mysql_pool
from models.history import History   # 確保 Model 有被匯入
from blueprints.history import bp as history_bp
from flask import send_from_directory


def create_app():
    app = Flask(__name__, static_folder='static', template_folder='templates')
    # 新增一個路徑：/data → ./data_ndjson
    app.add_url_rule(
    "/data_ndjson/<path:filename>",
    endpoint="data_files",
    view_func=lambda filename: send_from_directory("data_ndjson", filename))

    app.config.from_object(BaseConfig)
    
    # 確保上傳目錄存在
    os.makedirs(app.config["JSON_UPLOAD_DIR"], exist_ok=True)
    os.makedirs(app.config["JSON_PRESET_DIR"], exist_ok=True)
    os.makedirs(app.config["PROJECT_CONFIG_DIR"], exist_ok=True)
    os.makedirs(app.config["TEMPLATE_DIR"], exist_ok=True)
    os.makedirs(app.config["SELECTION_DIR"], exist_ok=True)
    # 初始化擴充
    db.init_app(app)

    # 初始化 MySQL Pool
    init_mysql_pool(
        app.config["DB_HOST"],
        app.config["DB_PORT"],
        app.config["DB_USER"],
        app.config["DB_PASSWORD"],
        app.config["DB_DATABASE"],
        app.config["DB_POOL_SIZE"],
    )

    # 註冊 Blueprints
    app.register_blueprint(auth_bp)
    app.register_blueprint(pages_bp)
    app.register_blueprint(api_data_bp)
    app.register_blueprint(api_w_bp)
    app.register_blueprint(history_bp)
    register_fhir(app)

    # 建表（建議只在 DEBUG 或 migrations 中執行）
    # with app.app_context():
    #     db.create_all()

    # 優雅關閉
    def handle_sigterm(signal_number, frame):
        print("\U0001F50C 收到 SIGTERM，優雅關閉中...")
        time.sleep(1)
        print("✅ Flask 已正常關閉")
        raise SystemExit(0)
    signal.signal(signal.SIGTERM, handle_sigterm)

    return app

if __name__ == "__main__":
    import os, sys
    from extensions import db  # 確保可用

    def compute_debug():
        argv = " ".join(sys.argv).lower()
        if "--debug" in argv:
            return True
        if os.getenv("FLASK_ENV", "").strip().lower() == "development":
            return True
        if os.getenv("FLASK_DEBUG", "0").strip().lower() in ("1", "true", "yes", "on"):
            return True
        return False

    debug = compute_debug()
    app = create_app()
    app.config["DEBUG"] = debug  # 覆寫 config 裡的預設
    print(f"🚀 Flask 啟動中（debug={debug}）")

    if debug:
        with app.app_context():
            db.create_all()
            print("📦 已自動建立資料表（開發模式）")

    app.run(host=app.config["HOST"], port=app.config["PORT"], debug=debug)

