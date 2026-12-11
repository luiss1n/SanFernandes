const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = 'http://127.0.0.1:5173';
const out = '/tmp/san-fernandes-qa';
fs.mkdirSync(out, { recursive: true });

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const context = await browser.newContext({ viewport: { width: 375, height: 900 }, hasTouch: true });
  const page = await context.newPage(), errors = [];
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(e.message));
  async function call(target, action, data = {}) {
    const response = await target.request.post(`${base}/qa/api`, { data: { action, data } });
    const body = await response.json(); assert(response.ok(), JSON.stringify(body)); return body;
  }
  const overflow = async () => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Página não pode transbordar');
  try {
    await call(page, 'qaReset');
    let startupFailure = 401;
    await page.route('**/qa/api', async route => {
      if (route.request().postDataJSON()?.action === 'session' && startupFailure) {
        const status = startupFailure; startupFailure = 0;
        await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ error: status === 401 ? 'Entre na conta autorizada.' : 'Indisponibilidade temporária de teste.' }) });
      } else await route.continue();
    });
    await page.goto(base);
    await page.getByRole('heading', { name: 'Acesso restrito.' }).waitFor();
    assert(await page.locator('.glass-nav').isHidden());
    startupFailure = 503;
    await page.reload();
    await page.getByRole('heading', { name: 'Vamos tentar de novo?' }).waitFor();
    assert(await page.locator('#startup-login').isVisible());
    await page.locator('#retry').click();
    await page.locator('[data-service="1"]').waitFor();
    console.log('QA: catálogo');
    assert.equal(await page.locator('[data-service]').count(), 5);
    await overflow();
    await page.screenshot({ path: `${out}/servicos-mobile.png`, fullPage: true });
    const nav = page.locator('.glass-nav');
    await nav.locator('[data-tab="horarios"]').tap();
    await page.getByRole('heading', { name: 'Meus horários.' }).waitFor();
    assert.equal(await nav.locator('[aria-current="page"]').getAttribute('data-tab'), 'horarios');
    const box = await nav.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * .85, box.y + box.height / 2, { steps: 12 });
    assert(await nav.evaluate(el => el.classList.contains('is-dragging')));
    await page.screenshot({ path: `${out}/tabbar-drag.png` });
    await page.mouse.up();
    await page.getByRole('heading', { name: 'Minha conta.' }).waitFor();
    assert.equal(await nav.locator('[aria-current="page"]').getAttribute('data-tab'), 'conta');
    await nav.locator('[data-tab="conta"]').focus();
    await page.keyboard.press('ArrowLeft');
    await page.getByRole('heading', { name: 'Meus horários.' }).waitFor();
    await page.keyboard.press('Home');
    await page.locator('[data-service="1"]').waitFor();
    await page.mouse.move(box.x + 20, box.y + 20); await page.mouse.down();
    await nav.dispatchEvent('pointercancel', { pointerId: 1 });
    await nav.locator('[data-tab="conta"]').focus();
    await page.keyboard.press('Enter');
    await page.getByRole('heading', { name: 'Minha conta.' }).waitFor();
    await page.mouse.up();
    await nav.locator('[data-tab="agendar"]').tap();
    await page.locator('[data-service="1"]').waitFor();
    console.log('QA: tab bar');

    await page.locator('[data-service="1"]').click();
    await page.locator('#next').click();
    await page.locator('#date').waitFor();
    await page.locator('.availability[aria-busy="false"]').waitFor();
    const dateBox = await page.locator('#date').boundingBox();
    const buttonBox = await page.locator('.date-button').boundingBox();
    assert(dateBox && buttonBox && Math.abs(dateBox.width - buttonBox.width) <= 2 && Math.abs(dateBox.height - buttonBox.height) <= 2, 'O campo de data deve cobrir o botão inteiro para abrir o seletor nativo em qualquer navegador');
    await page.locator('#date').evaluate(input => {
      const openPicker = input.showPicker.bind(input);
      window.datePickerOpens = 0;
      input.showPicker = () => { window.datePickerOpens++; openPicker(); };
    });
    await page.locator('#date').click({ position: { x: 8, y: 20 } });
    assert.equal(await page.evaluate(() => window.datePickerOpens), 1, 'Clicar no texto de outra data deve abrir o calendário');
    await page.keyboard.press('Escape');
    const session = await call(page, 'session');
    const d = new Date(`${session.today}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1);
    if (d.getUTCDay() === 0) d.setUTCDate(d.getUTCDate() + 1);
    const day = d.toISOString().slice(0, 10);
    await page.locator('#date').fill(day);
    await page.locator('#date').dispatchEvent('change');
    await page.getByRole('button', { name: '09:00', exact: true }).waitFor();
    await page.getByRole('button', { name: '09:00', exact: true }).click();
    let delayAvailability = true;
    await page.route('**/qa/api', async route => {
      if (route.request().postDataJSON()?.action === 'availability' && delayAvailability) {
        delayAvailability = false;
        await new Promise(resolve => setTimeout(resolve, 400));
      }
      await route.continue();
    });
    await page.locator('[data-action="refresh-slots"]').click();
    assert(await page.locator('#next').isDisabled(), 'Não avançar enquanto o horário está sendo revalidado');
    await page.locator('.availability[aria-busy="false"]').waitFor();
    for (const width of [375, 390, 430]) {
      await page.setViewportSize({ width, height: 900 });
      const ctaBox = await page.locator('.booking-cta').boundingBox();
      const buttonBox = await page.locator('#next').boundingBox();
      const navBox = await nav.boundingBox();
      assert(Math.abs(ctaBox.y + ctaBox.height - 900) < 1, 'Fundo do rodapé deve chegar ao fim da tela sem fresta transparente');
      assert(buttonBox.y + buttonBox.height <= navBox.y, 'Tab bar não pode cobrir confirmação');
      await overflow();
    }
    await page.setViewportSize({ width: 375, height: 900 });
    await page.screenshot({ path: `${out}/horarios-mobile.png`, fullPage: true });
    await page.locator('#next').click();
    await page.locator('#next').click(); // Login real é substituído apenas pelo servidor de QA.
    await page.getByRole('heading', { name: 'Tudo certo para reservar?' }).waitFor();
    await page.locator('[name="name"]').fill('Cliente Mobile');
    await page.locator('[name="phone"]').fill('11999990001');
    await page.locator('#other').check();
    assert.equal(await page.locator('[name="name"]').inputValue(), 'Cliente Mobile');
    await page.locator('#attendee').fill('Pessoa Convidada');
    console.log('QA: login e formulário');

    const otherContext = await browser.newContext();
    const competitor = await otherContext.newPage();
    await competitor.goto(base); await call(competitor, 'qaLogin');
    await call(competitor, 'profile', { name: 'Outro Cliente', phone: '11999990002', price_notices: false });
    await call(competitor, 'reserve', { service_id: 1, start: `${day}T09:00:00-03:00`, request_key: 'browser-competitor-key' });
    await page.locator('#next').click();
    await page.getByRole('heading', { name: 'Encontre seu horário.' }).waitFor();
    await page.getByRole('alert').filter({ hasText: 'ocupado' }).waitFor();
    await page.getByRole('button', { name: '10:00', exact: true }).click();
    await page.locator('#next').click();
    assert.equal(await page.locator('#attendee').inputValue(), 'Pessoa Convidada');
    await page.locator('#next').click();
    await page.getByRole('heading', { name: 'Seu horário está reservado.' }).waitFor();
    console.log('QA: conflito e confirmação');
    const booked = await call(page, 'history');
    assert.equal(booked.appointments.length, 1);
    assert.equal(booked.appointments[0].attendee, 'Pessoa Convidada');
    await page.screenshot({ path: `${out}/confirmado-mobile.png`, fullPage: true });
    const download = page.waitForEvent('download', { timeout: 10000 });
    await page.locator('[data-action="calendar"]').click();
    assert.equal((await download).suggestedFilename(), 'san-fernandes.ics');
    console.log('QA: calendário');
    await nav.locator('[data-tab="horarios"]').tap();
    await page.locator('[data-reschedule]').waitFor();
    await page.locator('[data-reschedule]').click();
    await page.locator('#date').fill(day);
    await page.locator('#date').dispatchEvent('change');
    await page.getByRole('button', { name: '11:00', exact: true }).waitFor();
    await page.getByRole('button', { name: '11:00', exact: true }).click();
    await page.locator('#next').click();
    await page.locator('#next').click();
    await page.locator('[data-cancel]').waitFor();
    assert.equal(new Date((await call(page, 'history')).appointments[0].start).getUTCHours(), 14);
    await page.locator('[data-cancel]').click();
    await page.getByRole('button', { name: 'Cancelar agendamento', exact: true }).click();
    await page.locator('dialog').waitFor({ state: 'hidden' });
    assert.equal((await call(page, 'history')).appointments[0].status, 'cancelled');
    console.log('QA: remarcação e cancelamento');

    // Conta administrativa e pagamentos usam o mesmo domínio do backend publicado.
    await call(page, 'qaLogin', { admin: true });
    // Barbeiro cai direto no painel ao abrir a raiz, sem passar pela agenda.
    await page.goto(`${base}/`);
    await page.locator('#admin-date').waitFor();
    assert.equal(new URL(page.url()).hash, '#painel');
    console.log('QA: barbeiro cai direto no painel');
    for (const width of [375, 390, 430, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await overflow();
      const toolbar = await page.locator('.admin-toolbar').boundingBox();
      const date = await page.locator('#admin-date').boundingBox();
      assert(date.x >= toolbar.x && date.x + date.width <= toolbar.x + toolbar.width + 1, 'Data administrativa deve caber na barra de ferramentas');
      if (width < 768) {
        const manual = await page.locator('#manual').boundingBox();
        assert(Math.abs(manual.width - toolbar.width) < 1, 'Novo atendimento deve ocupar uma linha inteira no celular');
      }
      if (width === 390) await page.screenshot({ path: `${out}/painel-mobile.png`, fullPage: true });
    }
    await page.setViewportSize({ width: 375, height: 900 });
    await page.locator('#admin-date').fill(day); await page.locator('#admin-date').dispatchEvent('change');
    await page.getByRole('heading', { name: 'Outro Cliente', exact: true }).waitFor();
    await page.locator('[data-admin="complete"]').click();
    await page.locator('[data-payment]').first().click();
    await page.locator('dialog input[name="amount"]').fill('30');
    await page.getByRole('button', { name: 'Registrar movimento', exact: true }).click();
    await page.locator('dialog').waitFor({ state: 'hidden' });
    await page.getByText('Recebido R$ 30,00', { exact: false }).waitFor();
    await page.getByRole('heading', { name: 'Resumo do mês', exact: true }).waitFor();
    await page.getByText('Recebido no mês', { exact: false }).waitFor();
    await overflow();
    console.log('QA: resumo do mês no painel');

    // Barbeiro só vê o painel: sem navegação de cliente, rotas de
    // cliente redirecionam, e a prévia é explícita e sem escrita.
    await page.setViewportSize({ width: 375, height: 900 });
    assert(await nav.isHidden(), 'Tab bar de cliente deve sumir para o barbeiro');
    assert(await page.locator('#client-preview').isVisible());
    assert(await page.locator('#admin-logout').isVisible());
    await page.goto(`${base}/#agendar`);
    await page.locator('#admin-date').waitFor();
    assert.equal(new URL(page.url()).hash, '#painel');
    await page.evaluate(() => { location.hash = 'conta'; });
    await page.waitForFunction(() => location.hash === '#painel');
    await page.locator('#admin-date').waitFor();
    console.log('QA: rotas de cliente redirecionam o barbeiro ao painel');
    await page.locator('#client-preview').click();
    await page.getByText('Você está vendo como cliente', { exact: false }).waitFor();
    assert(await nav.isVisible(), 'Prévia mostra a navegação de cliente');
    await page.locator('[data-service="1"]').click();
    await page.locator('#next').click();
    await page.locator('.availability[aria-busy="false"]').waitFor();
    await page.locator('.slot').first().click();
    await page.locator('#next').click();
    await page.getByRole('heading', { name: 'Tudo certo para reservar?' }).waitFor();
    await page.locator('#next').click();
    await page.getByRole('alert').filter({ hasText: 'vendo como cliente' }).waitFor();
    assert.equal((await call(page, 'history')).appointments.length, 0, 'Prévia não cria reserva em nome do barbeiro');
    console.log('QA: prévia de cliente sem escrita');
    await page.getByRole('button', { name: 'Voltar ao painel', exact: true }).click();
    await page.locator('#admin-date').waitFor();
    assert.equal(new URL(page.url()).hash, '#painel');
    assert(await nav.isHidden(), 'Voltar ao painel restaura a visão exclusiva');
    for (const width of [375, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 }); await overflow();
      if (width === 1280) {
        assert(await page.locator('.desktop-nav').isHidden(), 'Links de cliente somem no desktop do barbeiro');
        await page.screenshot({ path: `${out}/painel-desktop.png`, fullPage: true });
      }
    }
    await page.setViewportSize({ width: 375, height: 900 });
    await page.locator('#client-preview').click();
    await page.getByText('Você está vendo como cliente', { exact: false }).waitFor();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await nav.locator('.glass-lens').evaluate(el => getComputedStyle(el).transitionDuration), '0s');
    await page.getByRole('button', { name: 'Voltar ao painel', exact: true }).click();
    await page.locator('#admin-date').waitFor();
    await overflow();
    assert.deepEqual(errors, []);
    console.log('PASS: mobile/desktop, tab bar toque/arraste/teclado/cancelamento, conflito, reserva, calendário, remarcação, cancelamento, pagamento, painel exclusivo do barbeiro, prévia de cliente e movimento reduzido.');
    console.log(`Capturas: ${out}`);
    await otherContext.close();
  } catch (e) {
    await page.screenshot({ path: `${out}/failure.png`, fullPage: true });
    console.error('Tela:', await page.locator('main').innerText());
    throw e;
  } finally { await context.close(); await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
