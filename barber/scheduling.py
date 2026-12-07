import calendar
import json
import re
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import func, select

from .models import (Appointment, AuditEvent, Block, ChangeRequest, Customer,
                     LunchOverride, Notification, Payment, Service)

TZ = ZoneInfo('America/Sao_Paulo')
ACTIVE = ('confirmed', 'pending')


class RuleError(Exception):
    def __init__(self, message, status=409):
        self.message = message
        self.status = status


def integer(value, minimum=0, maximum=10000000):
    if isinstance(value, bool) or not isinstance(value, int) or not minimum <= value <= maximum:
        raise RuleError('Informe um número inteiro dentro do limite permitido.', 400)
    return value


def name(value):
    if not isinstance(value, str) or not 2 <= len(value.strip()) <= 120:
        raise RuleError('Informe um nome de 2 a 120 caracteres.', 400)
    return value.strip()


def phone(value):
    if not isinstance(value, str) or len(value) > 30:
        raise RuleError('Informe um telefone brasileiro com DDD.', 400)
    digits = re.sub(r'\D', '', value)
    if len(digits) in (10, 11):
        digits = '55' + digits
    if not re.fullmatch(r'55[1-9]\d{9,10}', digits):
        raise RuleError('Informe um telefone brasileiro com DDD.', 400)
    return '+' + digits


def utc(dt):
    return dt.astimezone(timezone.utc).replace(tzinfo=None)


def local(dt):
    return dt.replace(tzinfo=timezone.utc).astimezone(TZ)


def parse_start(value):
    try:
        parsed = datetime.fromisoformat(value)
        if parsed.tzinfo is None:
            raise ValueError()
        return utc(parsed)
    except (ValueError, TypeError):
        raise RuleError('Informe data e horário válidos, com fuso horário.', 400)


def horizon(now):
    d = local(now).date()
    month = d.month + 2
    year = d.year + (month - 1) // 12
    month = (month - 1) % 12 + 1
    return d.replace(year=year, month=month, day=min(d.day, calendar.monthrange(year, month)[1]))


def audit(db, now, actor, action, entity, before=None, after=None):
    db.add(AuditEvent(actor=actor, action=action, entity=str(entity), created_at=now,
                     details=json.dumps({'before': before, 'after': after})))


def snapshot(item):
    return {'start': local(item.start).isoformat(), 'end': local(item.end).isoformat(),
            'status': item.status, 'price_cents': item.price_cents,
            'delay_minutes': item.delay_minutes}


def notify(db, now, kind, message, item=None, key=None, customer_id=None):
    key = key or f'{kind}:{item.id}:{item.revision}'
    if db.scalar(select(Notification.id).where(Notification.event_key == key)):
        return
    db.add(Notification(event_key=key, appointment_id=item.id if item else None,
                        customer_id=customer_id or (item.customer_id if item else None),
                        kind=kind, message=message, created_at=now))
    db.flush()


def paid(db, ident):
    return db.scalar(select(func.coalesce(func.sum(Payment.amount), 0)).where(Payment.appointment_id == ident))


def serialize(db, item):
    pending = db.scalar(select(ChangeRequest.id).where(ChangeRequest.appointment_id == item.id, ChangeRequest.status == 'pending'))
    return {'id': item.id, 'customer_id': item.customer_id, 'attendee': item.attendee,
            'phone': item.phone, 'service_id': item.service_id, 'service_name': item.service_name,
            'start': local(item.start).isoformat(), 'end': local(item.end).isoformat(),
            'expected_minutes': item.expected_minutes, 'delay_minutes': item.delay_minutes,
            'price_cents': item.price_cents, 'paid_cents': paid(db, item.id),
            'status': item.status, 'origin': item.origin, 'change_pending': bool(pending)}


def active_on(db, day):
    low = utc(datetime.combine(day, time.min, TZ))
    high = low + timedelta(days=1)
    return db.scalars(select(Appointment).where(Appointment.start >= low,
                      Appointment.start < high, Appointment.status.in_(ACTIVE))
                      .order_by(Appointment.start)).all()


def warning(db, start, exclude=None):
    predicted_end = None
    for item in active_on(db, local(start).date()):
        if item.id == exclude or item.start >= start:
            continue
        predicted_start = max(item.start, predicted_end) if predicted_end else item.start
        predicted_end = predicted_start + timedelta(minutes=item.expected_minutes + item.delay_minutes)
    return bool(predicted_end and predicted_end > start)


def lunch_exception(a, b):
    early, late = sorted([a, b])
    e, l = local(early), local(late)
    return e.date() == l.date() and e.time() < time(11, 30) and l.time() >= time(13)


def check_slot(db, start, duration, now, manual=False, exclude=None):
    t = local(start)
    if start <= now:
        raise RuleError('Esse horário já passou. Escolha outro horário.')
    if not manual and t.date() > horizon(now):
        raise RuleError('Reservas online estão disponíveis para os próximos dois meses.')
    if t.weekday() == 6 or t.minute not in (0, 30) or t.second or t.microsecond or not time(9) <= t.time() <= time(18, 30):
        raise RuleError('Escolha um horário da grade, de segunda a sábado, das 9h às 18h30.')
    lunch_unlocked = db.get(LunchOverride, t.date().isoformat()) is not None
    if time(11, 30) <= t.time() < time(13) and not (lunch_unlocked and t.time() == time(11, 30)):
        raise RuleError('Esse horário está reservado para o almoço.')
    end = start + timedelta(minutes=duration)
    for item in active_on(db, t.date()):
        if item.id != exclude and item.start < end and item.end > start and not lunch_exception(start, item.start):
            raise RuleError('Esse horário acabou de ser ocupado. Escolha outro horário.')
    if db.scalar(select(Block.id).where(Block.start < end, Block.end > start)):
        raise RuleError('Esse horário está bloqueado pelo barbeiro.')
    return end


def availability(db, day_string, service_id, now):
    try:
        day = datetime.strptime(day_string, '%Y-%m-%d').date()
    except (ValueError, TypeError):
        raise RuleError('Escolha uma data válida.', 400)
    service = db.get(Service, service_id)
    if not service or not service.active:
        raise RuleError('Serviço indisponível.', 404)
    if service.consultation:
        return []
    slots = []
    for i in range(20):
        start = utc(datetime.combine(day, time(9), TZ) + timedelta(minutes=i * 30))
        try:
            check_slot(db, start, service.reserved_minutes, now)
        except RuleError:
            continue
        slots.append({'time': local(start).strftime('%H:%M'), 'start': local(start).isoformat(),
                      'warning': warning(db, start)})
    return slots


def reserve(db, data, now, customer=None, manual=False):
    service = db.get(Service, integer(data.get('service_id'), 1))
    if not service or not service.active:
        raise RuleError('Serviço indisponível.', 404)
    if service.consultation and not manual:
        raise RuleError('Consulte a disponibilidade desse serviço com o barbeiro.')
    if customer and customer.blocked and not manual:
        raise RuleError('Entre em contato com o barbeiro para agendar.', 403)
    number = customer.phone if customer else phone(data.get('phone'))
    attendee = name(data.get('attendee') or data.get('name'))
    start = parse_start(data.get('start'))
    count = db.scalar(select(func.count()).select_from(Appointment).where(
        Appointment.phone == number, Appointment.status.in_(ACTIVE), Appointment.start > now))
    if count >= 2 and not manual:
        raise RuleError('Você já tem dois agendamentos futuros. Cancele ou remarque um deles.')
    duration = integer(data.get('duration'), 15, 480) if service.consultation else service.reserved_minutes
    price = integer(data.get('price_cents')) if service.consultation else service.price_cents
    end = check_slot(db, start, duration, now, manual)
    item = Appointment(customer_id=customer.id if customer else None, phone=number,
        attendee=attendee, service_id=service.id, service_name=service.name,
        start=start, end=end, expected_minutes=duration if service.consultation else service.expected_minutes,
        price_cents=price, origin='manual' if manual else 'online',
        status='pending' if count >= 1 and not manual else 'confirmed', created_at=now, scheduled_at=now)
    db.add(item)
    db.flush()
    notify(db, now, 'booking', f'Nova reserva de {attendee}: {service.name}, {local(start):%d/%m às %H:%M}.', item)
    audit(db, now, 'admin' if manual else f'customer:{customer.id}', 'booking', f'appointment:{item.id}', after=snapshot(item))
    return item


def change(db, item, action, new_start, now, actor, admin=False):
    before = snapshot(item)
    if action not in ('cancel', 'reschedule'):
        raise RuleError('Ação inválida.', 400)
    if item.status == 'cancelled':
        raise RuleError('Esse agendamento já foi cancelado.')
    target = parse_start(new_start) if action == 'reschedule' else None
    if target:
        if not admin:
            others = db.scalar(select(func.count()).select_from(Appointment).where(
                Appointment.phone == item.phone, Appointment.id != item.id,
                Appointment.status.in_(ACTIVE), Appointment.start > now))
            if others >= 2:
                raise RuleError('Você já tem dois agendamentos futuros. Cancele um deles antes de remarcar esse atendimento.')
        check_slot(db, target, int((item.end - item.start).total_seconds() // 60), now, admin, item.id)
    protected = item.status in ('completed', 'no_show') or db.scalar(select(Payment.id).where(Payment.appointment_id == item.id).limit(1)) is not None
    if protected and not admin:
        if db.scalar(select(ChangeRequest.id).where(ChangeRequest.appointment_id == item.id, ChangeRequest.status == 'pending')):
            raise RuleError('Já existe um pedido aguardando o barbeiro.')
        request = ChangeRequest(appointment_id=item.id, appointment_revision=item.revision, action=action, new_start=target, created_at=now)
        db.add(request)
        db.flush()
        notify(db, now, 'change_request', f'{item.attendee} solicitou alteração de um atendimento protegido. Revise o pedido.', item,
               key=f'change_request:{request.id}')
        audit(db, now, actor, 'request_change', f'appointment:{item.id}', before=before)
        return 202
    item.revision += 1
    if action == 'cancel':
        item.status = 'cancelled'
    else:
        duration = item.end - item.start
        returning_from_past = item.start <= now
        item.start, item.end = target, target + duration
        if item.status in ('completed', 'no_show'):
            item.status = 'confirmed'
        if returning_from_past and not admin:
            item.status = 'pending' if others >= 1 else 'confirmed'
        item.delay_minutes = 0
        item.scheduled_at = now
    notify(db, now, action, f'Agendamento de {item.attendee} alterado: {"cancelado" if action == "cancel" else "remarcado"}.', item)
    audit(db, now, actor, action, f'appointment:{item.id}', before=before, after=snapshot(item))
    return 200


def maintenance(db, now):
    for item in db.scalars(select(Appointment).where(Appointment.status == 'pending', Appointment.start <= now)).all():
        item.status = 'confirmed'
        item.revision += 1
        notify(db, now, 'auto_confirm', f'Reserva de {item.attendee} confirmada automaticamente no horário de início.', item)
        audit(db, now, 'system', 'auto_confirm', f'appointment:{item.id}', after=snapshot(item))
    for item in db.scalars(select(Appointment).where(Appointment.status.in_(ACTIVE), Appointment.start > now)).all():
        for hours in (12, 1):
            due = item.start - timedelta(hours=hours)
            # A janela de cinco minutos exige executar maintenance a cada minuto.
            if item.scheduled_at <= due <= now < due + timedelta(minutes=5):
                notify(db, now, f'reminder_{hours}', f'Lembrete: {item.attendee}, atendimento em {hours}h, às {local(item.start):%H:%M}.', item,
                       key=f'reminder:{item.id}:{item.start.isoformat()}:{hours}')
