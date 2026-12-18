import asyncio, subprocess, sys, time, glob, os, shutil
from playwright.async_api import async_playwright
# Import di molte foto grandi: dalla galleria (con un file rotto) e da "Condividi" (con doppioni).
# Le foto di prova si creano con: vedi in fondo a questo file (/tmp/bulk).
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
FILES = sorted(glob.glob('/tmp/bulk/IMG_*.jpg'))
errors = []
def check(c, m):
    print(('PASS ' if c else 'FAIL ') + m)
    if not c: errors.append(m)
COUNT = "(async()=>{const m=await import('./js/store.js');return m.items.size})()"
async def main():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8800', '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); time.sleep(1)
    tmpdir = os.path.join(ROOT, '_bulk')
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
            page = await (await b.new_context(viewport={'width': 400, 'height': 860})).new_page()
            page.on('pageerror', lambda e: print('PAGEERROR', e))
            await page.goto('http://localhost:8800/'); await page.wait_for_selector('.welcome')
            t = time.time()
            async with page.expect_file_chooser() as fc:
                await page.click('#add'); await page.click('.sheet button[data-v=gallery]')
            await (await fc.value).set_files(FILES[:30] + ['/tmp/bulk/rotta.jpg'])
            await page.wait_for_selector('.progress-panel', timeout=10000)
            os.makedirs('out', exist_ok=True); await page.screenshot(path='out/progress.png')
            await page.wait_for_selector('.sheet .tagq', timeout=300000)
            print(f'import galleria: {time.time()-t:.1f}s')
            n = await page.evaluate(COUNT)
            check(n == 30, f'30 foto importate su 30 valide ({n})')
            txt = await page.inner_text('.sheet')
            check('1 non importata' in txt and 'rotta.jpg' in txt, f'il file rotto è segnalato, gli altri entrano: {txt[:140]!r}')
            await page.click('.sheet [data-v=__pending]')
            # condivisione di 20 foto, di cui 5 già presenti (come un album intero dalla galleria)
            os.makedirs(tmpdir, exist_ok=True)
            names = []
            for f in FILES[25:45]:
                shutil.copy(f, os.path.join(tmpdir, os.path.basename(f))); names.append('/_bulk/' + os.path.basename(f))
            await page.evaluate("async(n)=>{const fd=new FormData(); for (const u of n){const r=await fetch(u); fd.append('media', new File([await r.blob()], u.split('/').pop(), {type:'image/jpeg'}));} await fetch('./share-target',{method:'POST',body:fd,redirect:'manual'})}", names)
            t = time.time()
            await page.goto('http://localhost:8800/?shared=1')
            await page.wait_for_selector('.sheet .tagq', timeout=300000)
            txt = await page.inner_text('.sheet')
            check('5 erano già presenti' in txt and '15 foto' in txt, f'doppioni segnalati: {txt[:120]!r}')
            print(f'import condiviso: {time.time()-t:.1f}s')
            n = await page.evaluate(COUNT)
            check(n == 45, f'condivisione di 20 (15 nuove, 5 doppie): totale 45 ({n})')
            inbox = await page.evaluate("(async()=>{const d=await import('./js/db.js');return (await d.getAll('inbox')).length})()")
            check(inbox == 0, "casella delle condivisioni svuotata dopo l'import")
            await b.close()
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)
        srv.terminate()
    print('FALLITI:', errors or 'nessuno')
asyncio.run(main())
