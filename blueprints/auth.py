from flask import Blueprint, render_template, request, jsonify, session, redirect, url_for
from extensions import db
from models.user import User
from werkzeug.security import generate_password_hash

bp = Blueprint("auth", __name__)

@bp.route('/login')
def login_page():
    if 'username' in session:
        return redirect(url_for('pages.index_page'))
    return render_template('login.html')

@bp.route('/logout')
def logout():
    session.pop('username', None)
    return redirect(url_for('auth.login_page'))

@bp.route('/register', methods=['POST'])
def register():
    data = request.get_json()
    username = data.get('username')
    password = data.get('password')

    if User.query.filter_by(username=username).first():
        return jsonify({'success': False, 'message': '帳號已存在'})

    hashed_password = generate_password_hash(password)
    new_user = User(username=username, password_hash=hashed_password)
    db.session.add(new_user)
    db.session.commit()

    print(f"[REGISTER] 建立新帳號：{username}")
    return jsonify({'success': True, 'message': '註冊成功'})

@bp.route('/api/login', methods=['POST'])
def api_login():
    data = request.get_json()
    username = data.get('username')
    password = data.get('password')
    user = User.query.filter_by(username=username).first()

    if user and user.check_password(password):
        session['username'] = username
        print(f"[LOGIN] 成功登入：{username}")
        return jsonify({'success': True, 'redirect': '/index'})
    else:
        print(f"[LOGIN] 登入失敗：{username}")
        return jsonify({'success': False, 'message': '帳號或密碼錯誤'})
