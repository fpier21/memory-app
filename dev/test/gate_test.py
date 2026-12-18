import asyncio, subprocess, sys, time, os
from playwright.async_api import async_playwright
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
async def main():
    srv = subprocess.Popen([sys.executable,'-m','http.server','8793','-d',ROOT],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(1)
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        page = await (await b.new_context()).new_page()
        page.on('pageerror', lambda e: print('PAGEERROR', e))
        await page.goto(f'http://localhost:8793/'); await page.wait_for_selector('#view')
        r = await page.evaluate("""(async()=>{
          const st=await import('./js/store.js'); const se=await import('./js/search.js');
          // vettori sintetici: q = e0; similarità desiderata s -> v = s*e0 + sqrt(1-s^2)*e_k
          const D=64; const unit=(k)=>{const v=new Float32Array(D); v[k]=1; return v};
          const mk=(s,k)=>{const v=new Float32Array(D); v[0]=s; v[1+(k%(D-1))]=Math.sqrt(1-s*s); return v};
          const q=unit(0); const out={};
          // 1) 240 note scollegate (0.74–0.82) + 2 pertinenti (0.87, 0.85)
          for(let i=0;i<240;i++){const n=await st.createNote({title:'rumore '+i,body:'caporetto sprint '+i}); await se.setVec('txt',n.id,mk(0.74+0.08*((i*37)%100)/100,i));}
          const a=await st.createNote({title:'Tramonto a Livorno',body:'sole sul mare'}); await se.setVec('txt',a.id,mk(0.87,3));
          const c=await st.createNote({title:'Sera in spiaggia',body:'cielo arancione'}); await se.setVec('txt',c.id,mk(0.865,5));
          out.txt=se.search('zzzz',{txt:q}).map(r=>r.item.title);
          // 2) 10 foto: nessuna pertinente (0–0.06) -> nessun risultato
          const ph=[]; for(let i=0;i<10;i++){const n=await st.createNote({title:'foto '+i}); ph.push(n); await se.setVec('img',n.id,mk(0.06*i/9,i+10));}
          out.imgNone=se.search('zzzz',{img:q}).map(r=>r.item.title);
          await se.setVec('img',ph[5].id,mk(0.08,41));
          const w=se.search('zzzz',{img:q}); out.weak=[w.map(r=>r.item.title), w.weak.map(i=>i.title)];
          await se.setVec('img',ph[5].id,mk(0.03,41));
          // 3) una foto pertinente (0.14)
          await se.setVec('img',ph[3].id,mk(0.14,40));
          out.imgOne=se.search('zzzz',{img:q}).map(r=>r.item.title);
          // 4) parole esatte prima di tutto
          out.mixed=se.search('livorno',{txt:q,img:q}).map(r=>r.item.title).slice(0,4);
          return out})()""")
        for k,v in r.items(): print(k, v)
        await b.close()
    srv.terminate()
asyncio.run(main())
