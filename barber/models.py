from datetime import datetime

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import declarative_base

Base = declarative_base()


class SchemaVersion(Base):
    __tablename__ = 'schema_versions'
    version = Column(Integer, primary_key=True)


class Customer(Base):
    __tablename__ = 'customers'
    id = Column(Integer, primary_key=True)
    email = Column(String(254), unique=True, nullable=True)
    auth_id = Column(String(100), unique=True)
    name = Column(String(120), nullable=False)
    phone = Column(String(20), nullable=False, index=True)
    blocked = Column(Boolean, default=False, nullable=False)
    price_notices = Column(Boolean, default=True, nullable=False)


class Service(Base):
    __tablename__ = 'services'
    id = Column(Integer, primary_key=True)
    name = Column(String(100), nullable=False)
    price_cents = Column(Integer)
    reserved_minutes = Column(Integer)
    expected_minutes = Column(Integer)
    consultation = Column(Boolean, default=False, nullable=False)
    active = Column(Boolean, default=True, nullable=False)


class Appointment(Base):
    __tablename__ = 'appointments'
    id = Column(Integer, primary_key=True)
    customer_id = Column(Integer, ForeignKey('customers.id'))
    phone = Column(String(20), nullable=False, index=True)
    attendee = Column(String(120), nullable=False)
    service_id = Column(Integer, ForeignKey('services.id'), nullable=False)
    service_name = Column(String(100), nullable=False)
    start = Column(DateTime, nullable=False, index=True)
    end = Column(DateTime, nullable=False)
    expected_minutes = Column(Integer, nullable=False)
    delay_minutes = Column(Integer, default=0, nullable=False)
    price_cents = Column(Integer, nullable=False)
    status = Column(String(20), default='confirmed', nullable=False)
    origin = Column(String(20), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    scheduled_at = Column(DateTime, nullable=False)
    revision = Column(Integer, default=0, nullable=False)


class Payment(Base):
    __tablename__ = 'payments'
    id = Column(Integer, primary_key=True)
    request_key = Column(String(100), unique=True, nullable=False)
    appointment_id = Column(Integer, ForeignKey('appointments.id'), nullable=False)
    amount = Column(Integer, nullable=False)
    method = Column(String(20), nullable=False)
    reason = Column(String(200), nullable=False, default='')
    received_at = Column(DateTime, nullable=False, index=True)


class Block(Base):
    __tablename__ = 'blocks'
    id = Column(Integer, primary_key=True)
    start = Column(DateTime, nullable=False)
    end = Column(DateTime, nullable=False)
    reason = Column(String(200), nullable=False)


class LunchOverride(Base):
    __tablename__ = 'lunch_overrides'
    date = Column(String(10), primary_key=True)


class ChangeRequest(Base):
    __tablename__ = 'change_requests'
    id = Column(Integer, primary_key=True)
    appointment_id = Column(Integer, ForeignKey('appointments.id'), nullable=False)
    action = Column(String(20), nullable=False)
    appointment_revision = Column(Integer, nullable=False)
    new_start = Column(DateTime)
    status = Column(String(20), default='pending', nullable=False)
    created_at = Column(DateTime, nullable=False)


class Notification(Base):
    __tablename__ = 'notifications'
    id = Column(Integer, primary_key=True)
    event_key = Column(String(200), unique=True, nullable=False)
    appointment_id = Column(Integer, ForeignKey('appointments.id'))
    customer_id = Column(Integer, ForeignKey('customers.id'))
    kind = Column(String(40), nullable=False)
    message = Column(Text, nullable=False)
    created_at = Column(DateTime, nullable=False)
    channel = Column(String(20), default='panel', nullable=False)
    delivery_status = Column(String(30), default='panel_only', nullable=False)


class AuditEvent(Base):
    __tablename__ = 'audit_events'
    id = Column(Integer, primary_key=True)
    actor = Column(String(80), nullable=False)
    action = Column(String(40), nullable=False)
    entity = Column(String(80), nullable=False)
    details = Column(Text, nullable=False, default='{}')
    created_at = Column(DateTime, nullable=False)


class AuthChallenge(Base):
    __tablename__ = 'auth_challenges'
    id = Column(Integer, primary_key=True)
    email = Column(String(254), nullable=False, index=True)
    ip = Column(String(64), nullable=False, index=True)
    purpose = Column(String(60), nullable=False)
    code_hash = Column(String(64))
    created_at = Column(DateTime, nullable=False)
    expires_at = Column(DateTime, nullable=False)
    attempts = Column(Integer, default=0, nullable=False)
    used = Column(Boolean, default=False, nullable=False)


class Admin(Base):
    __tablename__ = 'admins'
    id = Column(Integer, primary_key=True)
    password_hash = Column(String(255), nullable=False)


class LoginAttempt(Base):
    __tablename__ = 'login_attempts'
    id = Column(Integer, primary_key=True)
    ip = Column(String(64), nullable=False)
    created_at = Column(DateTime, nullable=False)


def seed(db):
    if db.get(SchemaVersion, 1):
        return
    for ident, name, price, reserved, expected in [
        (1, 'Corte de cabelo', 3000, 60, 60),
        (2, 'Corte de cabelo + barba', 5500, 60, 70),
        (3, 'Somente barba', 2500, 30, 30),
        (4, 'Somente pezinho', 1000, 15, 15),
        (5, 'Corte social', 2000, 30, 30),
        (6, 'Luzes', None, None, None),
        (7, 'Platinado', None, None, None),
    ]:
        db.add(Service(id=ident, name=name, price_cents=price,
                       reserved_minutes=reserved, expected_minutes=expected,
                       consultation=reserved is None))
    db.add(SchemaVersion(version=1))
