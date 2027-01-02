"""Verify Turkish slider labels, keyboard changes and units at 320 px offline."""

import os

from playwright.sync_api import expect, sync_playwright

from browser_smoke import make_image, serve


def verify(page, target, name, minimum, maximum):
    slider = page.get_by_role("slider", name=name, exact=True)
    expect(slider).to_have_id(target)
    assert slider.evaluate("""e=>e.labels.length===1 && e.labels[0].htmlFor===e.id"""), target
    label = page.locator(f'label[for="{target}"]')
    reading = label.locator(".reading")
    expect(reading).to_have_attribute("aria-hidden", "true")
    initial = slider.input_value()
    for key, expected in (("Home", minimum), ("End", maximum)):
        slider.press(key)
        expect(slider).to_have_attribute("aria-valuetext", expected)
        visible = expected.replace(" derece", "°").replace(" metre", " m")
        if visible.startswith("yüzde "):
            visible = visible.split()[1]+"%"
        expect(reading).to_have_text(visible)
        # The value must stay out of the accessible name when it changes.
        expect(slider).to_have_accessible_name(name)
        assert label.evaluate("""label=>{
          const width = document.documentElement.clientWidth
          return width===320 && document.documentElement.scrollWidth<=width &&
            [label,...label.children].every(el=>{
              const box = el.getBoundingClientRect()
              return box.width>0 && box.left>=0 && box.right<=width
            })
        }"""), (target, key)
    slider.fill(initial)


def check(page):
    page.route("**/*", serve)
    page.goto("http://localhost/")
    expect(page.locator('input[type="range"]')).to_have_count(13)
    verify(page, "yaw", "Telefon yönü", "180 derece sola", "180 derece sağa")
    verify(page, "depth", "Koninin öndeki konumu", "0,5 metre", "5,0 metre")
    page.click("#motion")
    verify(page, "mx", "Yatay konum", "1,5 m sol", "1,5 m sağ")
    verify(page, "mf", "İleri ve geri", "1,0 m geri", "1,5 m ileri")
    verify(page, "myaw", "Telefon yönü", "180,0° sol", "180,0° sağ")
    verify(page, "mpitch", "Dikey eğim", "30,0° aşağı", "30,0° yukarı")
    page.click("#auto")
    verify(page, "scanPosition", "Telefonu yana kaydır", "65 cm sol", "65 cm sağ")
    page.click("#turn21 summary")
    verify(page, "turnStep", "Açı deneyi adımı", "Adım 1 / 24", "Adım 24 / 24")
    page.click("#turn21 summary")
    page.click("#drift20 summary")
    verify(page, "driftStep", "Deney adımı", "Adım 1 / 19", "Adım 19 / 19")
    page.click("#drift20 summary")
    page.click("#walk19 summary")
    verify(page, "walkX", "Yatay kayma", "120 cm sol", "120 cm sağ")
    page.click("#orbit18 summary")
    verify(page, "orbitAngle", "Bakış açısı", "0 derece", "180 derece")
    page.click("#capture")
    make_image(page, 0)
    page.click("#mark")
    verify(page, "u", "Soldan konum", "yüzde 2", "yüzde 98")
    verify(page, "v", "Üstten konum", "yüzde 2", "yüzde 98")


if __name__ == "__main__":
    with sync_playwright() as runner:
        browser = runner.chromium.launch(executable_path=os.getenv("CHROMIUM"))
        errors = []
        try:
            page = browser.new_page(viewport={"width": 320, "height": 740}, offline=True,
                                    service_workers="block", reduced_motion="reduce")
            page.on("pageerror", lambda error: errors.append(str(error)))
            check(page)
            assert not errors, errors
            print("All thirteen slider checks passed at 320 px.")
        finally:
            browser.close()
