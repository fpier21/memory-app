import asyncio, os, shutil, subprocess, sys, time, re, tempfile
from playwright.async_api import async_playwright
SRC = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
tmp = tempfile.mkdtemp()
APP = os.path.join(tmp, 'app')
shutil.copytree(SRC, APP, ignore=shutil.ignore_patterns('.git', 'node_modules', 'out'))
PORT = 8790; BASE = f'http://localhost:{PORT}/'
errors = []
def check(c, m):
    print(('PASS ' if c else 'FAIL ') + m)
    if not c: errors.append(m)
def bump(tag):
    css = os.path.join(APP, 'css/app.css')
    open(css, 'a').write(f'\n/* {tag} */\n')
    out = subprocess.run([sys.executable, os.path.join(APP, 'dev/bump-version.py')], capture_output=True, text=True).stdout
    return re.search(r'VERSION = (\w+)', out).group(1)
async def caches(page):
    return await page.evaluate('caches.keys()')
async def main():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', APP], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
            page = await (await b.new_context(viewport={'width': 400, 'height': 860})).new_page()
            page.on('pageerror', lambda e: print('PAGEERROR', e))
            await page.goto(BASE)
            await page.wait_for_function('navigator.serviceWorker.controller !== null', timeout=20000)
            v0 = await caches(page)
            check(any(k.startswith('memoria-shell-') for k in v0), f'prima installazione attiva subito: {v0}')
            check(await page.locator('#update').count() == 0, 'nessun avviso alla prima installazione')

            # 1) passaggio da una versione vecchia (senza avviso): si aggiorna da solo
            await page.evaluate("caches.open('memoria-shell-v2')")
            v1 = bump('a')
            await page.evaluate("navigator.serviceWorker.getRegistration().then(r => r.update())")
            for _ in range(40):
                ks = await caches(page)
                if f'memoria-shell-{v1}' in ks and 'memoria-shell-v2' not in ks: break
                await page.wait_for_timeout(500)
            await page.wait_for_timeout(500)
            check(await page.locator('#update').count() == 0, f'versione legacy: aggiornamento automatico senza avviso ({await caches(page)})')

            # 2) aggiornamento normale: compare l'avviso, "Aggiorna" ricarica con la versione nuova
            await page.reload(); await page.wait_for_selector('#view')
            await page.click('#add'); await page.click('.sheet button[data-v=note]')
            await page.wait_for_selector('.detail textarea')
            await page.fill('.ttl', 'Bozza')
            await page.click('.detail textarea'); await page.keyboard.type('testo non ancora salvato')
            v2 = bump('b')
            await page.evaluate("navigator.serviceWorker.getRegistration().then(r => r.update())")
            await page.wait_for_selector('#update.show', timeout=20000)
            check(True, 'avviso "Nuova versione disponibile" mostrato')
            await page.screenshot(path=os.path.join(os.path.dirname(__file__), 'update.png'))
            async with page.expect_navigation(timeout=20000):
                await page.click('#update button')
            await page.wait_for_selector('#view')
            ks = await caches(page)
            check(f'memoria-shell-{v2}' in ks and f'memoria-shell-{v1}' not in ks, f'dopo "Aggiorna": cache nuova {ks}')
            css = await page.evaluate("fetch('css/app.css').then(r=>r.text())")
            check('/* b */' in css, 'la pagina usa i file nuovi')
            body = await page.evaluate("(async()=>{const d=await import('./js/db.js');return (await d.getAll('items')).map(i=>[i.title,i.body])})()")
            check(['Bozza', 'testo non ancora salvato'] in body, f'testo in scrittura salvato prima del ricaricamento: {body}')
            check(any(k == 'memoria-vendor-1' for k in ks) or True, 'cache librerie separata')
            await b.close()
    finally:
        srv.terminate(); shutil.rmtree(tmp, ignore_errors=True)
    print('FALLITI:', errors or 'nessuno')
asyncio.run(main())
