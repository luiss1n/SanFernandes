"""Servidor exclusivo de QA; banco e credenciais descartáveis, sem envios externos."""
import sys
import os
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from barber import create_app
from barber.models import Appointment, Payment, Service
from sqlalchemy.orm import Session


def seed_chart_examples(app):
    with Session(app.extensions['engine']) as db:
        for day, service_ids in [(1,[1,3]),(2,[5,4]),(3,[2,1]),(4,[2]),(5,[2,3,4])]:
            for index, service_id in enumerate(service_ids):
                service = db.get(Service,service_id)
                start = datetime(2026,12,day,12+index*2)
                item = Appointment(phone='+5511999990000',attendee='Exemplo de teste',
                    service_id=service.id,service_name=service.name,start=start,
                    end=start+timedelta(minutes=service.reserved_minutes),
                    expected_minutes=service.expected_minutes,price_cents=service.price_cents,
                    status='completed',origin='manual',created_at=start,scheduled_at=start)
                db.add(item); db.flush()
                db.add(Payment(appointment_id=item.id,request_key=f'qa-seed-{item.id}',
                    amount=service.price_cents,method=['pix','cash','card'][(day+index)%3],
                    reason='Dado ilustrativo somente do banco descartável de QA',received_at=start))
        db.commit()


if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix='lucas-barber-qa-') as directory:
        app = create_app({
            'TESTING': True, 'AUTH_MODE': 'development', 'APP_ENV': 'development',
            'DATABASE_URL': f'sqlite:///{Path(directory) / "qa.db"}',
            'SECRET_KEY': 'disposable-browser-qa-only',
            'ADMIN_PASSWORD': 'disposable-browser-qa-only',
            'CLOCK': lambda: datetime(2026, 12, 7, 11, 0, tzinfo=timezone.utc),
        })
        app.config['TESTING'] = False
        if os.getenv('BARBER_QA_SEED_CHARTS') == '1':
            seed_chart_examples(app)
        try:
            app.run(host='127.0.0.1', port=int(os.getenv('BARBER_QA_PORT','5057')), debug=False)
        finally:
            app.extensions['engine'].dispose()
