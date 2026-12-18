import asyncio, subprocess, sys, time, os
from playwright.async_api import async_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
FIX = os.path.join(os.path.dirname(__file__), 'fixtures')
OUT = os.path.join(os.path.dirname(__file__), 'out'); os.makedirs(OUT, exist_ok=True)
errors = []
def check(c, m):
    print(('PASS ' if c else 'FAIL ') + m)
    if not c: errors.append(m)
JS_TAGS = "(async()=>{const m=await import('./js/store.js');return Object.fromEntries([...m.items.values()].map(i=>[i.name||i.title, m.allTags(i)]))})()"
async def main():
    from PIL import Image
    for i, c in enumerate([(200, 40, 40), (40, 90, 200), (240, 200, 30), (30, 150, 80)]):
        Image.new('RGB', (300 + i, 200), c).save(f'/tmp/col{i}.jpg')
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8798', '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        page = await (await b.new_context(viewport={'width': 400, 'height': 860}, has_touch=True)).new_page()
        page.on('pageerror', lambda e: print('PAGEERROR', e)); page.on('dialog', lambda d: asyncio.ensure_future(d.accept()))
        await page.goto('http://localhost:8798/'); await page.wait_for_selector('.welcome')
        # import di più foto → proposta raccolta
        async with page.expect_file_chooser() as fc:
            await page.click('#add'); await page.click('.sheet button[data-v=gallery]')
        await (await fc.value).set_files([f'/tmp/col{i}.jpg' for i in range(4)])
        await page.wait_for_selector('.sheet .tagq', timeout=20000)
        await page.fill('.sheet .tagq', 'Quadri')
        await page.keyboard.press('Enter')   # aggiunge la raccolta scelta
        await page.keyboard.press('Enter')   # conferma
        await page.wait_for_function("location.hash==='#/tag/quadri'", timeout=10000)
        await page.wait_for_function("document.querySelectorAll('.card.photo').length===4", timeout=10000)
        check(True, 'import multiplo → raccolta "quadri" con 4 foto')
        # dettaglio: aggiungi/togli tag
        await page.click('.card.photo >> nth=0'); await page.wait_for_selector('.tagrow')
        check('#quadri' in await page.inner_text('.tagrow'), 'la scheda mostra il tag')
        await page.click('.tadd'); await page.fill('.sheet .tagq', 'viaggio parigi'); await page.click('.sheet .taglist button >> nth=0')
        await page.wait_for_function("document.querySelector('.tagrow').innerText.includes('viaggio-parigi')", timeout=5000)
        check(True, 'aggiunto tag dalla scheda (nome normalizzato)')
        await page.click('.tchip button[data-rm="quadri"]')
        await page.wait_for_function("!document.querySelector('.tagrow').innerText.includes('quadri')", timeout=5000)
        check(True, 'tolto tag dalla scheda')
        # tag scritto nel testo: si toglie anche dal testo
        await page.click('.toolbar .mode'); await page.fill('.detail textarea', 'bella giornata #estate al mare'); await page.click('.toolbar .mode')
        await page.wait_for_function("document.querySelector('.tagrow').innerText.includes('estate')", timeout=5000)
        await page.click('.tchip button[data-rm="estate"]'); await page.wait_for_timeout(500)
        body = await page.evaluate("(async()=>{const m=await import('./js/store.js');return [...m.items.values()].find(i=>m.allTags(i).includes('viaggio-parigi')).body})()")
        check('#estate' not in body and 'bella giornata' in body, f'togliere un #tag lo toglie dal testo: {body!r}')
        # selezione multipla con pressione lunga
        await page.goto('http://localhost:8798/#/foto'); await page.wait_for_selector('.card.photo')
        box = await page.locator('.card.photo >> nth=1').bounding_box()
        await page.mouse.move(box['x'] + 20, box['y'] + 20); await page.mouse.down(); await page.wait_for_timeout(650); await page.mouse.up()
        await page.wait_for_selector('#selbar')
        await page.click('.card.photo >> nth=2')
        n = await page.inner_text('#selbar .n')
        check('2 selezionate' in n, f'pressione lunga + tocco: {n}')
        await page.click('#selbar [data-a=tag]'); await page.fill('.sheet .tagq', 'mare'); await page.keyboard.press('Enter')
        await page.wait_for_timeout(800)
        t = await page.evaluate(JS_TAGS)
        check(sum('mare' in v for v in t.values()) == 2, f'2 foto aggiunte a #mare: {t}')
        check(await page.locator('#selbar').count() == 0, 'selezione chiusa dopo l\'azione')
        # raccolte
        await page.goto('http://localhost:8798/#/raccolte'); await page.wait_for_selector('.albums')
        txt = await page.inner_text('.albums')
        check('quadri' in txt and 'mare' in txt and 'viaggio-parigi' in txt, 'pagina Raccolte con gli album')
        await page.wait_for_timeout(600); await page.screenshot(path=f'{OUT}/raccolte.png')
        # rinomina e elimina
        await page.goto('http://localhost:8798/#/tag/quadri'); await page.wait_for_selector('.viewbar [data-a=menu]')
        await page.click('.viewbar [data-a=menu]'); await page.click('.sheet [data-v=ren]')
        await page.fill('.sheet .askq', 'quadri astratti'); await page.keyboard.press('Enter')
        await page.wait_for_function("location.hash.includes('quadri-astratti')", timeout=5000)
        t = await page.evaluate(JS_TAGS)
        check(sum('quadri-astratti' in v for v in t.values()) == 3 and not any('quadri' in v for v in t.values()), f'rinomina raccolta: {t}')
        await page.screenshot(path=f'{OUT}/raccolta.png')
        await page.click('.viewbar [data-a=menu]'); await page.click('.sheet [data-v=drop]'); await page.wait_for_function("location.hash==='#/raccolte'", timeout=5000)
        t = await page.evaluate(JS_TAGS)
        check(not any('quadri-astratti' in v for v in t.values()) and len(t) == 4, 'elimina raccolta: tag tolto, foto rimaste')
        # nuova raccolta da Raccolte → scelta foto
        await page.click('[data-a=new]'); await page.fill('.sheet .tagq', 'colori'); await page.keyboard.press('Enter')
        await page.wait_for_selector('#selbar [data-a=tagnew]', timeout=5000)
        await page.click('.card.photo >> nth=0'); await page.click('.card.photo >> nth=3')
        await page.click('#selbar [data-a=tagnew]')
        await page.wait_for_function("location.hash==='#/tag/colori'", timeout=5000)
        check(await page.locator('.card.photo').count() == 2, 'nuova raccolta: scegli le foto e vengono aggiunte')
        # import saltando la raccolta → In attesa; poi sistemazione
        for i in range(2): Image.new('RGB', (310 + i, 210), (100 + i * 50, 60, 160)).save(f'/tmp/pend{i}.jpg')
        await page.goto('http://localhost:8798/#/')
        async with page.expect_file_chooser() as fc:
            await page.click('#add'); await page.click('.sheet button[data-v=gallery]')
        await (await fc.value).set_files(['/tmp/pend0.jpg', '/tmp/pend1.jpg'])
        await page.wait_for_selector('.sheet [data-v=__pending]', timeout=20000)
        await page.click('.sheet [data-v=__pending]')
        await page.wait_for_function("location.hash==='#/tag/in-attesa'", timeout=10000)
        check(await page.locator('.card.photo').count() == 2 and 'In attesa' in await page.inner_text('#title'), 'senza raccolta → "In attesa"')
        await page.goto('http://localhost:8798/#/'); await page.wait_for_selector('.pending-banner')
        check('2 foto in attesa' in await page.inner_text('.pending-banner'), 'avviso in home')
        await page.screenshot(path=f'{OUT}/home-attesa.png')
        await page.goto('http://localhost:8798/#/tag/in-attesa'); await page.wait_for_selector('.viewbar [data-a=sel]')
        await page.click('.viewbar [data-a=sel]'); await page.click('.card.photo >> nth=0')
        await page.click('#selbar [data-a=tag]'); await page.fill('.sheet .tagq', 'viola'); await page.keyboard.press('Enter')
        await page.wait_for_timeout(900)
        t = await page.evaluate(JS_TAGS)
        moved = [k for k, v in t.items() if k.startswith('pend') and 'viola' in v]
        check(len(moved) == 1 and 'in-attesa' not in t[moved[0]] and sum('in-attesa' in v for v in t.values()) == 1, f'dare una raccolta toglie da "In attesa": {t}')
        # condivisione di più foto dalla galleria
        await page.evaluate("""(async()=>{const fd=new FormData();
          for (const n of ['a','b','c']) { const c=document.createElement('canvas'); c.width=50+n.charCodeAt(0); c.height=40; const x=c.getContext('2d'); x.fillStyle='#'+(n.charCodeAt(0)*99999).toString(16).slice(0,6); x.fillRect(0,0,c.width,40);
            const bl=await new Promise(r=>c.toBlob(r,'image/jpeg')); fd.append('media', new File([bl], n+'.jpg', {type:'image/jpeg'})); }
          await fetch('./share-target',{method:'POST',body:fd,redirect:'manual'})})()""")
        await page.goto('http://localhost:8798/?shared=1')
        await page.wait_for_selector('.sheet .tagq', timeout=15000)
        await page.fill('.sheet .tagq', 'condivise'); await page.keyboard.press('Enter'); await page.keyboard.press('Enter')
        await page.wait_for_function("location.hash==='#/tag/condivise'", timeout=10000)
        check(await page.locator('.card.photo').count() == 3, 'album condiviso dalla galleria → raccolta')
        await b.close()
    srv.terminate()
    print('FALLITI:', errors or 'nessuno')
asyncio.run(main())
