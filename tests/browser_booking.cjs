const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { mkdirSync } = require('node:fs');

(async () => {
  const browser = await chromium.launch({headless:true,channel:'chrome'});
  const page = await browser.newPage({viewport:{width:375,height:900}});
  const base = process.env.BARBER_BASE_URL || 'http://127.0.0.1:5057';
  const out = '/private/tmp/san-fernandes-booking';
  mkdirSync(out,{recursive:true});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(base);
    await page.locator('#flow-next').waitFor({timeout:5000});
    assert.equal(await page.locator('#services [data-service]').count(),5);
    assert.equal(await page.locator('[data-consult]').count(),2);
    assert(await page.locator('#booking-step-1').isVisible());
    assert(await page.locator('#booking-step-2').isHidden());
    assert(await page.locator('#flow-next').isDisabled());
    await page.locator('[data-service="2"]').click();
    await page.screenshot({path:out+'/step-1-mobile.png',fullPage:true});
    await page.locator('#flow-next').click();
    await page.locator('#booking-step-2').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.id),'flow-title');
    await page.locator('#date-picker summary').click();
    await page.locator('#booking-date').fill('2026-12-11');
    await page.getByRole('button',{name:'09:00',exact:true}).click();
    await page.locator('#step-back').click();
    assert.equal(await page.locator('[data-service="2"]').getAttribute('aria-pressed'),'true');
    await page.locator('#flow-next').click();
    assert.equal(await page.getByRole('button',{name:'09:00',exact:true}).getAttribute('aria-pressed'),'true');
    await page.screenshot({path:out+'/step-2-mobile.png',fullPage:true});
    await page.locator('#flow-next').click();
    await page.locator('#for-other').check();
    await page.locator('#attendee').fill('Lucas Visitante');
    await page.locator('#signup-name').fill('Cliente Teste');
    await page.locator('#signup-phone').fill('11977776666');
    await page.locator('#signup-email').fill(`wizard-${Date.now()}@example.com`);
    await page.locator('#step-back').click();
    await page.locator('#flow-next').click();
    assert.equal(await page.locator('#attendee').inputValue(),'Lucas Visitante');
    assert.equal(await page.locator('#signup-name').inputValue(),'Cliente Teste');
    await page.locator('#flow-next').click();
    await page.locator('#flow-code-panel').waitFor();
    const code = (await page.locator('#development-code').innerText()).match(/\d{6}/)[0];
    assert(await page.locator('#resend-code').isDisabled());
    await page.locator('#edit-email').click();
    await page.locator('#signup-name').fill('Nome Corrigido');
    await page.locator('#signup-phone').fill('11977776665');
    await page.locator('#flow-next').click();
    await page.locator('#flow-code-panel').waitFor();
    await page.locator('#flow-code').fill(code === '000000' ? '111111' : '000000');
    await page.locator('#flow-next').click();
    await page.locator('#flow-error').filter({hasText:'Código inválido'}).waitFor();
    assert(await page.locator('#flow-code-panel').isVisible());
    let conflict = true;
    await page.route('**/api/appointments',async route => {
      if (route.request().method()==='POST' && conflict) {
        conflict = false;
        await route.fulfill({status:409,contentType:'application/json',body:JSON.stringify({error:'Esse horário acabou de ser ocupado. Escolha outro horário.'})});
      } else await route.continue();
    });
    await page.locator('#flow-code').fill(code);
    await page.locator('#flow-next').click();
    await page.locator('#booking-step-2').waitFor();
    await page.locator('#flow-error').filter({hasText:'ocupado'}).waitFor();
    const account = await (await page.request.get(base+'/api/session')).json();
    assert.equal(account.customer.name,'Nome Corrigido');
    assert.equal(account.customer.phone,'+5511977776665');
    assert.equal(await page.locator('#attendee').inputValue(),'Lucas Visitante');
    await page.getByRole('button',{name:'10:00',exact:true}).click();
    await page.locator('#flow-next').click();
    assert(await page.locator('#flow-code-panel').isHidden());
    assert.equal(await page.locator('#flow-next').innerText(),'Confirmar agendamento');
    await page.locator('#flow-next').click();
    await page.locator('#booking-success').waitFor();
    assert.match(await page.locator('#booking-success').innerText(),/Confirmado/);
    await page.waitForFunction(() => document.querySelector('#flow-next').getAttribute('aria-busy')==='false');
    let failHistory = true;
    await page.route('**/api/me/appointments',async route => {
      if (failHistory) { failHistory=false; await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Histórico indisponível. Tente novamente.'})}); }
      else await route.continue();
    });
    await page.locator('[data-view-history]').click();
    await page.locator('#flow-error').filter({hasText:'Histórico indisponível'}).waitFor();
    assert(await page.locator('#booking-success').isVisible());
    await page.locator('[data-view-history]').click();
    assert.match(await page.locator('#my-appointments').innerText(),/Lucas Visitante/);
    await page.getByRole('button',{name:'Cancelar reserva',exact:true}).click();
    await page.getByRole('button',{name:'Confirmar cancelamento',exact:true}).click();
    await page.locator('#my-appointments .status.cancelled').waitFor();
    await page.locator('#start-booking-button').click();
    await page.locator('[data-service="1"]').click();
    await page.locator('#flow-next').click();
    for(const width of [375,768,1280,1440]) {
      await page.setViewportSize({width,height:900});
      await page.evaluate(() => document.fonts.ready);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const footer = await page.locator('#flow-footer').boundingBox();
      assert(footer.x>=0 && footer.x+footer.width<=width+1);
      if(width===375) assert(footer.y+footer.height<=901);
      if(width===1280) {
        assert.match(await page.locator('#flow-title').evaluate(node => getComputedStyle(node).fontFamily),/Space Grotesk/);
        assert(await page.evaluate(() => document.fonts.check('600 32px "Space Grotesk"') && document.fonts.check('400 16px Manrope')));
      }
      await page.screenshot({path:out+`/step-2-${width}.png`,fullPage:true});
    }
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.locator('#step-back').click();
    assert.equal(await page.locator('#booking-step-1').evaluate(node => getComputedStyle(node).animationName),'none');
    assert.deepEqual(errors,[]);
    console.log('PASS: etapas, voltar, terceiro, OTP inválido, conflito, sessão, histórico, cancelamento, fontes locais, barra mobile e 375/768/1280/1440px.');
  } finally { await browser.close(); }
})().catch(error => {console.error(error);process.exitCode=1;});
