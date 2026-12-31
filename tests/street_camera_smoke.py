"""Offline integration of the optional street detector with camera, photo and AR.

Simulate device input and model outputs. Keep real model orchestration, WebGL
camera capture, layer rules, depth projection and the user confirmation flow.
"""

import os
import re

from playwright.sync_api import expect, sync_playwright

from browser_smoke import make_image, serve
from live_camera_smoke import CAMERA
from recognition_xr_smoke import XR_DEVICE


BASE = """
export async function loadDetector(){
  return {
    name:'Base', dispose(){},
    async detect(canvas){
      probe.frame=canvas
      return [{label:'person',score:.97,box:[.02,.30,.14,.40]}]
    }
  }
}
"""

VISION = """
import {loadDetector} from './live-detector.mjs'
export async function loadRelativeDepth(){
  return {
    dispose(){},
    async attach(canvas,items){
      return items.map(d=>({...d,depth:1-d.box[0]}))
    }
  }
}
export async function loadVision(){
  const model=await loadDetector()
  return {...model,hasDepth:true,clearFrame(){},depthAt:u=>1-u}
}
"""

STREET = """
probe.imports++
async function open(mode){
  probe.opened.push(mode)
  const selective=['adaptive','street13','street14','street15','strict15'].includes(mode)
  return {
    name:mode==='strict15'?'AtlasSense Mobil 0.15 Sıkı':
      mode==='street15'?'AtlasSense Mobil 0.15':
      mode==='street14'?'AtlasSense Mobil 0.14':mode==='street13'?'AtlasSense Mobil 0.13':
      mode==='adaptive'?'AtlasSense Mobil 0.12':mode==='cones'?'AtlasSense Mobil 0.11':
      mode==='mobile'?'AtlasSense Mobil':'AtlasSense',
    dispose(){probe.closed++},
    async detect(canvas,options){
      if(probe.hold && probe.frames.length)await new Promise(resolve=>{probe.next=resolve})
      if(mode==='detail')this.lastFocus={areas:[[.2,.4,.2]],scanned:1,reason:'scanned'}
      if(mode==='cones' && (options.photo||options.focus))
        this.lastFocus={areas:[[0,.3,.5],[.5,.3,.5]],scanned:2,reason:'scanned'}
      if(selective && (options.photo||options.focus))
        this.lastFocus=probe.noRegion?{areas:[],scanned:0,reason:'none'}:
          {areas:[[.25,.3,.5]],scanned:1,reason:'scanned'}
      probe.mode=options
      if(probe.fail)throw Error('Synthetic detector failure')
      if(canvas!==probe.frame)throw Error('Expected the same input as the primary model')
      probe.frames.push([canvas.width,canvas.height])
      return [
        (mode==='cones'||selective) && options.focus ?
          {label:'traffic cone',score:.71,box:[.42,.4,.04,.08]} :
          {label:'traffic cone',score:.96,box:[.42,.4,.16,.20]},
        {label:'trash can',score:.93,box:[.20,.4,.16,.30]},
        {label:'storefront',score:.90,box:[.44,.08,.48,.28]},
        {label:'entrance',score:.88,box:[.75,.18,.14,.43]}
      ]
    }
  }
}
"""

LAYERS = {'Yaya': 0, 'Koni': 1, 'Çöp kutusu': 1, 'Mağaza cephesi': 2, 'Giriş': 2}
METRES = re.compile(r'\d\s*m\b')


def check_layers(rows):
    expect(rows).to_have_count(len(LAYERS))
    for label, layer in LAYERS.items():
        expect(rows.filter(has_text=label)).to_have_attribute('data-layer', str(layer))


def no_saved_stops(page):
    expect(page.locator('#route strong')).to_have_count(0)
    assert page.evaluate('localStorage.length + sessionStorage.length') == 0
    assert page.evaluate('indexedDB.databases()') == []


def camera(page):
    page.click('#auto')
    option = page.locator('#streetLive')
    mode = page.get_by_label('Canlı kamera ve AR için sokak modeli')
    expect(option).not_to_be_checked()
    expect(mode).to_have_value('detail')
    expect(mode).to_be_disabled()
    page.evaluate('cam.deny=false')
    page.click('#autoStart')
    rows = page.locator('#scanList li')
    expect(rows).to_have_text([re.compile('Yaya')])
    assert page.evaluate('probe.imports') == 0
    page.click('#autoStop')
    expect(rows).to_have_count(0)
    expect(page.locator('#openExample')).to_be_visible()
    expect(page.locator('#scanSource')).to_have_text('Kamera kapalı')

    # Explicit Mobile selection loads only Mobile. Freezing must not silently
    # switch to the larger model in the still-photo workflow.
    option.check()
    expect(mode).to_be_enabled()
    mode.select_option('mobile')
    page.click('#autoStart')
    expect(page.locator('#scanTiming')).to_contain_text('AtlasSense Mobil')
    expect(mode).to_be_disabled()
    expect(option).to_be_disabled()
    assert page.evaluate('probe.imports === 1 && !probe.mode.focus && !probe.mode.photo')
    page.click('#scanFreeze')
    expect(page.locator('#streetPhoto')).to_be_checked()
    expect(page.locator('#streetPhotoMode')).to_have_value('mobile')
    page.wait_for_function('probe.closed === 1')
    page.click('#auto')
    mode.select_option('detail')
    page.evaluate('probe.frames=[];probe.hold=true')
    page.click('#autoStart')
    expect(page.locator('#scanTiming')).to_contain_text('AtlasSense')
    expect(page.locator('#autoStatus')).to_contain_text('1 mağaza adayı ikinci kareyi bekliyor')
    expect(rows).to_have_count(4)
    expect(rows.filter(has_text='Mağaza cephesi')).to_have_count(0)
    assert page.evaluate('probe.mode.focus && !probe.mode.photo')
    page.wait_for_function('Boolean(probe.next)')
    page.evaluate('probe.hold=false;probe.next()')
    check_layers(rows)
    expect(page.locator('#autoStatus')).not_to_contain_text('ikinci kareyi bekliyor')
    expect(page.locator('#scanScale')).to_contain_text('Ölçeksiz')
    assert not METRES.search(page.inner_text('#scanList'))
    assert page.evaluate('probe.frames.at(-1)') == [640, 480]
    no_saved_stops(page)

    # Model failure must preserve the primary result and release the extension.
    page.evaluate('probe.fail=true')
    expect(page.locator('#streetLiveStatus')).to_contain_text('Temel modelle')
    expect(rows).to_have_text([re.compile('Yaya')])
    page.click('#scanFreeze')
    expect(page.locator('#streetPhoto')).to_be_checked()
    expect(page.locator('#visionStatus')).to_contain_text('Kamera kapatıldı')
    expect(page.locator('#list button')).to_have_count(0)
    page.uncheck('#streetPhoto')
    page.click('#discard')
    assert page.evaluate('probe.closed===2 && cam.tracks.every(t=>t.readyState==="ended")')
    page.evaluate('probe.fail=false')


def photo(page):
    page.click('#capture')
    option = page.locator('#streetPhoto')
    mode = page.get_by_label('Fotoğraf için sokak modeli')
    expect(option).not_to_be_checked()
    expect(mode).to_be_disabled()
    page.click('#sampleStreet')
    expect(page.locator('#sampleInfo')).to_be_visible()
    expect(page.locator('#image')).to_have_attribute('width', '672')
    expect(page.locator('#list button')).to_have_count(0)
    expect(option).not_to_be_checked()
    page.click('#discard')
    expect(page.locator('#sampleInfo')).not_to_be_visible()
    make_image(page, 0)
    option.check()
    mode.select_option('detail')
    page.click('#detect')
    rows = page.locator('#list button')
    expect(rows).to_have_count(5)
    assert page.evaluate('probe.frames.at(-1)') == [384, 288]
    assert page.evaluate('probe.mode.photo && !probe.mode.focus')
    expect(page.locator('#focusTitle')).to_contain_text('Yakın tarama bölgeleri (1)')
    page.click('#focusTitle')
    expect(page.locator('#focusList li')).to_have_text(['Merkez soldan %30, yukarıdan %50.'])
    expect(page.locator('#image')).to_have_attribute('aria-label', re.compile('Kesik çizgiler'))
    assert not METRES.search(page.inner_text('#list'))
    for label, layer in LAYERS.items():
        rows.filter(has_text=label).click()
        expect(page.locator('#confirm')).to_be_visible(visible=layer == 2)
    no_saved_stops(page)

    # Switching engines must drop both the old model and its zoom regions.
    mode.select_option('mobile')
    page.wait_for_function('probe.closed === 3')
    expect(page.locator('#focusAreas')).to_be_hidden()
    expect(page.locator('#image')).not_to_have_attribute('aria-label', re.compile('Kesik çizgiler'))
    expect(page.locator('#streetPhotoStatus')).to_contain_text('bir sonraki analizde')
    page.evaluate('probe.next=null;probe.hold=true')
    page.click('#detect')
    page.wait_for_function('Boolean(probe.next)')
    expect(mode).to_be_disabled()
    expect(option).to_be_disabled()
    page.evaluate('probe.hold=false;probe.next()')
    expect(mode).to_be_enabled()
    expect(rows).to_have_count(5)
    expect(page.locator('#focusAreas')).to_be_hidden()
    assert page.evaluate('probe.mode.photo && !probe.mode.focus')
    option.uncheck()
    expect(mode).to_be_disabled()
    page.click('#detect')
    expect(rows).to_have_text([re.compile('Yaya')])
    assert page.evaluate('probe.closed') == 4
    expect(page.locator('#focusAreas')).to_be_hidden()


def xr(page, model):
    page.click('#auto')
    page.check('#streetLive')
    mode = page.locator('#streetLiveMode')
    mode.select_option(model)
    page.click('#autoXR')
    expect(mode).to_be_disabled()
    expect(page.locator('#xrAutoStatus')).to_contain_text('AtlasSense')
    status = page.locator('#xrAutoStatus')
    rows = page.locator('#xrList li')
    buttons = rows.locator('button')

    page.evaluate('testXR.step({depth:null})')
    expect(status).to_contain_text('derinlik yok')
    expect(rows).to_have_count(0)
    assert not METRES.search(status.inner_text())
    assert page.evaluate('probe.frames.at(-1)') == [320, 640]
    assert page.evaluate('!probe.mode.photo && !probe.mode.focus')

    # An unmeasured prediction cannot count towards a second observation.
    page.evaluate('testXR.step()')
    expect(status).to_contain_text('5 konum ölçümü')
    expect(status).to_contain_text('1 mağaza adayı ikinci ölçümü bekliyor')
    expect(rows).to_have_count(4)
    expect(rows.filter(has_text='Mağaza cephesi')).to_have_count(0)
    expect(rows.filter(has_text='Koni')).to_contain_text('2,0 m')
    expect(buttons).to_have_count(0)
    page.evaluate('testXR.step()')
    check_layers(rows)
    assert page.evaluate('!probe.mode.photo && !probe.mode.focus')
    expect(status).not_to_contain_text('ikinci ölçümü bekliyor')
    expect(buttons).to_have_count(2)
    for label in ('Mağaza cephesi', 'Giriş'):
        expect(rows.filter(has_text=label).locator('button')).to_have_count(1)
    no_saved_stops(page)

    rows.filter(has_text='Giriş').locator('button').click()
    expect(page.locator('#xrNotice')).to_contain_text('doğrulandı')
    page.click('#xrExit')
    page.wait_for_function('testXR.ended && testXR.released && probe.closed === probe.opened.length')
    expect(mode).to_be_enabled()
    expect(page.locator('#route strong')).to_have_text([re.compile('Giriş')])
    assert page.evaluate('localStorage.length + sessionStorage.length') == 0


def javascript(body):
    return lambda route: route.fulfill(body=body, content_type='text/javascript')


def freeze_mobile(page, model):
    page.click('#auto')
    page.evaluate('cam.deny=false')
    confirm = page.locator('#confirmObstacles')
    expect(confirm).to_be_disabled()
    expect(confirm).not_to_be_checked()
    page.check('#streetLive')
    expect(confirm).to_be_enabled()
    selective = model in ('adaptive', 'street13', 'street14', 'street15', 'strict15')
    zoom = model == 'cones' or selective
    if zoom:
        confirm.check()
        page.evaluate('probe.hold=true')
    follow = page.locator('#confirmCones')
    expect(follow).to_be_hidden()
    page.select_option('#streetLiveMode', model)
    tracking = model in ('street15', 'strict15')
    if tracking:
        expect(follow).to_be_visible()
        expect(follow).not_to_be_checked()
        confirm.uncheck()
        follow.check()
        expect(confirm).to_be_checked()
        confirm.uncheck()
        expect(follow).not_to_be_checked()
        follow.check()
        page.select_option('#streetLiveMode', 'street14')
        expect(follow).not_to_be_checked()
        expect(follow).to_be_hidden()
        page.select_option('#streetLiveMode', model)
        follow.check()
    else:
        expect(follow).to_be_hidden()
    page.click('#autoStart')
    expect(page.locator('#scanTiming')).to_contain_text('AtlasSense')
    assert page.evaluate('probe.opened') == [model]
    assert not page.evaluate('probe.mode.photo')
    assert page.evaluate('probe.mode.focus') == zoom
    assert page.evaluate('Boolean(probe.mode.coneContext)') == tracking
    if tracking:
        expect(follow).to_be_disabled()
        expect(page.locator('#scanTiming')).to_contain_text('0.16 takip')
    if selective:
        version = {'adaptive': '0.12', 'street13': '0.13', 'street14': '0.14', 'street15': '0.15',
                   'strict15': '0.15 Sıkı'}[model]
        expect(page.locator('#scanTiming')).to_contain_text('AtlasSense Mobil '+version)
    if zoom:
        expect(confirm).to_be_disabled()
        expect(page.locator('#scanTiming')).to_contain_text('Koni için yakın tarama')
        expect(page.locator('#autoStatus')).to_contain_text('küçük koni veya çöp kutusu adayı')
        expect(page.locator('#scanList li').filter(has_text='Koni')).to_have_count(0)
        page.wait_for_function('Boolean(probe.next)')
        page.evaluate('probe.hold=false;probe.next()')
        check_layers(page.locator('#scanList li'))
    if selective:
        # The camera still requests selective zoom when no crop qualifies.
        page.evaluate('probe.noRegion=true')
        expect(page.locator('#scanTiming')).to_contain_text('Yalnız tam kare')
        assert page.evaluate('probe.mode.focus && !probe.mode.photo')
    page.click('#scanFreeze')
    expect(page.locator('#streetPhoto')).to_be_checked()
    expect(page.locator('#streetPhotoMode')).to_have_value(model)
    assert page.evaluate('cam.tracks.every(t=>t.readyState==="ended")')
    expect(page.locator('#photoReview')).to_be_hidden()
    page.evaluate('probe.noRegion=false')
    page.click('#detect')
    expect(page.locator('#list button')).to_have_count(5)
    assert page.evaluate('probe.opened') == [model, model]
    assert page.evaluate('probe.mode.photo && !probe.mode.focus')
    if zoom:
        centres = ['Merkez soldan %50, yukarıdan %55.'] if selective else [
            'Merkez soldan %25, yukarıdan %55.', 'Merkez soldan %75, yukarıdan %55.']
        expect(page.locator('#focusTitle')).to_contain_text(f'Yakın tarama bölgeleri ({len(centres)})')
        page.click('#focusTitle')
        expect(page.locator('#focusList li')).to_have_text(centres)
        expect(page.locator('#image')).to_have_attribute('aria-label', re.compile('Kesik çizgiler'))
    else:
        expect(page.locator('#focusAreas')).to_be_hidden()
    if selective:
        # A full-frame result must clear the previous crop on reanalysis.
        page.evaluate('probe.noRegion=true')
        page.click('#detect')
        expect(page.locator('#streetPhotoStatus')).to_contain_text('Ek tarama için bölge seçilmedi.')
        expect(page.locator('#focusAreas')).to_be_hidden()
        expect(page.locator('#focusList li')).to_have_count(0)
        expect(page.locator('#image')).not_to_have_attribute('aria-label', re.compile('Kesik çizgiler'))
        expect(page.locator('#list button')).to_have_count(5)
    page.click('#discard')
    page.wait_for_function('probe.closed===2')
    expect(page.locator('#focusAreas')).to_be_hidden()
    no_saved_stops(page)


def check(page):
    page.set_default_timeout(15000)
    page.route('**/*', serve)
    for path, module in [('live-detector.mjs', BASE), ('vision.js', VISION),
                         ('street-detector.mjs', STREET+"export const loadStreetDetector=()=>open('detail')"),
                         ('mobile-detector.mjs', STREET+"export const loadMobileDetector=()=>open('mobile');"
                          "export const loadCompactDetector=()=>open('compact');"
                          "export const loadConeDetector=()=>open('cones');"
                          "export const loadAdaptiveDetector=()=>open('adaptive');"
                          "export const loadStreet13Detector=()=>open('street13');"
                          "export const loadStreet14Detector=()=>open('street14');"
                          "export const loadStreet15Detector=()=>open('street15');"
                          "export const loadStrict15Detector=()=>open('strict15')")]:
        page.route('http://localhost/' + path, javascript(module))
    page.add_init_script(CAMERA)
    page.add_init_script(XR_DEVICE)
    page.add_init_script('window.probe={imports:0,opened:[],closed:0,frames:[]}')
    page.goto('http://localhost/')
    expect(page.locator('#streetPhotoMode')).to_have_value('detail')
    camera(page)
    photo(page)
    xr(page, 'detail')
    assert page.evaluate('probe.opened') == ['mobile', 'detail', 'detail', 'mobile', 'detail']
    for mode in ('mobile', 'compact', 'cones', 'adaptive', 'street13', 'street14', 'street15', 'strict15'):
        page.reload()
        xr(page, mode)
        assert page.evaluate('probe.opened') == [mode]
    for mode in ('compact', 'cones', 'adaptive', 'street13', 'street14', 'street15', 'strict15'):
        page.reload()
        freeze_mobile(page, mode)


if __name__ == '__main__':
    with sync_playwright() as runner:
        browser = runner.chromium.launch(executable_path=os.getenv('CHROMIUM'),
            args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        errors = []
        try:
            page = browser.new_page(viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
            page.on('pageerror', lambda error: errors.append(str(error)))
            check(page)
            assert not errors, errors
            print('Optional street detection camera, photo and AR checks passed.')
        finally:
            browser.close()
