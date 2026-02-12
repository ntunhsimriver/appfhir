import mysql.connector
from mysql.connector import pooling, Error
from typing import Optional

_pool: Optional[pooling.MySQLConnectionPool] = None

def init_mysql_pool(host, port, user, password, database, pool_size):
    global _pool
    try:
        _pool = pooling.MySQLConnectionPool(
            pool_name="mysql_pool",
            pool_size=pool_size,
            pool_reset_session=True,
            host=host,
            port=port,
            user=user,
            password=password,
            database=database,
            charset="utf8mb4",
            autocommit=True,
        )
        print("[MySQL] 已建立連線池")
    except Error as e:
        print(f"[MySQL] 無法建立連線池：{e}")
        _pool = None

def get_conn():
    if _pool is None:
        raise RuntimeError("MySQL 連線池未建立")
    return _pool.get_connection()
