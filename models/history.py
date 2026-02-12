# models/history.py
import uuid
from datetime import datetime
from extensions import db

class History(db.Model):
    __tablename__ = "history"

    # ✅ 新增：流水號，自動遞增
    index = db.Column(db.Integer, primary_key=True, autoincrement=True)  # 流水號主鍵
    id = db.Column(db.String(36), unique=True, default=lambda: str(uuid.uuid4()))  # UUID（非主鍵）

    applicant = db.Column(db.String(255))
    project   = db.Column(db.String(255))
    created_at = db.Column(db.DateTime, nullable=False, default=datetime.utcnow)

    # 依你要求：DB 不存檔案路徑
    result_count = db.Column(db.Integer, nullable=True)

    def to_dict(self):
        return {
            "index": self.index,
            "id": self.id,
            "applicant": self.applicant,
            "project": self.project,
            "createdAt": int(self.created_at.timestamp()*1000),
            "resultCount": self.result_count,
        }