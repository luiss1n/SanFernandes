from collections import Counter
from datetime import datetime, time, timedelta

from sqlalchemy import func, select

from .models import Appointment, Payment
from .scheduling import ACTIVE, TZ, RuleError, local, utc


def build_dashboard(db, now, start_string=None, end_string=None):
    today = local(now).date()
    try:
        start = datetime.strptime(start_string, '%Y-%m-%d').date() if start_string else today.replace(day=1)
        end = datetime.strptime(end_string, '%Y-%m-%d').date() if end_string else today
    except (ValueError, TypeError):
        raise RuleError('Escolha datas válidas para consultar o período.', 400)
    days = (end - start).days + 1
    if not 1 <= days <= 366:
        raise RuleError('Escolha um período de até 366 dias, com o fim depois do início.', 400)
    try:
        low = utc(datetime.combine(start, time.min, TZ))
        high = utc(datetime.combine(end + timedelta(days=1), time.min, TZ))
    except (OverflowError, ValueError):
        raise RuleError('Esse período está fora do intervalo de datas suportado.', 400)
    payments = db.scalars(select(Payment).where(Payment.received_at >= low, Payment.received_at < high)).all()
    daily = {(start + timedelta(days=i)).isoformat(): 0 for i in range(days)}
    methods = {'cash': 0, 'card': 0, 'pix': 0}
    for payment in payments:
        daily[local(payment.received_at).date().isoformat()] += payment.amount
        methods[payment.method] += payment.amount
    completed = db.scalars(select(Appointment).where(Appointment.status == 'completed',
        Appointment.start >= low, Appointment.start < high)).all()
    balances = {}
    if completed:
        balances = dict(db.execute(select(Payment.appointment_id, func.sum(Payment.amount)).where(
            Payment.appointment_id.in_([item.id for item in completed])).group_by(Payment.appointment_id)).all())
    outstanding = 0
    settled = []
    for item in completed:
        received = balances.get(item.id, 0)
        outstanding += max(0, item.price_cents - received)
        if received > 0 and received >= item.price_cents:
            settled.append(received)
    future = db.scalar(select(func.coalesce(func.sum(Appointment.price_cents), 0)).where(
        Appointment.status.in_(ACTIVE), Appointment.start > now))
    services = Counter(item.service_name for item in completed)
    pending_filter = (Appointment.status == 'pending', Appointment.start > now)
    pending_count = db.scalar(select(func.count()).select_from(Appointment).where(*pending_filter))
    pending = db.scalars(select(Appointment).where(*pending_filter).order_by(Appointment.start).limit(8)).all()
    return {
        'from': start.isoformat(), 'to': end.isoformat(),
        'received_cents': sum(methods.values()), 'outstanding_cents': outstanding,
        'completed_count': len(completed),
        'average_paid_cents': (sum(settled) + len(settled) // 2) // len(settled) if settled else 0,
        'settled_count': len(settled), 'future_cents': future,
        'methods': methods, 'daily': [{'date': day, 'amount': amount} for day, amount in daily.items()],
        'services': [{'name': service, 'count': count} for service, count in services.most_common(5)],
        'pending_count': pending_count,
        'pending_appointments': [{'id': item.id, 'attendee': item.attendee,
            'service_name': item.service_name, 'start': local(item.start).isoformat()} for item in pending],
    }
