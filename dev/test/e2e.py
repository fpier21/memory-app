import asyncio, json, os, subprocess, sys, time, zipfile, io
from playwright.async_api import async_playwright

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
FIX = os.path.abspath(os.path.join(os.path.dirname(__file__), 'fixtures'))
OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), 'out'))
os.makedirs(OUT, exist_ok=True)
PORT = 8765
BASE = f'http://localhost:{PORT}/'

errors = []
def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg)
    if not cond: errors.append(msg)

async def main():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', ROOT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
            ctx = await b.new_context(viewport={'width': 400, 'height': 860}, device_scale_factor=2, accept_downloads=True, locale='it-IT')
            page = await ctx.new_page()
            logs = []
            page.on('console', lambda m: logs.append(f'{m.type}: {m.text}'))
            page.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
            await page.goto(BASE)
            await page.wait_for_selector('.welcome')
            check(True, 'avvio e schermata di benvenuto')
            await page.screenshot(path=f'{OUT}/01-vuoto.png')

            # service worker attivo
            await page.wait_for_function('navigator.serviceWorker.controller !== null || (location.reload(), false)', timeout=15000)
            await page.wait_for_selector('#view')
            sw = await page.evaluate('navigator.serviceWorker.controller ? navigator.serviceWorker.controller.scriptURL : null')
            check(sw and sw.endswith('sw.js'), f'service worker attivo ({sw})')

            # --- nuova nota con link e tag
            await page.click('#add')
            await page.click('.sheet button[data-v=note]')
            await page.wait_for_selector('.detail textarea')
            await page.fill('.ttl', 'Viaggio in Toscana')
            await page.click('.detail textarea')
            await page.keyboard.type('Giornata al mare. #viaggi #estate\nCollegata a [[Idea')
            await page.wait_for_timeout(300)
            sugg = await page.inner_text('.suggest')
            check('Crea' in sugg, f'suggerimento [[ mostra "Crea" (nessuna nota ancora): {sugg!r}')
            await page.keyboard.type(' futura]]\n- [ ] prenotare hotel\n- [x] comprare biglietti')
            await page.wait_for_timeout(800)
            await page.click('.toolbar .mode')
            await page.wait_for_selector('.md.on')
            html = await page.inner_html('.md')
            check('class="tag"' in html and 'class="wl missing"' in html, 'markdown: tag e link a nota inesistente')
            check(html.count('type="checkbox"') == 2, 'checkbox delle liste')
            await page.click('.md input[type=checkbox] >> nth=0')
            await page.wait_for_timeout(700)
            body = await page.evaluate("(async()=>{const m=await import('./js/store.js');return [...m.items.values()].find(i=>i.title==='Viaggio in Toscana').body})()")
            check('- [x] prenotare hotel' in body, 'spuntare una checkbox aggiorna la nota')
            await page.screenshot(path=f'{OUT}/02-nota.png')

            # --- link a nota mancante: crea
            await page.click('a.wl.missing')
            await page.wait_for_selector('.detail .editor.on')
            t = await page.input_value('.ttl')
            check(t == 'Idea futura', f'tocco su link mancante crea la nota ({t})')
            await page.click('.detail textarea')
            await page.keyboard.type('Torna a [[Viaggio in Toscana]]')
            await page.wait_for_timeout(800)

            # --- foto dalla galleria
            await page.goto(BASE + '#/')
            await page.wait_for_selector('.grid')
            async with page.expect_file_chooser() as fc_info:
                await page.click('#add')
                await page.click('.sheet button[data-v=gallery]')
            fc = await fc_info.value
            await fc.set_files([f'{FIX}/tramonto.jpg', f'{FIX}/scontrino.jpg'])
            await page.wait_for_selector('.sheet [data-v=__pending]', timeout=20000)
            await page.click('.sheet [data-v=__pending]')
            await page.wait_for_function("document.querySelectorAll('.card.photo').length===2", timeout=20000)
            check(True, 'due foto aggiunte e mostrate')
            ph = await page.evaluate("(async()=>{const m=await import('./js/store.js');const p=[...m.items.values()].find(i=>i.name==='tramonto.jpg');return {takenAt:p.takenAt,gps:p.gps,camera:p.camera,w:p.width,thumb:!!p.thumbKey}})()")
            check(ph['takenAt'] and ph['gps'] and abs(ph['gps']['lat'] - 43.77) < 0.01 and ph['camera'] == 'Google Pixel 8' and ph['w'] == 1600 and ph['thumb'], f'EXIF letto: {ph}')
            # duplicato
            async with page.expect_file_chooser() as fc_info:
                await page.click('#add'); await page.click('.sheet button[data-v=gallery]')
            await (await fc_info.value).set_files([f'{FIX}/tramonto.jpg'])
            await page.wait_for_timeout(1500)
            n = await page.evaluate("(async()=>{const m=await import('./js/store.js');return [...m.items.values()].filter(i=>i.type==='photo').length})()")
            check(n == 2, 'foto duplicata non aggiunta due volte')
            await page.goto(BASE + '#/')
            await page.wait_for_selector('.card.photo img[src]')
            await page.wait_for_timeout(500)
            await page.screenshot(path=f'{OUT}/03-home-foto.png')

            # --- dettaglio foto e collegamento a nota
            await page.click('.card.photo >> nth=0')
            await page.wait_for_selector('.detail.is-photo')
            await page.wait_for_function("document.querySelector('#heroimg')?.naturalWidth>0")
            await page.click('.toolbar .link')
            await page.click('.sheet .picklist button:has(b:text-is("Viaggio in Toscana"))')
            await page.wait_for_timeout(700)
            try:
                await page.wait_for_function("document.querySelector('.rel').innerText.toLowerCase().includes('citato in')", timeout=5000)
            except Exception:
                await page.screenshot(path=f'{OUT}/dbg.png', full_page=True)
                print('REL', await page.inner_text('.rel'))
                print(await page.evaluate("(async()=>{const m=await import('./js/store.js');return [...m.items.values()].map(i=>[i.type,i.title,i.body])})()"))
                print('\n'.join(logs[-15:]))
                raise
            rel = await page.inner_text('.rel')
            check('citato in' in rel.lower() and 'Viaggio in Toscana' in rel, 'foto collegata: backlink visibile')
            await page.screenshot(path=f'{OUT}/04-foto.png', full_page=True)

            # rinomina foto -> link aggiornato
            await page.fill('.ttl', 'Tramonto a Livorno')
            await page.dispatch_event('.ttl', 'change')
            await page.wait_for_timeout(1200)
            body = await page.evaluate("(async()=>{const m=await import('./js/store.js');return [...m.items.values()].find(i=>i.title==='Viaggio in Toscana').body})()")
            check('![[Tramonto a Livorno]]' in body, 'rinominare aggiorna i link nelle note')

            # --- import Keep
            await page.goto(BASE + '#/altro')
            await page.wait_for_selector('#keep', state='attached')
            await page.set_input_files('#keep', f'{FIX}/takeout.zip')
            await page.wait_for_function("document.querySelector('.imp-status').textContent.startsWith('Fatto')", timeout=20000)
            st = await page.inner_text('.imp-status')
            check('3' in st and '1' in st, f'import Keep: {st}')
            keep = await page.evaluate("""(async()=>{const m=await import('./js/store.js');const a=[...m.items.values()];
              const s=a.find(i=>i.title==='Spesa'); const idea=a.find(i=>i.title==='Idea app'); const r=a.find(i=>i.body&&i.body.startsWith('Ricetta'));
              return {spesa:s&&s.body, tags:s&&s.tags, pinned:s&&s.pinned, idea:idea&&idea.body, ideaTags:idea&&idea.tags, ricetta:r&&r.title, trashed:!!a.find(i=>i.title==='Vecchia')}})()""")
            check(keep['spesa'] and '- [x] zucchine' in keep['spesa'] and keep['tags'] == ['casa'] and keep['pinned'], f'Keep lista/etichette/fissata: {keep["spesa"]!r} {keep["tags"]}')
            check(keep['idea'] and '![[Idea app – foto 1]]' in keep['idea'] and '[Obsidian](https://obsidian.md)' in keep['idea'], f'Keep allegato+link: {keep["idea"]!r}')
            check(keep['ideaTags'] == ['progetti', 'idee-belle', 'archivio-keep'], f'Keep tag: {keep["ideaTags"]}')
            check(keep['ricetta'] and keep['ricetta'].startswith('Ricetta'), f'titolo da prima riga: {keep["ricetta"]}')
            check(not keep['trashed'], 'note nel cestino ignorate')
            await page.set_input_files('#keep', f'{FIX}/takeout.zip')
            await page.wait_for_function("document.querySelector('.imp-status').textContent.includes('già presenti')", timeout=20000)
            check(True, 'reimport Keep: niente doppioni')
            await page.screenshot(path=f'{OUT}/05-altro.png', full_page=True)

            # --- ricerca full-text
            await page.goto(BASE + '#/cerca')
            await page.fill('.searchbar input', 'zucchin')
            await page.wait_for_timeout(700)
            res = await page.inner_text('#results')
            check('Spesa' in res and 'Ricetta' in res, f'ricerca prefisso "zucchin"')
            await page.fill('.searchbar input', 'toscána')
            await page.wait_for_timeout(700)
            res = await page.inner_text('#results')
            check('Viaggio in Toscana' in res, 'ricerca ignora accenti')
            await page.screenshot(path=f'{OUT}/06-cerca.png')

            # --- tag view
            await page.goto(BASE + '#/tag/viaggi')
            await page.wait_for_selector('.card')
            check('Viaggio in Toscana' in await page.inner_text('#view'), 'vista per tag')

            # --- share target (POST come farebbe Android)
            r = await page.evaluate("""(async()=>{
              const fd=new FormData(); fd.append('title','Articolo'); fd.append('text','Da leggere: guida al compost'); fd.append('url','https://example.com/compost');
              const res=await fetch('./share-target',{method:'POST',body:fd,redirect:'manual'}); return res.type+' '+res.status})()""")
            await page.goto(BASE + '?shared=1')
            await page.wait_for_selector('.detail')
            t = await page.input_value('.ttl')
            bd = await page.input_value('.detail textarea')
            check(t == 'Articolo' and 'https://example.com/compost' in bd, f'condivisione di testo → nota ({r}; {t})')
            r = await page.evaluate("""(async()=>{
              const img=await (await fetch('./icons/icon-512.png')).blob();
              const fd=new FormData(); fd.append('media', new File([img],'condivisa.png',{type:'image/png'}));
              const res=await fetch('./share-target',{method:'POST',body:fd,redirect:'manual'}); return res.status})()""")
            await page.goto(BASE + '?shared=1')
            await page.wait_for_selector('.sheet [data-v=__pending]', timeout=15000)
            await page.click('.sheet [data-v=__pending]')
            await page.wait_for_selector('.detail.is-photo')
            check(await page.input_value('.ttl') == 'condivisa', 'condivisione di immagine → foto')

            # --- grafo
            await page.goto(BASE + '#/grafo')
            await page.wait_for_timeout(2500)
            await page.screenshot(path=f'{OUT}/07-grafo.png')

            # --- OCR (tesseract in locale)
            ocr = None
            for _ in range(60):
                ocr = await page.evaluate("(async()=>{const m=await import('./js/store.js');const p=[...m.items.values()].find(i=>i.name==='scontrino.jpg');return p&&p.ocrDone?(p.ocr||''):null})()")
                if ocr is not None: break
                await page.wait_for_timeout(1000)
            check(ocr is not None and 'TOTALE' in ocr.upper() and 'MARIO' in ocr.upper(), f'OCR scontrino: {(ocr or "")[:80]!r}')
            tr = await page.evaluate("(async()=>{const m=await import('./js/store.js');const p=[...m.items.values()].find(i=>i.name==='tramonto.jpg');return [p.ocrDone,p.ocr]})()")
            check(tr[0] and not tr[1], f'OCR su foto senza testo non aggiunge rumore: {tr}')
            await page.goto(BASE + '#/cerca')
            await page.fill('.searchbar input', 'bistecca')
            await page.wait_for_timeout(700)
            check('.card.photo' and await page.locator('#results .card.photo').count() >= 1, 'ricerca trova il testo dentro la foto')

            # --- export e reimport in un profilo pulito
            await page.goto(BASE + '#/altro')
            async with page.expect_download() as dl_info:
                await page.click('#export')
            dl = await dl_info.value
            zpath = f'{OUT}/backup.zip'
            await dl.save_as(zpath)
            with zipfile.ZipFile(zpath) as z:
                names = z.namelist()
                viaggio = z.read('Memoria/Viaggio in Toscana.md').decode()
            check(any(n.startswith('Memoria/allegati/') for n in names) and 'tags:' in viaggio and '#viaggi' in viaggio, f'export: {len(names)} file, frontmatter ok')
            print('\n'.join(sorted(names)))

            ctx2 = await b.new_context(viewport={'width': 400, 'height': 860})
            p2 = await ctx2.new_page()
            await p2.goto(BASE + '#/altro')
            await p2.wait_for_selector('#files', state='attached')
            await p2.set_input_files('#files', zpath)
            await p2.wait_for_function("document.querySelector('.imp2-status').textContent.startsWith('Fatto')", timeout=30000)
            print('reimport:', await p2.inner_text('.imp2-status'))
            st2 = await p2.evaluate("""(async()=>{const m=await import('./js/store.js');const a=[...m.items.values()];
              const v=a.find(i=>i.title==='Viaggio in Toscana'); const t=a.find(i=>i.title==='Tramonto a Livorno');
              return {n:a.length, photos:a.filter(i=>i.type==='photo').length, link: v && m.findByTitle('Tramonto a Livorno') && v.body.includes('![[Tramonto a Livorno]]'), back: t? m.backlinks(t).map(x=>x.title):null}})()""")
            n1 = await page.evaluate("(async()=>{const m=await import('./js/store.js');return m.items.size})()")
            check(st2['n'] == n1 and st2['link'] and st2['back'] == ['Viaggio in Toscana'], f'backup → ripristino completo: {st2} (originale {n1})')

            # --- ricerca semantica: senza rete verso Hugging Face deve fallire con un messaggio chiaro
            await page.goto(BASE + '#/altro')
            await page.click('#ai-on')
            await page.wait_for_selector('.ai-status .err, .ai-status .dot.ok', timeout=60000)
            msg = await page.inner_text('.ai-status')
            print('AI:', msg[:160].replace('\n', ' '))
            ok = await page.locator('.ai-status .dot.ok').count() == 1
            check(ok or await page.locator('#ai-on').count() == 1, 'modelli attivati, oppure errore gestito con pulsante Riprova')

            bad = [l for l in logs if ('error' in l.lower() and 'huggingface' not in l.lower() and 'failed to fetch' not in l.lower() and 'err_' not in l.lower())]
            print('\n'.join(logs[-25:]))
            check(not [l for l in logs if l.startswith('PAGEERROR')], 'nessun errore JS non gestito')
            await b.close()
    finally:
        srv.terminate()
    print('\nFALLITI:', errors if errors else 'nessuno')

asyncio.run(main())
