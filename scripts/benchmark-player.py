from playwright.sync_api import sync_playwright
import argparse
import json
import statistics

parser = argparse.ArgumentParser(description='Compare two locally served Veterok revisions using Chromium.')
parser.add_argument('before', help='Baseline site URL, e.g. http://127.0.0.1:3177')
parser.add_argument('after', help='Updated site URL, e.g. http://127.0.0.1:3081')
parser.add_argument('--chromium', default='/usr/bin/chromium')
args = parser.parse_args()
SITES = {'before': args.before.rstrip('/'), 'after': args.after.rstrip('/')}
COUNTS=[10,34,50,100]
SEED="""async () => {
  const {createGame,createElement}=await import('/js/model.js');
  const {games}=await import('/js/storage.js');
  const {saveImages,imageBlob}=await import('/js/images.js');
  const canvas=document.createElement('canvas');
  canvas.width=2304;canvas.height=1480;
  const ctx=canvas.getContext('2d');
  const src=ctx.createImageData(canvas.width,canvas.height);
  let seed=173;
  for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++){
    seed=(Math.imul(seed,1664525)+1013904223)|0;
    const i=(y*canvas.width+x)*4;
    const a=1-(((x-1120)/950)**2+((y-680)/425)**2);
    src.data[i]=169+(seed&31);src.data[i+1]=102+((seed>>>8)&31);src.data[i+2]=75+((seed>>>16)&31);
    src.data[i+3]=Math.min(255,Math.max(0,Math.round(a*1800)));
  }
  ctx.putImageData(src,0,0);
  const blob=await new Promise(r=>canvas.toBlob(r));
  const [{asset}]=await saveImages([{blob,name:'Перо'}]);
  for(const size of [10,34,50,100]){
    const game=createGame();
    game.id='perf-'+size;
    game.backdrop={kind:'transparent'};
    game.elements=Array.from({length:size},(_,i)=>({...createElement('dynamic'),id:'feather-'+i,asset,
      size:6+i%4,x:9+(i*19)%84,y:9+(i*13)%82,kinetics:{direction:'wander',sway:true,spin:true,speed:13,boundary:'bounce'}}));
    game.breath={...game.breath,count:3,mode:'field',grouping:'sequence',restart:true,effect:{kind:'fade',duration:.15}};
    game.audio.events.finish={ref:'builtin:applause'};
    await games.checkpoint(game).saved;
  }
  return {source:blob.size,game:(await imageBlob(asset)).size,original:(await imageBlob('original:'+asset))?.size};
}"""
TRACE="""(() => {
 const raf=window.requestAnimationFrame.bind(window);
 window.samples=[];window.appFrames=0;window.audioStarts=0;
 window.requestAnimationFrame = cb=>raf(t=>{window.appFrames++; if(samples.length<1200)samples.push(t);cb(t)});
 const start=AudioBufferSourceNode.prototype.start;
 AudioBufferSourceNode.prototype.start=function(...args){window.audioStarts++;return start.apply(this,args)};
})()"""
METRIC="""() => {
 const resources = [performance.getEntriesByType('navigation')[0], ...performance.getEntriesByType('resource')].filter(e=>e && e.name.startsWith('http'));
 const first = samples[0] ?? 0;
 const trace = [...new Set(samples)].filter(t=>t>=first+300 && t<=first+1600);
 const gaps=trace.slice(1).map((t,i)=>t-trace[i]).sort((a,b)=>a-b);
 return {ms:Math.round(first),requests:resources.length,httpBytes:resources.reduce((a,e)=>a+e.encodedBodySize,0),fps:trace.length>1?Math.round((trace.length-1)*1000/(trace.at(-1)-trace[0])):0,p95:gaps.length?Math.round(gaps[Math.ceil(gaps.length*.95)-1]):0,frames:window.appFrames};
}"""
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=args.chromium,args=['--no-sandbox','--autoplay-policy=no-user-gesture-required','--disable-backgrounding-occluded-windows'])
    results={}
    for version,site in SITES.items():
        context=browser.new_context(viewport={'width':1400,'height':920})
        p=context.new_page()
        context.add_init_script(TRACE)
        p.goto(site+'/game.html')
        weight=p.evaluate(SEED)
        runs=[]
        for count in COUNTS:
            samples=[]
            for run in range(3):
                page=context.new_page()
                session=context.new_cdp_session(page)
                session.send('Performance.enable')
                session.send('Network.enable')
                session.send('Network.setCacheDisabled',{'cacheDisabled':True})
                page.goto(f'{site}/game.html?embed=1&id=perf-{count}',wait_until='domcontentloaded')
                page.wait_for_function('appFrames >= 85',polling=50)
                stats=page.evaluate(METRIC)
                perf={i['name']:i['value'] for i in session.send('Performance.getMetrics')['metrics']}
                stats['heapMB']=round(perf['JSHeapUsedSize']/1048576,2)
                samples.append(stats)
                page.close()
            runs.append({'objects':count,**{key:statistics.median(sample[key] for sample in samples) for key in samples[0]}})
        host_session=context.new_cdp_session(p)
        host_session.send('Performance.enable')
        p.goto(site+'/tests/iframe-performance.html?'+'&'.join(f'id=perf-{n}' for n in COUNTS))
        for i in range(1,5):p.frame_locator(f'iframe:nth-of-type({i})').locator('.scene').wait_for(state='attached')
        frames=p.frames[1:]
        initial=[f.evaluate('appFrames') for f in frames]
        p.wait_for_timeout(850)
        delta=[f.evaluate('appFrames')-old for f,old in zip(frames,initial)]
        p.get_by_role('button',name='Слайд 2').click()
        p.wait_for_timeout(200)
        initial=[f.evaluate('appFrames') for f in frames]
        p.wait_for_timeout(850)
        next_delta=[f.evaluate('appFrames')-old for f,old in zip(frames,initial)]
        host_metrics={i['name']:i['value'] for i in host_session.send('Performance.getMetrics')['metrics']}
        frame_metrics=[frame.evaluate(METRIC) for frame in frames]
        if version=='after':
            f=p.frame_locator('iframe:nth-of-type(2)')
            new=frames[1]
            assert new.evaluate("getComputedStyle(document.documentElement).backgroundColor")=='rgba(0, 0, 0, 0)'
            assert new.evaluate("document.documentElement.scrollHeight === innerHeight")
            assert delta[0]>25 and all(n<=1 for n in delta[1:]),delta
            assert next_delta[1]>25 and next_delta[0]<=1,next_delta
            for _ in range(3):
                for i in range(3):
                    f.locator('.scene[aria-disabled=false]').wait_for()
                    f.locator('.scene').click(position={'x': 10, 'y': 10})
                    new.wait_for_function(
                        '(count) => document.querySelector("[data-progress]").textContent.includes(count + " из 3")',
                        arg=i + 1, polling=50
                    )
                f.get_by_role('button',name='Начать заново').click()
            p.wait_for_timeout(250)
            assert new.evaluate('audioStarts')>=3
            p.evaluate("document.querySelectorAll('iframe')[1].style.height='260px'")
            p.wait_for_timeout(100)
            assert new.evaluate("document.documentElement.scrollHeight === innerHeight")
        results[version]={'weights':weight,'runs':runs,'iframeFrames':delta,'afterSwitch':next_delta,
                'iframeRequests':sum(item['requests'] for item in frame_metrics),
                'iframeHttpBytes':sum(item['httpBytes'] for item in frame_metrics),
                'iframeHeapMB':round(host_metrics['JSHeapUsedSize']/1048576,2)}
        print(version,results[version],flush=True)
        context.close()
    print(json.dumps(results,ensure_ascii=False,indent=2))
