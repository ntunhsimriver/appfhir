from flask import Blueprint, render_template, session, redirect, url_for, jsonify

bp = Blueprint("pages", __name__)

@bp.app_context_processor
def inject_user():
    return dict(username=session.get('username'))

@bp.route('/')
def root():
    return redirect(url_for('pages.index_page'))

@bp.route('/index')
def index_page():
    return render_template('index.html', script_path=url_for('static', filename='Content/Scripts/index.js'))

@bp.route('/crossData')
def crossData_page():
    if 'username' not in session:
        return redirect(url_for('auth.login_page'))
    return render_template('crossData.html', script_path=url_for('static', filename='Content/Scripts/crossData.js'))

@bp.route('/nav')
def nav():
    if 'username' not in session:
        return redirect(url_for('auth.login_page'))
    return render_template('nav.html', script_path=url_for('static', filename='Content/Scripts/nav.js'))

@bp.route('/dataUpdate')
def dataUpdate():
    if 'username' not in session:
        return redirect(url_for('auth.login_page'))
    return render_template('dataUpdate.html', script_path=url_for('static', filename='Content/Scripts/dataUpdate.js'))

@bp.route('/timeline')
def timeline():
    if 'username' not in session:
        return redirect(url_for('auth.login_page'))
    return render_template('timeline.html', script_path=url_for('static', filename='Content/Scripts/timeline.js'))

@bp.route('/relativetime')
def relativetime():
    if 'username' not in session:
        return redirect(url_for('auth.login_page'))
    return render_template('relativetime.html', script_path=url_for('static', filename='Content/Scripts/relativetime.js'))

@bp.route('/fhirdata')
def fhirdata():
    if 'username' not in session:
        return redirect(url_for('auth.login_page'))
    return render_template('fhirdata.html', script_path=url_for('static', filename='Content/Scripts/fhirdata.js'))


@bp.route('/tpl-builder')
def tpl_builder():
    if 'username' not in session:
        return redirect(url_for('auth.login_page'))
    return render_template('template_builder.html', script_path=url_for('static', filename='Content/Scripts/template_builder.js'))

@bp.route('/field-selector')
def field_selector():
    if 'username' not in session:
        return redirect(url_for('auth.login_page'))
    return render_template('field_selector.html', script_path=url_for('static', filename='Content/Scripts/field_selector.js'))

@bp.route('/apply-template', endpoint='apply_template_page')
def apply_template_page():
    if 'username' not in session:
        return redirect(url_for('auth.login_page'))
    return render_template('apply_template.html', script_path=url_for('static', filename='Content/Scripts/apply_template.js'))

@bp.route("/history", endpoint="history")
def history():
    if "username" not in session:
        return redirect(url_for('auth.login_page'))
    return render_template('history.html', script_path=url_for('static', filename='Content/Scripts/history.js'))

@bp.route("/fhir/search", endpoint="fhir_search_page")
def fhir_search_page():
    if "username" not in session:
        return redirect(url_for("auth.login_page"))
    return render_template("fhir_search.html", script_path=url_for('static', filename='Content/Scripts/fhir_search.js'))

@bp.route('/ping')
def ping():
    return jsonify({'success': True, 'message': 'ok'})
