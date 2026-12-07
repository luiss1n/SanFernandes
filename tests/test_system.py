import tempfile
import unittest
import uuid
from unittest.mock import patch
from sqlalchemy import text
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

from barber import create_app


class SystemTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.app = create_app({
            'TESTING': True, 'SECRET_KEY': 'test-only-secret',
            'DATABASE_URL': f'sqlite:///{Path(self.temp.name) / "test.db"}',
            'ADMIN_PASSWORD': 'a-test-password-only',
            'CLOCK': lambda: datetime(2026, 12, 7, 11, 0, tzinfo=timezone.utc),
        })
        self.client = self.app.test_client()
        self.login(self.client, 'cliente@example.com', '11999990001')
        self.admin = self.app.test_client()
        self.post(self.admin, '/api/admin/login', {'password': 'a-test-password-only'})

    def tearDown(self):
        self.app.extensions['engine'].dispose()
        self.temp.cleanup()

    def post(self, client, path, data=None, method='post'):
        if path.endswith('/payments'):
            data = {'request_key': str(uuid.uuid4()), **(data or {})}
        csrf = client.get('/api/session').json['csrf']
        return getattr(client, method)(path, json=data or {}, headers={'X-CSRF-Token': csrf})

    def login(self, client, email, phone):
        reply = self.post(client, '/api/auth/request', {'email': email})
        self.assertEqual(reply.status_code, 200, reply.json)
        return self.post(client, '/api/auth/verify', {
            'email': email, 'code': reply.json['development_code'],
            'name': 'Cliente Teste', 'phone': phone,
        })

    def book(self, time='09:00', service=1, client=None, day='2026-12-08', **extra):
        return self.post(client or self.client, '/api/appointments', {
            'service_id': service, 'start': f'{day}T{time}:00-03:00',
            'attendee': 'Pessoa atendida', **extra,
        })

    def admin_action(self, ident, action, **extra):
        return self.post(self.admin, f'/api/admin/appointments/{ident}', {'action': action, **extra})

    def test_unauthenticated_booking_is_rejected(self):
        r = self.book(client=self.app.test_client())
        self.assertEqual(r.status_code, 401)

    def test_beard_combo_blocks_half_hour_and_warns_next_customer(self):
        self.assertEqual(self.book(service=2).status_code, 201)
        slots = self.client.get('/api/availability?date=2026-12-08&service_id=1').json['slots']
        by_time = {s['time']: s for s in slots}
        self.assertNotIn('09:30', by_time)
        self.assertTrue(by_time['10:00']['warning'])
        self.assertEqual(self.book('10:00').status_code, 201)

    def test_lunch_closed_and_last_start_accepts_hour_service(self):
        slots = self.client.get('/api/availability?date=2026-12-08&service_id=1').json['slots']
        times = {s['time'] for s in slots}
        self.assertNotIn('11:30', times)
        self.assertNotIn('12:30', times)
        self.assertIn('18:30', times)
        self.assertEqual(self.book('18:30').status_code, 201)

    def test_second_booking_needs_approval_and_third_is_rejected(self):
        self.assertEqual(self.book().json['appointment']['status'], 'confirmed')
        self.assertEqual(self.book('10:00').json['appointment']['status'], 'pending')
        self.assertEqual(self.book('14:00').status_code, 409)

    def test_phone_limit_also_counts_other_email_and_other_attendee(self):
        self.book()
        self.book('10:00')
        other = self.app.test_client()
        self.login(other, 'outra@example.com', '11999990001')
        self.assertEqual(self.book('14:00', client=other).status_code, 409)
        self.assertEqual(other.get('/api/me/appointments').json['appointments'], [])

    def test_conflicting_remark_keeps_original(self):
        one = self.book().json['appointment']
        self.book('10:00')
        result = self.post(self.client, f'/api/appointments/{one["id"]}', {
            'action': 'reschedule', 'start': '2026-12-08T10:00:00-03:00',
        })
        self.assertEqual(result.status_code, 409)
        current = self.client.get('/api/me/appointments').json['appointments']
        self.assertEqual(current[0]['start'], '2026-12-08T09:00:00-03:00')

    def test_client_cannot_change_other_clients_appointment(self):
        item = self.book().json['appointment']
        other = self.app.test_client()
        self.login(other, 'outra@example.com', '11999990002')
        self.assertEqual(self.post(other, f'/api/appointments/{item["id"]}', {'action': 'cancel'}).status_code, 404)

    def test_paid_cancellation_waits_for_admin_and_preserves_money(self):
        item = self.book().json['appointment']
        self.post(self.admin, f'/api/admin/appointments/{item["id"]}/payments', {'amount': 3000, 'method': 'pix'})
        r = self.post(self.client, f'/api/appointments/{item["id"]}', {'action': 'cancel'})
        self.assertEqual(r.status_code, 202)
        self.assertEqual(r.json['appointment']['status'], 'confirmed')
        requests = self.admin.get('/api/admin/requests').json['requests']
        self.post(self.admin, f'/api/admin/requests/{requests[0]["id"]}', {'approve': True})
        dashboard = self.admin.get('/api/admin/agenda?date=2026-12-08').json
        self.assertEqual(dashboard['appointments'][0]['status'], 'cancelled')
        self.assertEqual(dashboard['appointments'][0]['paid_cents'], 3000)
        self.assertTrue(dashboard['notifications'])

    def test_completed_and_no_show_require_approval(self):
        for hour, action in [('09:00', 'complete'), ('10:00', 'no_show')]:
            item = self.book(hour).json['appointment']
            self.admin_action(item['id'], action)
            r = self.post(self.client, f'/api/appointments/{item["id"]}', {'action': 'cancel'})
            self.assertEqual(r.status_code, 202)

    def test_partial_payments_refund_and_no_revenue_on_completion(self):
        item = self.book().json['appointment']
        self.admin_action(item['id'], 'complete')
        self.assertEqual(self.admin.get('/api/admin/summary').json['received_cents'], 0)
        path = f'/api/admin/appointments/{item["id"]}/payments'
        self.assertEqual(self.post(self.admin, path, {'amount': 1000, 'method': 'cash'}).status_code, 201)
        self.post(self.admin, path, {'amount': 2000, 'method': 'pix'})
        self.assertEqual(self.post(self.admin, path, {'amount': -1000, 'method': 'pix', 'reason': 'Devolução parcial'}).status_code, 201)
        self.assertEqual(self.admin.get('/api/admin/summary').json['received_cents'], 2000)
        self.assertEqual(self.post(self.admin, path, {'amount': -5000, 'method': 'cash', 'reason': 'Inválido'}).status_code, 409)

    def test_block_cannot_hide_existing_reservation(self):
        self.book()
        r = self.post(self.admin, '/api/admin/blocks', {'start': '2026-12-08T09:00:00-03:00', 'end': '2026-12-08T11:00:00-03:00', 'reason': 'Folga'})
        self.assertEqual(r.status_code, 409)

    def test_manual_delay_warning_and_lunch_unlock(self):
        item = self.book().json['appointment']
        self.admin_action(item['id'], 'delay', minutes=30)
        slots = self.client.get('/api/availability?date=2026-12-08&service_id=1').json['slots']
        self.assertTrue(next(s for s in slots if s['time'] == '10:00')['warning'])
        self.post(self.admin, '/api/admin/lunch', {'date': '2026-12-08', 'unlocked': True})
        slots = self.client.get('/api/availability?date=2026-12-08&service_id=1').json['slots']
        self.assertIn('11:30', {s['time'] for s in slots})

    def test_manual_booking_can_exceed_limit_and_horizon(self):
        self.book()
        self.book('10:00')
        r = self.post(self.admin, '/api/admin/appointments', {
            'phone': '11999990001', 'name': 'Cliente Teste', 'attendee': 'Filho',
            'service_id': 1, 'start': '2027-05-04T09:00:00-03:00',
        })
        self.assertEqual(r.status_code, 201)

    def test_consultation_service_requires_manual_duration_and_price(self):
        self.assertEqual(self.book(service=6).status_code, 409)
        r = self.post(self.admin, '/api/admin/appointments', {
            'name': 'Cliente Teste', 'phone': '11999990001', 'attendee': 'Cliente',
            'service_id': 6, 'start': '2026-12-09T09:00:00-03:00',
            'duration': 120, 'price_cents': 15000,
        })
        self.assertEqual(r.status_code, 201)

    def test_future_horizon_and_past_booking_rejected(self):
        self.assertEqual(self.book(day='2027-02-08').status_code, 409)
        self.assertEqual(self.book(day='2026-12-05').status_code, 409)

    def test_booking_can_be_cancelled_after_start_without_payment(self):
        item = self.book().json['appointment']
        self.app.config['CLOCK'] = lambda: datetime(2026, 12, 8, 13, 0, tzinfo=timezone.utc)
        self.assertEqual(self.post(self.client, f'/api/appointments/{item["id"]}', {'action': 'cancel'}).json['appointment']['status'], 'cancelled')

    def test_pending_is_automatically_confirmed_at_start(self):
        self.book()
        item = self.book('10:00').json['appointment']
        self.app.config['CLOCK'] = lambda: datetime(2026, 12, 8, 13, 0, tzinfo=timezone.utc)
        items = self.client.get('/api/me/appointments').json['appointments']
        self.assertEqual(next(i for i in items if i['id'] == item['id'])['status'], 'confirmed')

    def test_reminders_idempotent_and_skip_elapsed_window(self):
        self.book('09:00')
        self.app.config['CLOCK'] = lambda: datetime(2026, 12, 8, 11, 0, tzinfo=timezone.utc)
        runner = self.app.test_cli_runner()
        self.assertEqual(runner.invoke(args=['maintenance']).exit_code, 0)
        self.assertEqual(runner.invoke(args=['maintenance']).exit_code, 0)
        notifications = self.admin.get('/api/admin/agenda?date=2026-12-08').json['notifications']
        self.assertEqual(sum(n['kind'] == 'reminder_1' for n in notifications), 1)
        self.assertEqual(sum(n['kind'] == 'reminder_12' for n in notifications), 0)

    def test_csrf_and_admin_authorization(self):
        self.assertEqual(self.client.post('/api/appointments', json={}).status_code, 403)
        self.assertEqual(self.client.get('/api/admin/summary').status_code, 401)

    def test_otp_invalid_attempts_revoke_code(self):
        c = self.app.test_client()
        r = self.post(c, '/api/auth/request', {'email': 'new@example.com'})
        for _ in range(5):
            self.post(c, '/api/auth/verify', {'email': 'new@example.com', 'code': 'wrong', 'name': 'Novo', 'phone': '11999990003'})
        r = self.post(c, '/api/auth/verify', {'email': 'new@example.com', 'code': r.json['development_code'], 'name': 'Novo', 'phone': '11999990003'})
        self.assertEqual(r.status_code, 400)

    def test_simulated_auth_cannot_start_in_production(self):
        with self.assertRaises(RuntimeError):
            create_app({'APP_ENV': 'production', 'AUTH_MODE': 'development', 'DATABASE_URL': 'sqlite://', 'SECRET_KEY': 'test'})

    def test_parallel_booking_accepts_only_one(self):
        def attempt(index):
            c = self.app.test_client()
            self.login(c, f'parallel{index}@example.com', f'1199999000{index+4}')
            return self.book(client=c).status_code
        with ThreadPoolExecutor(max_workers=2) as pool:
            statuses = sorted(pool.map(attempt, [0, 1]))
        self.assertEqual(statuses, [201, 409])

    def test_price_update_does_not_change_existing_booking(self):
        self.book()
        self.post(self.admin, '/api/admin/services/1', {'price_cents': 3500, 'reserved_minutes': 60, 'expected_minutes': 60})
        items = self.client.get('/api/me/appointments').json['appointments']
        self.assertEqual(items[0]['price_cents'], 3000)

    def test_public_and_admin_pages_render(self):
        for url in ['/', '/admin']:
            r = self.client.get(url)
            self.assertEqual(r.status_code, 200)
            self.assertIn(b'SAN FERNANDES', r.data)

    def test_phone_recovery_requires_code_and_updates_future_reservations(self):
        item = self.book().json['appointment']
        path = '/api/admin/customers/1/phone'
        r = self.post(self.admin, path + '/request', {'phone': '11999998888'})
        code = r.json['development_code']
        self.assertEqual(self.post(self.admin, path + '/verify', {'phone': '11999998888', 'code': 'bad'}).status_code, 400)
        self.assertEqual(self.post(self.admin, path + '/verify', {'phone': '11999998888', 'code': code}).status_code, 200)
        items = self.client.get('/api/me/appointments').json['appointments']
        self.assertEqual(items[0]['phone'], '+5511999998888')

    def test_blocked_customer_keeps_reservations_and_cannot_book(self):
        self.book()
        self.post(self.admin, '/api/admin/customers/1', {'blocked': True})
        self.assertEqual(self.book('10:00').status_code, 403)
        self.assertEqual(self.client.get('/api/me/appointments').json['appointments'][0]['status'], 'confirmed')

    def test_payment_retry_does_not_duplicate_revenue(self):
        item = self.book().json['appointment']
        path = f'/api/admin/appointments/{item["id"]}/payments'
        payload = {'request_key': 'same-payment-retry', 'amount': 3000, 'method': 'pix'}
        self.assertEqual(self.post(self.admin, path, payload).status_code, 201)
        self.assertEqual(self.post(self.admin, path, payload).status_code, 200)
        self.assertEqual(self.admin.get('/api/admin/summary').json['received_cents'], 3000)

    def test_stale_change_request_cannot_overwrite_new_admin_decision(self):
        item = self.book().json['appointment']
        self.admin_action(item['id'], 'complete')
        self.post(self.client, f'/api/appointments/{item["id"]}', {'action': 'cancel'})
        request = self.admin.get('/api/admin/requests').json['requests'][0]
        self.admin_action(item['id'], 'reschedule', start='2026-12-09T09:00:00-03:00')
        self.assertEqual(self.post(self.admin, f'/api/admin/requests/{request["id"]}', {'approve': True}).status_code, 409)

    def test_rescheduling_past_booking_does_not_bypass_future_limit(self):
        item = self.book().json['appointment']
        self.app.config['CLOCK'] = lambda: datetime(2026, 12, 8, 13, 0, tzinfo=timezone.utc)
        self.book('09:00', day='2026-12-09')
        self.book('10:00', day='2026-12-09')
        r = self.post(self.client, f'/api/appointments/{item["id"]}', {'action': 'reschedule', 'start': '2026-12-09T14:00:00-03:00'})
        self.assertEqual(r.status_code, 409)

    def test_rescheduled_booking_does_not_send_elapsed_reminder(self):
        item = self.book('15:00').json['appointment']
        self.app.config['CLOCK'] = lambda: datetime(2026, 12, 8, 11, 2, tzinfo=timezone.utc)
        self.post(self.client, f'/api/appointments/{item["id"]}', {'action': 'reschedule', 'start': '2026-12-08T09:00:00-03:00'})
        self.app.test_cli_runner().invoke(args=['maintenance'])
        notifications = self.admin.get('/api/admin/agenda?date=2026-12-08').json['notifications']
        self.assertFalse(any(n['kind'] == 'reminder_1' for n in notifications))

    def test_supabase_network_call_does_not_lock_agenda_database(self):
        self.app.config['AUTH_MODE'] = 'supabase'
        def network_only(*args):
            with self.app.extensions['engine'].connect() as connection:
                connection.exec_driver_sql('PRAGMA busy_timeout=10')
                connection.execute(text('BEGIN IMMEDIATE'))
                connection.rollback()
            return {}
        with patch('barber.auth.supabase', side_effect=network_only):
            r = self.post(self.client, '/api/auth/request', {'email': 'network@example.com'})
        self.assertEqual(r.status_code, 200)

    def test_reschedule_history_keeps_old_and_new_start(self):
        item = self.book().json['appointment']
        self.post(self.client, f'/api/appointments/{item["id"]}', {'action':'reschedule', 'start':'2026-12-09T10:00:00-03:00'})
        r = self.admin.get(f'/api/admin/appointments/{item["id"]}/history')
        self.assertEqual(r.status_code, 200)
        move = next(e for e in r.json['events'] if e['action'] == 'reschedule')
        self.assertEqual(move['details']['before']['start'], '2026-12-08T09:00:00-03:00')
        self.assertEqual(move['details']['after']['start'], '2026-12-09T10:00:00-03:00')

    def test_dashboard_separates_receipts_debt_and_average(self):
        first = self.book().json['appointment']
        second = self.book('10:00', service=3).json['appointment']
        self.admin_action(first['id'], 'complete')
        self.admin_action(second['id'], 'complete')
        self.post(self.admin, f'/api/admin/appointments/{first["id"]}/payments', {'amount':1000, 'method':'cash'})
        self.post(self.admin, f'/api/admin/appointments/{first["id"]}/payments', {'amount':2000, 'method':'pix'})
        self.post(self.admin, f'/api/admin/appointments/{second["id"]}/payments', {'amount':1000, 'method':'card'})
        r = self.admin.get('/api/admin/dashboard?from=2026-12-07&to=2026-12-08')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json['received_cents'], 4000)
        self.assertEqual(r.json['outstanding_cents'], 1500)
        self.assertEqual(r.json['completed_count'], 2)
        self.assertEqual(r.json['average_paid_cents'], 3000)
        self.assertEqual(r.json['daily'], [{'date':'2026-12-07','amount':4000},{'date':'2026-12-08','amount':0}])
        self.assertEqual(r.json['methods'], {'cash':1000,'card':1000,'pix':2000})

    def test_dashboard_keeps_negative_refund_day_and_actual_payment_date(self):
        item = self.book().json['appointment']
        self.post(self.admin, f'/api/admin/appointments/{item["id"]}/payments', {'amount':3000, 'method':'pix'})
        self.app.config['CLOCK'] = lambda: datetime(2026, 12, 9, 12, 0, tzinfo=timezone.utc)
        self.post(self.admin, f'/api/admin/appointments/{item["id"]}/payments', {'amount':-1000, 'method':'pix', 'reason':'Devolução'})
        r = self.admin.get('/api/admin/dashboard?from=2026-12-09&to=2026-12-09')
        self.assertEqual(r.status_code,200)
        self.assertEqual(r.json['received_cents'],-1000)
        self.assertEqual(r.json['daily'],[{'date':'2026-12-09','amount':-1000}])
        self.assertEqual(r.json['methods']['pix'],-1000)

    def test_dashboard_groups_receipts_in_sao_paulo_timezone(self):
        item = self.book().json['appointment']
        self.app.config['CLOCK'] = lambda: datetime(2026, 12, 8, 2, 30, tzinfo=timezone.utc)
        self.post(self.admin, f'/api/admin/appointments/{item["id"]}/payments', {'amount':3000, 'method':'pix'})
        r = self.admin.get('/api/admin/dashboard?from=2026-12-07&to=2026-12-07')
        self.assertEqual(r.status_code,200)
        self.assertEqual(r.json['daily'],[{'date':'2026-12-07','amount':3000}])

    def test_dashboard_rejects_invalid_or_unbounded_ranges(self):
        for query in ['from=bad&to=2026-12-07','from=2026-12-08&to=2026-12-07','from=2020-01-01&to=2026-12-07','from=9999-12-31&to=9999-12-31']:
            with self.subTest(query=query):
                self.assertEqual(self.admin.get('/api/admin/dashboard?'+query).status_code,400)

    def test_dashboard_is_private_and_empty_period_has_no_fake_data(self):
        self.assertEqual(self.client.get('/api/admin/dashboard').status_code,401)
        r = self.admin.get('/api/admin/dashboard?from=2026-12-07&to=2026-12-07')
        self.assertEqual(r.status_code,200)
        self.assertEqual(r.json['received_cents'],0)
        self.assertEqual(r.json['average_paid_cents'],0)
        self.assertEqual(r.json['daily'],[{'date':'2026-12-07','amount':0}])

    def test_dashboard_exposes_pending_reservations_outside_agenda_day(self):
        self.book()
        item = self.book('10:00',day='2026-12-10').json['appointment']
        r = self.admin.get('/api/admin/dashboard?from=2026-12-07&to=2026-12-07')
        self.assertEqual(r.status_code,200)
        self.assertEqual(r.json['pending_count'],1)
        self.assertEqual(r.json['pending_appointments'][0]['id'],item['id'])


if __name__ == '__main__':
    unittest.main()
