"""Two same-origin tabs, real browser locks, isolated localStorage, no network."""
import argparse
import os
from pathlib import Path

from playwright.sync_api import sync_playwright, expect
from browser_smoke import serve

KEY = 'atlassense.palace.v1'


def add(page, stop, name):
    page.click(f'#list [data-key="{stop}"]')
    page.fill('#title', name)
    page.click('#add')
    expect(page.locator('#route')).to_contain_text(name)


def saved(page, names):
    page.wait_for_function("""([key, expected])=>{
        const doc=JSON.parse(localStorage.getItem(key))
        return JSON.stringify(doc?.loci.map(p=>p.name))===JSON.stringify(expected)
    }""", arg=[KEY, names], timeout=10000)


def check(context, html):
    errors = []
    if html:
        def standalone(route):
            if route.request.url == 'http://localhost/':
                return route.fulfill(path=html)
            return route.abort()
        context.route('**/*', standalone)
    else:
        context.route('**/*', serve)
    a, b = context.new_page(), context.new_page()
    for page in (a, b):
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto('http://localhost/')
    # Temporary edits can never erase a persistent list.
    add(a, 'arch', 'Kemer')
    a.check('#persist')
    saved(a, ['Kemer'])
    expect(b.locator('#persist')).not_to_be_checked()
    add(b, 'corner', 'Geçici')
    a.reload()
    expect(a.locator('#route')).to_contain_text('Kemer')
    b.reload()
    # Both writers start with the same snapshot and queue behind a lock.
    a.evaluate("""() => new Promise(ready=>navigator.locks.request('atlassense.palace.v1',
        ()=>new Promise(release=>{window.release=release;ready()})))""")
    add(a, 'stairs', 'Merdiven')
    add(b, 'corner', 'Köşe')
    a.evaluate("window.release()")
    saved(a, ['Kemer','Merdiven','Köşe'])
    expect(b.locator('#privacy')).to_contain_text('birleştirildi')
    # The stale tab cannot delete a newer revision or change its order.
    a.uncheck('#persist')
    expect(a.locator('#privacy')).to_contain_text('birleştirilemedi')
    saved(a, ['Kemer','Merdiven','Köşe'])
    a.click('#palaceReload')
    expect(a.locator('#route strong')).to_have_count(3)
    expect(a.locator('#persist')).to_be_checked()
    a.uncheck('#persist')
    expect(a.locator('#privacy')).to_contain_text('silindi')
    expect(b.locator('#persist')).not_to_be_checked()
    b.locator('#route li').last.get_by_text('Çıkar').click()
    assert a.evaluate('localStorage.length') == 0
    # Failed persistence must leave the draft accessible and advertise retry.
    b.evaluate("""()=>{window.put=Storage.prototype.setItem
      Storage.prototype.setItem=function(){throw new DOMException('Full','QuotaExceededError')}}""")
    b.click('#persist')
    expect(b.locator('#privacy')).to_contain_text('doğrulanamadı')
    expect(b.locator('#persist')).not_to_be_checked()
    expect(b.locator('#route strong')).to_have_count(2)
    b.evaluate('()=>{Storage.prototype.setItem=window.put}')
    b.click('#palaceRetry')
    saved(b, ['Kemer','Merdiven'])
    expect(b.locator('#persist')).to_be_checked()
    b.uncheck('#persist')
    expect(b.locator('#privacy')).to_contain_text('silindi')
    assert not errors, errors
    print('Temporary tabs, concurrent appends, stale removal, opt-out and quota recovery passed.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--html', type=Path)
    args = parser.parse_args()
    with sync_playwright() as runner:
        browser = runner.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        try:
            check(browser.new_context(offline=True, service_workers='block',
                                      viewport={'width': 360, 'height': 780}), args.html)
        finally:
            browser.close()
