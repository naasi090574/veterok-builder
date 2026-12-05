from playwright.sync_api import sync_playwright, expect
from urllib.parse import urlparse, parse_qs
from hashlib import sha256
import argparse
import json

parser = argparse.ArgumentParser(description='Exercise the Veterok frontend against a mock Supabase API.')
parser.add_argument('--site', default='http://127.0.0.1:3081/')
parser.add_argument('--chromium', default='/usr/bin/chromium')
args = parser.parse_args()
site = args.site.rstrip('/') + '/'
fixture = 'https://fixture.supabase.co'
owner = '11111111-1111-4111-8111-111111111111'
public = 'ff111111-1111-4111-8111-111111111111'
revision = 'aa111111-1111-4111-8111-111111111111'
gameid = 'local-feather'
drafts, covers, notes, materials, files, release = {}, {}, {}, {}, {}, {}
offline = False

def mocked(route):
    req = route.request
    url = urlparse(req.url)
    path, method = url.path, req.method
    data = req.post_data_json if req.headers.get('content-type','').startswith('application/json') and req.post_data else {}
    auth = req.headers.get('authorization')
    headers = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST,GET,OPTIONS,PUT'}
    def send(data=None, status=200):
        route.fulfill(status=status, headers=headers, content_type='application/json', body=json.dumps(data))
    if method == 'OPTIONS': return route.fulfill(status=204, headers=headers)
    if offline: return route.abort('internetdisconnected')
    if path == '/auth/v1/token':
        return send({'access_token':'fixture-token','refresh_token':'fixture-refresh','expires_in':3600,'user':{'id':owner,'email':'logoped@example.com'}})
    if path == '/auth/v1/recover': return send({})
    if path == '/auth/v1/logout': return route.fulfill(status=204, headers=headers)
    if path.endswith('/veterok_public_game'):
        assert auth is None
        return send(release.get(data['p_id']))
    if '/object/sign/veterok-media/' in path:
        name = path.split('/veterok-media/')[1]
        if method == 'POST':
            return send({'signedURL':'/object/sign/veterok-media/'+name+'?token=fixture'})
        return route.fulfill(status=200, headers=headers, body=files[name], content_type='image/png')
    assert auth == 'Bearer fixture-token', path
    if '/object/' in path:
        name = path.split('/veterok-media/')[1]
        if method == 'GET':
            return route.fulfill(status=200, headers=headers, body=files[name], content_type='image/png')
        if name in files: return send({}, 409)
        files[name] = req.post_data_buffer
        assert name.rsplit('/',1)[1] == sha256(files[name]).hexdigest()
        return send({'Key': name})
    if path.endswith('/veterok_save_draft'):
        id = data['p_id']
        old = drafts.get(id, {})
        if old.get('fingerprint') == data['p_hash']: return send(old['version'])
        if old.get('version',0) != data['p_version']: return send({},409)
        drafts[id] = {'owner_id':owner,'local_id':id,'version':data['p_version']+1,
            'payload':data['p_payload'],'fingerprint':data['p_hash'],'updated_at':'2026-12-05T00:00:00.000Z'}
        covers[id], notes[id] = data['p_cover'], data['p_notes']
        return send(drafts[id]['version'])
    if path.endswith('/veterok_publish'):
        assert drafts[data['p_id']]['version'] == data['p_version']
        release[public]=data['p_manifest']
        return send(public)
    if path.endswith('/veterok_unpublish'):
        assert data == {'p_id':gameid,'p_revision':revision}
        release.pop(public)
        return send(True)
    if path.endswith('/veterok_merge_catalog'):
        materials.update(data['p_materials'])
        return send(None)
    if path.endswith('/veterok_materials'): return send([{'payload':item} for item in materials.values()])
    if path.endswith('/veterok_folders'): return send([])
    if path.endswith('/veterok_drafts'): return send(list(drafts.values()))
    if path.endswith('/veterok_games'): return send([{'local_id':gameid,'public_id':public}])
    if path.endswith('/veterok_publication_current'): return send([{'public_id':public,'revision':revision}] if release else [])
    if path.endswith('/veterok_covers') or path.endswith('/veterok_method_cards'):
        key = parse_qs(url.query)['local_id'][0][3:]
        return send([{'payload': (covers if path.endswith('covers') else notes)[key]}])
    raise AssertionError(path)

def context(browser):
    c=browser.new_context(viewport={'width':1500,'height':1000})
    c.route('**/js/cloud-config.js', lambda r:r.fulfill(content_type='application/javascript',
        body=f'export const cloudConfig = {{ url: "{fixture}", publishableKey: "sb_publishable_fixture" }}; export const libraryUnpublishEnabled = true;'))
    c.route(fixture+'/**', mocked)
    return c

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=args.chromium, args=['--no-sandbox'])
    c=context(browser)
    p=c.new_page()
    p.set_default_timeout(7000)
    errors=[]
    p.on('pageerror', lambda e:errors.append(str(e)))
    p.on('dialog', lambda d:d.accept())
    p.goto(site+'#profile')
    p.evaluate("""async id => {
      const {games,updateLibrary,updateMaterials}=await import('./js/storage.js');
      const {createGame,createElement}=await import('./js/model.js');
      const {saveImages}=await import('./js/images.js');
      const canvas=document.createElement('canvas');
      const ctx=canvas.getContext('2d');ctx.fillStyle='#800';ctx.fillRect(0,0,50,50);
      const blob=await new Promise(r=>canvas.toBlob(r));
      const [{asset}]=await saveImages([{blob,name:'Пёрышко'}]);
      const game={...createGame(),id,title:'Сдуй пёрышко',elements:[{...createElement('dynamic'),asset}]};
      await games.checkpoint(game).saved;
      await updateLibrary(s=>{s.details[id]={comments:'Секретная пометка',cover:'custom',coverAsset:asset}});
      await updateMaterials(s=>{s.items.asset={id:'asset',asset,kind:'image',category:'dynamic',name:'Пёрышко',tags:'',folder:'',
        createdAt:new Date().toISOString()}});
    }""",gameid)
    def login(page):
        page.get_by_label('Электронная почта').fill('logoped@example.com')
        page.get_by_label('Пароль',exact=True).fill('fixture-only-password')
        page.get_by_role('button',name='Войти',exact=True).click()
        expect(page.get_by_text('logoped@example.com')).to_be_visible()
    login(p)
    p.get_by_role('button',name='Перенести в облако').click()
    expect(p.locator('[data-cloud-status]')).to_have_text('Игра сохранена в облаке.')
    assert len(drafts)==1 and drafts[gameid]['version']==1 and len(files)==1
    p.get_by_role('button',name='Синхронизировать',exact=True).click()
    expect(p.locator('[data-cloud-status]')).to_have_text('Игра сохранена в облаке.')
    assert drafts[gameid]['version']==1
    p.get_by_role('button',name='Перенести материалы и папки').click()
    expect(p.locator('[data-cloud-status]')).to_have_text('Материалы и папки сохранены в облаке.')
    assert len(files)==1 and len(materials)==1
    p.goto(site+'#editor/'+gameid)
    expect(p.locator('[data-title]')).to_have_value('Сдуй пёрышко')
    offline=True
    p.locator('[data-title]').fill('Сдуй пёрышко · офлайн')
    expect(p.locator('[data-cloud-save]')).to_contain_text('Ошибка синхронизации')
    p.reload()
    expect(p.locator('[data-title]')).to_have_value('Сдуй пёрышко · офлайн')
    offline=False
    p.evaluate("window.dispatchEvent(new Event('online'))")
    expect(p.locator('[data-cloud-save]')).to_have_text('Сохранено в облаке')
    assert drafts[gameid]['version']==2
    drafts[gameid]['version']=3
    drafts[gameid]['payload']['game']['title']='Параллельная версия'
    p.locator('[data-title]').fill('После конфликта')
    expect(p.locator('[data-cloud-save]')).to_contain_text('Конфликт версий')
    assert drafts[gameid]['payload']['game']['title']=='Параллельная версия'
    p.get_by_role('button',name='В облако',exact=True).click()
    expect(p.locator('[data-cloud-save]')).to_have_text('Сохранено в облаке')
    assert drafts[gameid]['version']==4
    p.get_by_role('button',name='Опубликовать',exact=True).click()
    d=p.get_by_role('dialog')
    expect(d.get_by_label('Публичная ссылка')).to_have_value(site+'game.html?play='+public)
    assert 'Секретная' not in str(release[public]) and owner not in str(release[public])
    d.get_by_role('button',name='Готово').click()
    p.locator('[data-title]').fill('Новая редакция')
    expect(p.locator('[data-cloud-save]')).to_have_text('Сохранено в облаке')
    assert release[public]['game']['title']=='После конфликта'
    p.get_by_role('button',name='Опубликовать',exact=True).click()
    expect(d.get_by_label('Публичная ссылка')).to_have_value(site+'game.html?play='+public)
    c2=context(browser)
    q=c2.new_page()
    q.goto(site+'game.html?play='+public+'&embed=1')
    expect(q.locator('.scene img')).to_be_visible()
    assert q.title().startswith('Новая редакция')
    q.goto(site+'#profile')
    login(q)
    q.get_by_role('button',name='Восстановить на этом устройстве').click()
    expect(q.locator('[data-cloud-status]')).to_have_text('Игра восстановлена на этом устройстве.')
    q.get_by_role('button',name='Восстановить материалы и папки').click()
    expect(q.locator('[data-cloud-status]')).to_contain_text('Облачные материалы и папки добавлены')
    q.goto(site+'#editor/'+gameid)
    expect(q.locator('[data-title]')).to_have_value('Новая редакция')
    expect(q.locator('.scene img')).to_be_visible()
    q.goto(site+'#profile')
    q.get_by_role('button',name='Выйти',exact=True).click()
    expect(q.get_by_role('button',name='Войти',exact=True)).to_be_visible()
    p.get_by_role('dialog').get_by_role('button',name='Готово').click()
    p.goto(site+'#games')
    card=p.locator(f'[data-game-id="{gameid}"]')
    expect(card.get_by_text('Опубликована',exact=True)).to_be_visible()
    card.get_by_role('button',name='Код для Genially',exact=True).click()
    assert public in p.get_by_role('dialog').get_by_label('Код для Genially').input_value()
    p.get_by_role('dialog').get_by_role('button',name='Готово').click()
    card.get_by_role('button',name='Обновить публикацию').click()
    expect(p.get_by_role('dialog').get_by_label('Публичная ссылка')).to_have_value(site+'game.html?play='+public)
    p.get_by_role('dialog').get_by_role('button',name='Готово').click()
    card.get_by_text('Управление игрой',exact=True).click()
    card.get_by_role('button',name='Снять с публикации').click()
    expect(card.get_by_text('Черновик',exact=True)).to_be_visible()
    assert public not in release
    card.get_by_role('button',name='Опубликовать',exact=True).click()
    expect(p.get_by_role('dialog').get_by_label('Публичная ссылка')).to_have_value(site+'game.html?play='+public)
    p.get_by_role('dialog').get_by_role('button',name='Готово').click()
    p.goto(site+'#editor')
    p.get_by_role('button',name='Новая игра',exact=True).click()
    expect(p.locator('[data-title]')).to_have_value('Новая игра')
    p.locator('[data-title]').fill('Автоматический черновик')
    expect(p.locator('[data-cloud-save]')).to_contain_text('ожидает синхронизации')
    expect(p.locator('[data-cloud-save]')).to_have_text('Сохранено в облаке')
    assert any(row['payload']['game']['title']=='Автоматический черновик' for row in drafts.values())
    assert not errors,errors
    print('Mock API: sign-in, persisted session, deduplicated migration, offline sync, publication and anonymous media, restore, logout passed')
