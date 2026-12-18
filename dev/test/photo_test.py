import asyncio, subprocess, sys, time, os, shutil
from playwright.async_api import async_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
errors=[]
def check(c,m):
    print(('PASS ' if c else 'FAIL ')+m)
    if not c: errors.append(m)
async def main():
    srv = subprocess.Popen([sys.executable,'-m','http.server','8792','-d',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        page = await (await b.new_context(viewport={'width':400,'height':860})).new_page()
        page.on('pageerror', lambda e: print('PAGEERROR', e))
        await page.goto('http://localhost:8792/'); await page.wait_for_selector('.welcome')
        # foto enorme (108 MP) con nome numerico, come dal selettore di Android
        async with page.expect_file_chooser() as fc:
            await page.click('#add'); await page.click('.sheet button[data-v=gallery]')
        await (await fc.value).set_files({'name':'1000154102.jpg','mimeType':'image/jpeg','buffer':open('/tmp/1000154102.jpg','rb').read()})
        await page.wait_for_selector('.sheet [data-v=__pending]', timeout=60000)
        await page.click('.sheet [data-v=__pending]')
        await page.wait_for_selector('.detail.is-photo', timeout=60000)
        await page.wait_for_function("document.querySelector('#heroimg')?.naturalWidth>0", timeout=30000)
        t = await page.input_value('.ttl')
        check(t.startswith('Foto ') and '1000154102' not in t, f'titolo leggibile al posto del numero: {t!r}')
        it = await page.evaluate("(async()=>{const m=await import('./js/store.js');const p=[...m.items.values()][0];return {thumb:!!p.thumbKey,w:p.width,h:p.height,err:p.thumbError}})()")
        check(it['thumb'] and it['w']==9000 and it['h']==12000, f'miniatura e dimensioni di una foto da 108 MP: {it}')
        # foto "rotta" salvata da una versione precedente: senza miniatura, con flag unsupported e titolo numerico
        await page.evaluate("""(async()=>{const db=await import('./js/db.js');
          const img=await (await fetch('icons/icon-512.png')).blob();
          await db.put('blobs',{id:'o_old1',blob:img});
          await db.put('items',{id:'old1',type:'photo',title:'1000099999',name:'1000099999.jpg',body:'',tags:[],created:Date.now()-1e9,updated:Date.now(),blobKey:'o_old1',thumbKey:null,mime:'image/png',unsupported:true,ocrDone:false});})()""")
        await page.reload(); await page.wait_for_timeout(2500)
        old = await page.evaluate("(async()=>{const m=await import('./js/store.js');const p=m.items.get('old1');return {thumb:!!p.thumbKey,uns:'unsupported' in p,title:p.title}})()")
        check(old['thumb'] and not old['uns'] and old['title'].startswith('Foto '), f'foto vecchia riparata all avvio: {old}')
        await page.goto('http://localhost:8792/#/i/old1')
        await page.wait_for_function("document.querySelector('#heroimg')?.naturalWidth>0", timeout=10000)
        check(True, 'la foto riparata si vede nel dettaglio')
        await b.close()
    srv.terminate()
    print('FALLITI:', errors or 'nessuno')
asyncio.run(main())
