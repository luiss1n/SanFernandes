import subprocess
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from barber import create_app
from barber.models import Service


class RepositoryTest(unittest.TestCase):
    def test_private_files_ignored_and_example_kept(self):
        private = ['.env', '.env.local', '.env.production', 'instance/ACESSO_LOCAL.txt',
                   'backup.sqlite3', 'backup.db', '.venv/pyvenv.cfg', '.DS_Store']
        for path in private:
            with self.subTest(path=path):
                self.assertEqual(subprocess.run(['git','check-ignore','--no-index','-q',path]).returncode,0)
        self.assertEqual(subprocess.run(['git','check-ignore','--no-index','-q','.env.example']).returncode,1)

    def test_concurrent_initialization_keeps_single_catalog(self):
        with tempfile.TemporaryDirectory() as directory:
            url = f'sqlite:///{Path(directory)/"test.db"}'
            def initialize(_):
                app = create_app({'TESTING':True,'SECRET_KEY':'test-secret','DATABASE_URL':url})
                engine = app.extensions['engine']
                try:
                    with Session(engine) as db:
                        return db.scalar(select(func.count()).select_from(Service))
                finally:
                    engine.dispose()
            with ThreadPoolExecutor(max_workers=2) as pool:
                self.assertEqual(list(pool.map(initialize,range(2))),[7,7])

    def test_initialization_command_preserves_existing_records(self):
        with tempfile.TemporaryDirectory() as directory:
            app = create_app({'TESTING':True,'SECRET_KEY':'test-secret',
                'DATABASE_URL':f'sqlite:///{Path(directory)/"test.db"}'})
            try:
                result = app.test_cli_runner().invoke(args=['init-db'])
                self.assertEqual(result.exit_code,0,result.output)
                with Session(app.extensions['engine']) as db:
                    self.assertEqual(db.scalar(select(func.count()).select_from(Service)),7)
            finally:
                app.extensions['engine'].dispose()
