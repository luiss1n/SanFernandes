import hashlib
import hmac
import json
import re
import secrets
from datetime import timedelta
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from flask import current_app, request
from sqlalchemy import func, select

from .models import AuthChallenge
from .scheduling import RuleError


def email_address(value):
    if not isinstance(value, str) or len(value) > 254 or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', value.strip()):
        raise RuleError('Informe um e-mail válido.', 400)
    return value.strip().lower()


def digest(value):
    return hmac.new(current_app.secret_key.encode(), value.encode(), hashlib.sha256).hexdigest()


def supabase(path, payload):
    config = current_app.config
    req = Request(config['SUPABASE_URL'].rstrip('/') + '/auth/v1/' + path,
                  data=json.dumps(payload).encode(), method='POST',
                  headers={'apikey': config['SUPABASE_ANON_KEY'], 'Content-Type': 'application/json'})
    try:
        with urlopen(req, timeout=12) as response:
            return json.load(response)
    except HTTPError as error:
        if error.code == 429:
            raise RuleError('Aguarde antes de solicitar outro código.', 429)
        if error.code < 500:
            raise RuleError('Não foi possível validar o acesso. Confira o código ou solicite outro.', 400)
        raise RuleError('O serviço de e-mail está indisponível. Tente novamente em alguns minutos.', 503)
    except (URLError, TimeoutError, ValueError):
        raise RuleError('O serviço de e-mail está indisponível. Tente novamente em alguns minutos.', 503)


def request_code(db, email, now, purpose='login'):
    email = email_address(email)
    recent = now - timedelta(hours=1)
    ip = request.remote_addr or 'unknown'
    email_count = db.scalar(select(func.count()).select_from(AuthChallenge).where(AuthChallenge.email == email, AuthChallenge.created_at > recent))
    ip_count = db.scalar(select(func.count()).select_from(AuthChallenge).where(AuthChallenge.ip == ip, AuthChallenge.created_at > recent))
    last = db.scalar(select(AuthChallenge).where(AuthChallenge.email == email, AuthChallenge.purpose == purpose).order_by(AuthChallenge.id.desc()))
    if email_count >= 5 or ip_count >= 20 or (last and now - last.created_at < timedelta(seconds=60)):
        raise RuleError('Aguarde antes de solicitar outro código.', 429)
    mode = current_app.config['AUTH_MODE']
    code = f'{secrets.randbelow(1000000):06d}'
    for old in db.scalars(select(AuthChallenge).where(AuthChallenge.email == email, AuthChallenge.purpose == purpose, AuthChallenge.used.is_(False))):
        old.used = True
    db.add(AuthChallenge(email=email, ip=ip, purpose=purpose,
        code_hash=digest(code) if mode == 'development' else None,
        created_at=now, expires_at=now + timedelta(minutes=5)))
    if mode == 'supabase':
        db.commit()
        supabase('otp', {'email': email, 'create_user': purpose == 'login'})
        from . import lock_database
        lock_database(db)
    result = {'message': 'Código solicitado. Confira seu e-mail.', 'mode': mode}
    if mode == 'development':
        result.update(development_code=code, message='Modo de teste: nenhum e-mail foi enviado. Use o código exibido.')
    return result


def verify_code(db, email, code, now, purpose='login'):
    email = email_address(email)
    item = db.scalar(select(AuthChallenge).where(AuthChallenge.email == email, AuthChallenge.purpose == purpose).order_by(AuthChallenge.id.desc()))
    if not isinstance(code, str) or len(code) > 12 or not item or item.used or item.attempts >= 5 or item.expires_at < now:
        raise RuleError('Código inválido ou expirado. Solicite um novo código.', 400)
    item.attempts += 1
    # As tentativas precisam persistir inclusive quando a validação falha.
    db.commit()
    if current_app.config['AUTH_MODE'] == 'development':
        code_hash = item.code_hash
        db.commit()
        if not hmac.compare_digest(code_hash, digest(code)):
            raise RuleError('Código inválido. Confira os números e tente novamente.', 400)
        auth_id = None
    else:
        answer = supabase('verify', {'type': 'email', 'email': email, 'token': code})
        user = answer.get('user', {})
        if user.get('email', '').lower() != email or not user.get('email_confirmed_at') or not user.get('id'):
            raise RuleError('Não foi possível confirmar esse e-mail.', 400)
        auth_id = user['id']
    from . import lock_database
    lock_database(db)
    db.refresh(item)
    if item.used or item.expires_at < now:
        raise RuleError('Esse código já foi utilizado ou expirou.', 400)
    item.used = True
    return email, auth_id
