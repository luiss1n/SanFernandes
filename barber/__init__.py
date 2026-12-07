import os
import json
import secrets
from datetime import datetime, time, timedelta, timezone
from pathlib import Path

import click
from flask import Flask, g, jsonify, render_template, request, session
from sqlalchemy import create_engine, event, func, select, text
from sqlalchemy.orm import Session
from werkzeug.security import check_password_hash, generate_password_hash

from . import auth
from .dashboard import build_dashboard
from .models import (Admin, Appointment, AuditEvent, Base, Block, ChangeRequest,
                     Customer, LoginAttempt, LunchOverride, Notification, Payment,
                     Service, seed)
from .scheduling import (ACTIVE, TZ, RuleError, audit, availability, change, integer,
                         local, maintenance, name, notify, paid, parse_start,
                         phone, reserve, serialize, snapshot, utc)


def lock_database(db):
    if db.bind.dialect.name == 'sqlite':
        db.execute(text('BEGIN IMMEDIATE'))
    else:
        db.execute(text('SELECT pg_advisory_xact_lock(724193)'))


def initialize_database(engine):
    with Session(engine) as db:
        lock_database(db)
        Base.metadata.create_all(db.connection())
        seed(db)
        db.commit()


def create_app(config=None):
    app = Flask(__name__, instance_relative_config=True)
    Path(app.instance_path).mkdir(exist_ok=True)
    app.config.from_mapping(
        APP_ENV=os.getenv('APP_ENV', 'development'), AUTH_MODE=os.getenv('AUTH_MODE', 'development'),
        SECRET_KEY=os.getenv('SECRET_KEY'), DATABASE_URL=os.getenv('DATABASE_URL', f'sqlite:///{app.instance_path}/barber.db'),
        SUPABASE_URL=os.getenv('SUPABASE_URL', ''), SUPABASE_ANON_KEY=os.getenv('SUPABASE_ANON_KEY', ''),
        BARBER_PHONE=os.getenv('BARBER_PHONE', ''), MAX_CONTENT_LENGTH=16384,
        SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE='Lax',
        PERMANENT_SESSION_LIFETIME=timedelta(days=30),
    )
    app.config.update(config or {})
    if app.config['APP_ENV'] == 'production':
        if app.config['AUTH_MODE'] != 'supabase' or not app.config['SECRET_KEY']:
            raise RuntimeError('Produção exige Supabase Auth e SECRET_KEY próprios; simulação é proibida.')
        app.config['SESSION_COOKIE_SECURE'] = True
    if app.config['AUTH_MODE'] not in ('development', 'supabase'):
        raise RuntimeError('AUTH_MODE deve ser development ou supabase.')
    if app.config['AUTH_MODE'] == 'supabase' and (not app.config['SUPABASE_URL'].startswith('https://') or not app.config['SUPABASE_ANON_KEY']):
        raise RuntimeError('Configure SUPABASE_URL HTTPS e SUPABASE_ANON_KEY para ativar o acesso por e-mail.')
    if not app.secret_key:
        secret_path = Path(app.instance_path) / 'session-secret'
        if not secret_path.exists():
            fd = os.open(secret_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, 'w') as file:
                file.write(secrets.token_hex(32))
        app.secret_key = secret_path.read_text().strip()
    url = app.config['DATABASE_URL']
    if url.startswith('postgres://'):
        url = url.replace('postgres://', 'postgresql+psycopg://', 1)
    elif url.startswith('postgresql://'):
        url = url.replace('postgresql://', 'postgresql+psycopg://', 1)
    options = {'connect_args': {'timeout': 30, 'check_same_thread': False}} if url.startswith('sqlite') else {}
    engine = create_engine(url, **options)
    if engine.dialect.name == 'sqlite':
        @event.listens_for(engine, 'connect')
        def sqlite_pragmas(connection, _):
            connection.execute('PRAGMA foreign_keys=ON')
    initialize_database(engine)
    with Session(engine) as db:
        if app.testing and app.config.get('ADMIN_PASSWORD'):
            db.add(Admin(password_hash=generate_password_hash(app.config['ADMIN_PASSWORD'])))
        db.commit()
    app.extensions['engine'] = engine

    def now():
        return utc(app.config.get('CLOCK', lambda: datetime.now(timezone.utc))())

    def data():
        result = request.get_json(silent=True)
        if not isinstance(result, dict):
            raise RuleError('Envie os dados do formulário corretamente.', 400)
        return result

    def actor():
        return 'admin' if session.get('admin') else f'customer:{session.get("customer_id")}'

    def admin_required():
        if not session.get('admin'):
            raise RuleError('Entre como barbeiro para continuar.', 401)

    def customer_required():
        customer = g.db.get(Customer, session.get('customer_id')) if session.get('customer_id') else None
        if not customer:
            raise RuleError('Confirme seu e-mail para continuar.', 401)
        return customer

    def appointment(ident, admin=False):
        if admin:
            admin_required()
        customer = None if admin else customer_required()
        item = g.db.get(Appointment, ident)
        if not item or (customer and item.customer_id != customer.id):
            raise RuleError('Agendamento não encontrado.', 404)
        return item

    @app.before_request
    def prepare():
        if not request.path.startswith('/api/'):
            return
        g.db = Session(engine)
        lock_database(g.db)
        session.setdefault('csrf', secrets.token_urlsafe(32))
        if request.method not in ('GET', 'HEAD', 'OPTIONS'):
            if not secrets.compare_digest(request.headers.get('X-CSRF-Token', ''), session['csrf']):
                raise RuleError('Sua sessão mudou. Atualize a página e tente novamente.', 403)

    @app.after_request
    def finish(response):
        if hasattr(g, 'db'):
            if response.status_code < 400:
                g.db.commit()
            else:
                g.db.rollback()
            response.headers['Cache-Control'] = 'no-store'
        response.headers['X-Content-Type-Options'] = 'nosniff'
        response.headers['Referrer-Policy'] = 'same-origin'
        response.headers['Content-Security-Policy'] = "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
        if app.config['APP_ENV'] == 'production':
            response.headers['Strict-Transport-Security'] = 'max-age=31536000'
        return response

    @app.teardown_request
    def close(_):
        if hasattr(g, 'db'):
            g.db.close()

    @app.errorhandler(RuleError)
    def rule_error(error):
        return jsonify(error=error.message), error.status

    @app.get('/')
    @app.get('/admin')
    def home():
        return render_template('index.html', admin=request.path == '/admin', development=app.config['AUTH_MODE'] == 'development')

    @app.get('/api/session')
    def get_session():
        customer = g.db.get(Customer, session.get('customer_id')) if session.get('customer_id') else None
        return jsonify(csrf=session['csrf'], admin=bool(session.get('admin')),
            customer={'id': customer.id, 'name': customer.name, 'email': customer.email,
                      'phone': customer.phone, 'price_notices': customer.price_notices} if customer else None,
            auth_mode=app.config['AUTH_MODE'], barber_phone=app.config['BARBER_PHONE'], today=local(now()).date().isoformat())

    @app.get('/api/services')
    def services():
        return jsonify(services=[{'id': s.id, 'name': s.name, 'price_cents': s.price_cents,
            'reserved_minutes': s.reserved_minutes, 'expected_minutes': s.expected_minutes,
            'consultation': s.consultation} for s in g.db.scalars(select(Service).where(Service.active.is_(True)).order_by(Service.id))])

    @app.post('/api/auth/request')
    def request_login():
        return jsonify(auth.request_code(g.db, data().get('email'), now()))

    @app.post('/api/auth/verify')
    def verify_login():
        body = data()
        email, auth_id = auth.verify_code(g.db, body.get('email'), body.get('code'), now())
        customer = g.db.scalar(select(Customer).where(Customer.email == email))
        if not customer:
            customer = Customer(email=email, auth_id=auth_id, name=name(body.get('name')), phone=phone(body.get('phone')))
            g.db.add(customer)
            g.db.flush()
        session.clear()
        session.update(customer_id=customer.id, csrf=secrets.token_urlsafe(32))
        session.permanent = True
        return jsonify(message='E-mail confirmado. Você já pode reservar.')

    @app.post('/api/logout')
    def logout():
        session.clear()
        return jsonify(message='Você saiu da conta.')

    @app.post('/api/admin/login')
    def admin_login():
        password = data().get('password', '')
        ip = request.remote_addr or 'unknown'
        attempts = g.db.scalar(select(func.count()).select_from(LoginAttempt).where(LoginAttempt.ip == ip, LoginAttempt.created_at > now() - timedelta(minutes=15)))
        if attempts >= 10:
            raise RuleError('Muitas tentativas. Aguarde 15 minutos para tentar novamente.', 429)
        admin = g.db.scalar(select(Admin).order_by(Admin.id))
        if not isinstance(password, str) or len(password) > 200 or not admin or not check_password_hash(admin.password_hash, password):
            g.db.add(LoginAttempt(ip=ip, created_at=now()))
            g.db.commit()
            raise RuleError('Senha inválida. Confira e tente novamente.', 401)
        session.clear()
        session.update(admin=True, csrf=secrets.token_urlsafe(32))
        session.permanent = True
        return jsonify(message='Acesso do barbeiro liberado.')

    @app.get('/api/availability')
    def slots():
        try:
            service_id = int(request.args.get('service_id', ''))
        except ValueError:
            raise RuleError('Escolha um serviço.', 400)
        return jsonify(slots=availability(g.db, request.args.get('date'), service_id, now()))

    @app.post('/api/appointments')
    def book():
        customer = customer_required()
        maintenance(g.db, now())
        item = reserve(g.db, data(), now(), customer)
        return jsonify(appointment=serialize(g.db, item)), 201

    @app.get('/api/me/appointments')
    def my_appointments():
        customer = customer_required()
        maintenance(g.db, now())
        items = g.db.scalars(select(Appointment).where(Appointment.customer_id == customer.id).order_by(Appointment.start)).all()
        return jsonify(appointments=[serialize(g.db, a) for a in items], notifications=[
            {'id': n.id, 'message': n.message, 'kind': n.kind, 'delivery_status': n.delivery_status}
            for n in g.db.scalars(select(Notification).where(Notification.customer_id == customer.id).order_by(Notification.id.desc()).limit(30))])

    @app.post('/api/appointments/<int:ident>')
    def change_appointment(ident):
        item = appointment(ident)
        body = data()
        status = change(g.db, item, body.get('action'), body.get('start'), now(), actor())
        return jsonify(appointment=serialize(g.db, item), message='Pedido enviado ao barbeiro.' if status == 202 else 'Agendamento atualizado.'), status

    @app.post('/api/me/preferences')
    def preferences():
        customer = customer_required()
        value = data().get('price_notices')
        if not isinstance(value, bool):
            raise RuleError('Informe sua preferência de avisos.', 400)
        customer.price_notices = value
        return jsonify(message='Preferência atualizada.')

    @app.get('/api/admin/agenda')
    def agenda():
        admin_required()
        maintenance(g.db, now())
        try:
            day = datetime.strptime(request.args.get('date', ''), '%Y-%m-%d').date()
        except ValueError:
            raise RuleError('Escolha uma data válida.', 400)
        start = utc(datetime.combine(day, time.min, TZ))
        items = g.db.scalars(select(Appointment).where(Appointment.start >= start, Appointment.start < start + timedelta(days=1)).order_by(Appointment.start)).all()
        blocks = g.db.scalars(select(Block).where(Block.start < start + timedelta(days=1), Block.end > start)).all()
        notifications = g.db.scalars(select(Notification).order_by(Notification.id.desc()).limit(40)).all()
        return jsonify(appointments=[serialize(g.db, a) for a in items],
            lunch_unlocked=g.db.get(LunchOverride, day.isoformat()) is not None,
            blocks=[{'id': b.id, 'start': local(b.start).isoformat(), 'end': local(b.end).isoformat(), 'reason': b.reason} for b in blocks],
            notifications=[{'id': n.id, 'message': n.message, 'kind': n.kind, 'delivery_status': n.delivery_status} for n in notifications])

    @app.post('/api/admin/appointments')
    def manual_booking():
        admin_required()
        body = data()
        customer = g.db.get(Customer, integer(body['customer_id'], 1)) if body.get('customer_id') else None
        item = reserve(g.db, body, now(), customer, manual=True)
        return jsonify(appointment=serialize(g.db, item)), 201

    @app.post('/api/admin/appointments/<int:ident>')
    def admin_change(ident):
        item = appointment(ident, admin=True)
        before = snapshot(item)
        body = data()
        action = body.get('action')
        if action in ('cancel', 'reschedule'):
            change(g.db, item, action, body.get('start'), now(), 'admin', admin=True)
        elif action in ('approve', 'refuse', 'complete', 'no_show'):
            if action in ('approve', 'refuse') and item.status != 'pending':
                raise RuleError('Essa reserva não está aguardando aprovação.')
            if action in ('complete', 'no_show') and item.status not in ACTIVE:
                raise RuleError('Esse atendimento não está ativo.')
            item.status = {'approve': 'confirmed', 'refuse': 'cancelled', 'complete': 'completed', 'no_show': 'no_show'}[action]
            item.revision += 1
            notify(g.db, now(), action, f'Atendimento de {item.attendee}: {item.status}.', item)
            audit(g.db, now(), 'admin', action, f'appointment:{item.id}', before=before, after=snapshot(item))
        elif action == 'delay':
            item.delay_minutes = integer(body.get('minutes'), 0, 240)
            item.revision += 1
            notify(g.db, now(), 'delay', f'Possível atraso no atendimento de {item.attendee}. Consulte a agenda.', item)
            audit(g.db, now(), 'admin', 'delay', f'appointment:{item.id}', before=before, after=snapshot(item))
        elif action == 'price':
            item.price_cents = integer(body.get('price_cents'))
            audit(g.db, now(), 'admin', 'appointment_price', f'appointment:{item.id}', before=before, after=snapshot(item))
        else:
            raise RuleError('Ação inválida.', 400)
        return jsonify(appointment=serialize(g.db, item))

    @app.get('/api/admin/appointments/<int:ident>/history')
    def appointment_history(ident):
        appointment(ident, admin=True)
        events = g.db.scalars(select(AuditEvent).where(AuditEvent.entity == f'appointment:{ident}').order_by(AuditEvent.id)).all()
        return jsonify(events=[{'id': e.id, 'action': e.action, 'actor': e.actor,
            'created_at': local(e.created_at).isoformat(), 'details': json.loads(e.details)} for e in events])

    @app.get('/api/admin/requests')
    def requests_list():
        admin_required()
        rows = g.db.scalars(select(ChangeRequest).where(ChangeRequest.status == 'pending').order_by(ChangeRequest.id)).all()
        return jsonify(requests=[{'id': r.id, 'action': r.action, 'new_start': local(r.new_start).isoformat() if r.new_start else None,
            'appointment': serialize(g.db, g.db.get(Appointment, r.appointment_id))} for r in rows])

    @app.post('/api/admin/requests/<int:ident>')
    def decide_request(ident):
        admin_required()
        item = g.db.get(ChangeRequest, ident)
        approve = data().get('approve')
        if not isinstance(approve, bool):
            raise RuleError('Informe a decisão para o pedido.', 400)
        if not item or item.status != 'pending':
            raise RuleError('Pedido não encontrado ou já resolvido.', 404)
        booking = g.db.get(Appointment, item.appointment_id)
        if approve:
            if item.appointment_revision != booking.revision:
                raise RuleError('O atendimento mudou depois desse pedido. Recuse o pedido antigo e revise a situação atual.')
            change(g.db, booking, item.action, local(item.new_start).isoformat() if item.new_start else None, now(), 'admin', admin=True)
        item.status = 'approved' if approve else 'refused'
        notify(g.db, now(), 'request_decision', f'Pedido de alteração de {booking.attendee}: {"aprovado" if approve else "recusado"}.', booking, key=f'request_decision:{item.id}')
        audit(g.db, now(), 'admin', 'decide_request', item.id)
        return jsonify(message='Pedido resolvido.')

    @app.post('/api/admin/appointments/<int:ident>/payments')
    def record_payment(ident):
        item = appointment(ident, admin=True)
        body = data()
        amount = integer(body.get('amount'), -10000000)
        method = body.get('method')
        reason = body.get('reason', '')
        request_key = body.get('request_key')
        if not isinstance(request_key, str) or not 8 <= len(request_key) <= 100:
            raise RuleError('Atualize o formulário para registrar esse pagamento com segurança.', 400)
        existing = g.db.scalar(select(Payment).where(Payment.request_key == request_key))
        if existing:
            if (existing.appointment_id, existing.amount, existing.method, existing.reason) != (item.id, amount, method, reason.strip() if isinstance(reason, str) else reason):
                raise RuleError('Essa identificação já foi usada em outro movimento. Abra um novo formulário.')
            return jsonify(message='Esse movimento já estava registrado.', paid_cents=paid(g.db, item.id))
        if not amount or method not in ('cash', 'card', 'pix') or not isinstance(reason, str) or len(reason) > 200:
            raise RuleError('Informe valor, forma e motivo válidos.', 400)
        if amount < 0 and (not reason.strip() or paid(g.db, item.id) + amount < 0):
            raise RuleError('Informe o motivo e limite a devolução ao valor recebido.')
        payment = Payment(appointment_id=item.id, request_key=request_key, amount=amount, method=method, reason=reason.strip(), received_at=now())
        g.db.add(payment)
        audit(g.db, now(), 'admin', 'payment', f'appointment:{item.id}', after={'amount': amount, 'method': method, 'request_key': request_key})
        return jsonify(message='Movimento financeiro registrado.', paid_cents=paid(g.db, item.id)), 201

    @app.get('/api/admin/summary')
    def summary():
        admin_required()
        conditions = []
        if request.args.get('from'):
            conditions.append(Payment.received_at >= parse_start(request.args['from']))
        if request.args.get('to'):
            conditions.append(Payment.received_at < parse_start(request.args['to']))
        received = g.db.scalar(select(func.coalesce(func.sum(Payment.amount), 0)).where(*conditions))
        future = g.db.scalar(select(func.coalesce(func.sum(Appointment.price_cents), 0)).where(Appointment.status.in_(ACTIVE), Appointment.start > now()))
        return jsonify(received_cents=received, future_cents=future)

    @app.get('/api/admin/dashboard')
    def dashboard():
        admin_required()
        return jsonify(build_dashboard(g.db, now(), request.args.get('from'), request.args.get('to')))

    @app.post('/api/admin/blocks')
    def add_block():
        admin_required()
        body = data()
        start, end = parse_start(body.get('start')), parse_start(body.get('end'))
        reason = name(body.get('reason'))
        if end <= start:
            raise RuleError('O fim do bloqueio deve ser depois do início.', 400)
        if g.db.scalar(select(Appointment.id).where(Appointment.status.in_(ACTIVE), Appointment.start < end, Appointment.end > start)):
            raise RuleError('Resolva os agendamentos desse período antes de bloquear.')
        block = Block(start=start, end=end, reason=reason)
        g.db.add(block)
        g.db.flush()
        audit(g.db, now(), 'admin', 'block', block.id)
        return jsonify(id=block.id), 201

    @app.post('/api/admin/blocks/<int:ident>/remove')
    def remove_block(ident):
        admin_required()
        block = g.db.get(Block, ident)
        if not block:
            raise RuleError('Bloqueio não encontrado.', 404)
        g.db.delete(block)
        audit(g.db, now(), 'admin', 'unblock', ident)
        return jsonify(message='Horário liberado.')

    @app.post('/api/admin/lunch')
    def lunch():
        admin_required()
        body = data()
        try:
            day = datetime.strptime(body.get('date', ''), '%Y-%m-%d').date().isoformat()
        except (ValueError, TypeError):
            raise RuleError('Escolha uma data válida.', 400)
        override = g.db.get(LunchOverride, day)
        if body.get('unlocked') is True and not override:
            g.db.add(LunchOverride(date=day))
        elif body.get('unlocked') is False and override:
            start = parse_start(f'{day}T11:30:00-03:00')
            if g.db.scalar(select(Appointment.id).where(Appointment.start == start, Appointment.status.in_(ACTIVE))):
                raise RuleError('Resolva o agendamento das 11h30 antes de bloquear novamente.')
            g.db.delete(override)
        audit(g.db, now(), 'admin', 'lunch_override', day)
        return jsonify(message='Horário de almoço atualizado.')

    @app.post('/api/admin/services/<int:ident>')
    def service_update(ident):
        admin_required()
        service = g.db.get(Service, ident)
        if not service or service.consultation:
            raise RuleError('Serviço não encontrado ou sujeito a consulta.', 404)
        body = data()
        old_price = service.price_cents
        service.price_cents = integer(body.get('price_cents'))
        service.reserved_minutes = integer(body.get('reserved_minutes'), 5, 480)
        service.expected_minutes = integer(body.get('expected_minutes'), 5, 480)
        audit(g.db, now(), 'admin', 'service_update', ident)
        g.db.flush()
        if old_price != service.price_cents:
            for customer in g.db.scalars(select(Customer).where(Customer.price_notices.is_(True), Customer.email.is_not(None))).all():
                notify(g.db, now(), 'price_notice', f'O preço de {service.name} foi atualizado. Reservas já feitas mantêm o valor combinado.',
                       customer_id=customer.id, key=f'price:{ident}:{secrets.token_hex(8)}:{customer.id}')
        return jsonify(message='Serviço atualizado. Agendamentos existentes mantêm o preço e a duração.')

    @app.get('/api/admin/customers')
    def customers():
        admin_required()
        rows = g.db.scalars(select(Customer).order_by(Customer.name)).all()
        return jsonify(customers=[{'id': c.id, 'name': c.name, 'phone': c.phone, 'email': c.email, 'blocked': c.blocked} for c in rows])

    @app.post('/api/admin/customers/<int:ident>')
    def customer_update(ident):
        admin_required()
        customer = g.db.get(Customer, ident)
        if not customer:
            raise RuleError('Cliente não encontrado.', 404)
        body = data()
        if not isinstance(body.get('blocked'), bool):
            raise RuleError('Informe se o cliente deve ser bloqueado.', 400)
        customer.blocked = body['blocked']
        audit(g.db, now(), 'admin', 'customer_block', ident)
        return jsonify(message='Cadastro atualizado. Reservas existentes foram mantidas.')

    @app.post('/api/admin/customers/<int:ident>/phone/request')
    def phone_request(ident):
        admin_required()
        customer = g.db.get(Customer, ident)
        if not customer or not customer.email:
            raise RuleError('É necessário um e-mail confirmado para essa recuperação.', 409)
        number = phone(data().get('phone'))
        result = auth.request_code(g.db, customer.email, now(), purpose=f'phone:{ident}:{number}')
        audit(g.db, now(), 'admin', 'phone_change_request', ident)
        return jsonify(result)

    @app.post('/api/admin/customers/<int:ident>/phone/verify')
    def phone_verify(ident):
        admin_required()
        customer = g.db.get(Customer, ident)
        if not customer or not customer.email:
            raise RuleError('Cliente com e-mail confirmado não encontrado.', 404)
        body = data()
        number = phone(body.get('phone'))
        auth.verify_code(g.db, customer.email, body.get('code'), now(), purpose=f'phone:{ident}:{number}')
        old = customer.phone
        if old != number:
            future = g.db.scalars(select(Appointment).where(Appointment.customer_id == ident, Appointment.status.in_(ACTIVE), Appointment.start > now())).all()
            customer.phone = number
            for item in future:
                item.phone = number
            audit(g.db, now(), 'admin', 'phone_change', ident)
        return jsonify(message='Telefone atualizado. O código confirmou o e-mail, não a posse do telefone.')

    @app.cli.command('init-db')
    def init_db():
        initialize_database(engine)
        click.echo('Banco inicializado. Registros existentes foram preservados.')

    @app.cli.command('create-admin')
    @click.password_option(confirmation_prompt=True)
    def create_admin(password):
        if len(password) < 12:
            raise click.ClickException('Use uma senha de pelo menos 12 caracteres.')
        with Session(engine) as db:
            lock_database(db)
            admin = db.scalar(select(Admin).order_by(Admin.id))
            if not admin:
                admin = Admin()
                db.add(admin)
            admin.password_hash = generate_password_hash(password)
            db.commit()
        click.echo('Senha do barbeiro configurada.')

    @app.cli.command('maintenance')
    def run_maintenance():
        with Session(engine) as db:
            lock_database(db)
            maintenance(db, now())
            db.commit()
        click.echo('Confirmações e lembretes processados. Envios externos não estão ativos.')

    return app
