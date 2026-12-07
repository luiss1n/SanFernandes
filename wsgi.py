import os

from barber import create_app

if not os.getenv('SECRET_KEY'):
    raise RuntimeError('Defina SECRET_KEY no ambiente antes de iniciar o servidor WSGI.')

app = create_app()
