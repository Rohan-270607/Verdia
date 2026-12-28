"""A farmer's whole journey in a real browser against a real server.

    pip install playwright && playwright install chromium && python -m pytest tests/e2e -s
"""
import os
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

import pytest

sync_api = pytest.importorskip("playwright.sync_api")
ROOT = Path(__file__).resolve().parents[2]
SHOTS = os.getenv("VERDIA_SHOTS")
URL = "http://localhost:8765"


@pytest.fixture
def server():
    p = subprocess.Popen([sys.executable, "-m", "uvicorn", "tests.e2e.with_fake_weather:app", "--port", "8765", "--log-level", "warning"], cwd=ROOT)
    for _ in range(50):
        try:
            urllib.request.urlopen(URL + "/api/health")  # nosec B310: fixed local address
            break
        except OSError:
            time.sleep(0.1)
    yield p
    p.kill()
    p.wait()


@pytest.fixture(scope="module")
def browser():
    with sync_api.sync_playwright() as p:
        path = os.getenv("CHROME") or shutil.which("google-chrome")
        b = p.chromium.launch(executable_path=path, args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-sandbox"])
        yield b
        b.close()


def until(page, js, seconds=40):
    """Wait for something on the page. The app's security policy rightly blocks Playwright's own wait_for_function."""
    end = time.time() + seconds
    while time.time() < end:
        if page.evaluate(js):
            return
        page.wait_for_timeout(50)
    raise AssertionError(f"timed out waiting for {js}: {getattr(page, "problems", None)}")


def visit(browser, width, height, script=None, moving=False):
    context = browser.new_context(viewport={"width": width, "height": height}, locale="en-US")
    if script:
        context.add_init_script(script)
    page = context.new_page()
    page.set_default_timeout(60000)
    page.problems = []
    page.on("console", lambda m: page.problems.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: page.problems.append(str(e)))
    page.on("request", lambda r: page.problems.append("outside request: " + r.url) if not r.url.startswith((URL, "data:", "blob:")) else None)
    page.goto(URL + ("/" if moving else "/#still"))  # still: the scene is drawn on request, since test machines have no graphics card
    until(page, "()=>!!window.__f")
    return page


def shot(page, name):
    if SHOTS:
        page.wait_for_timeout(450)
        page.evaluate("()=>{document.querySelector('canvas').offsetParent&&__f.render()}")
        page.wait_for_timeout(200)
        page.screenshot(path=f"{SHOTS}/{name}.png")


def settle(page, lang, region, state):
    page.click(f"[data-l={lang}]")
    page.click(f"[data-r={region}]")
    page.click(f"#states [data-id={state}]")
    page.wait_for_selector("#choose", state="hidden")


def menu(page, name):
    """The crop plan asks for a crop first."""
    at_home = page.is_visible("#cards")
    if not (name == "home" and at_home):
        page.click(f"#{'cards' if at_home else 'menu'} [data-view={name}]")
    if name == "plan":
        assert page.is_visible("#suggest") and page.locator("#allcrops button").count() == 26
        page.click("#allcrops [aria-pressed=true]")
    assert page.locator(".page:visible").count() == 1 and page.is_visible(f"[data-page={name}]")


def results(page):
    page.wait_for_selector("#list[aria-busy=false]")
    return page.locator("#list .rec > b").all_inner_texts()


def plan(page):
    page.wait_for_selector("#plan[aria-busy=false]")
    return page.inner_text("#plan")


def change_state(page, region, state):
    page.click("#where")
    page.click(f"[data-r={region}]")
    page.click(f"#states [data-id={state}]")


def fits(page):
    return page.evaluate("document.documentElement.scrollWidth<=innerWidth")


def test_laptop_journey(server, browser):
    page = visit(browser, 1280, 760)
    shot(page, "01-language")
    settle(page, "en", "east", "WB")
    assert page.inner_text("#homename").endswith("behind the plough") and page.inner_text("#verseby") == "Tirukkural, 1031" and page.locator("#cards button").all_inner_texts() == ["My farm", "Best crops", "Crop plan", "Field view"]
    shot(page, "02-home")
    page.click("#cards [data-view=farm]")
    assert page.inner_text("#mine b") == "West Bengal"
    shot(page, "03-farm")
    page.click("#go")
    assert results(page)[0] == "Rice"
    top = page.inner_text(".rec.top")
    assert "Very good match, Low risk" in top and "Grown in your state" in top and "Sow: June – July" in top
    assert page.locator(".also + .crops button").all_inner_texts() == ["Mustard", "Wheat"]
    shot(page, "04-best")
    page.click("#whatif")
    page.wait_for_selector(".duel")
    names = results(page)
    assert len(names) == 6 and names[0] == "Rice" and names[:3] != names[3:]
    assert "235 mm" in page.inner_text(".duel") and "59 mm" in page.inner_text(".duel")
    shot(page, "05-failed-rain")
    page.click("#whatif")
    page.wait_for_selector(".rec.top")
    # a card opens that crop's plan
    page.click(".rec.top")
    text = plan(page)
    assert page.inner_text("#crop b") == "Rice" and "June – July" in text and "November – December" in text
    assert page.locator(".tabs button").count() == 2 and page.locator(".tip.ok").count() == 4
    assert page.locator("#plan .crops button").all_inner_texts()[0].startswith("Mustard")
    shot(page, "06-plan")
    page.click(".tabs button >> nth=1")
    assert "December – January" in plan(page)
    page.click("#plan .crops button")  # the next crop has a plan too
    assert page.inner_text("#crop b") != "Rice"
    page.click("#crop")
    assert page.locator("#allcrops button").count() == 26
    page.click("#allcrops [data-crop=coconut]")
    assert "stays in the field for years" in plan(page) and "All year" in plan(page)
    page.click("#seefield")
    assert page.is_visible("#walk") and page.get_attribute("#crops [data-crop=coconut]", "aria-pressed") == "true"
    shot(page, "07-field")
    page.go_back()
    assert page.is_visible("[data-page=plan]")
    # turn the rain wheel by keyboard and by mouse, and use a soil report
    menu(page, "farm")
    page.focus("#w-rain")
    page.keyboard.press("Home")
    assert page.get_attribute("#w-rain", "aria-valuenow") == "20"
    box = page.locator("#w-rain").bounding_box()
    x, y, r = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2, box["width"] * 0.42
    page.mouse.move(x - r, y)
    page.mouse.down()
    page.mouse.move(x, y - r, steps=6)
    page.mouse.up()
    assert 150 <= int(page.get_attribute("#w-rain", "aria-valuenow")) <= 170
    page.click("#report")
    page.focus("#w-ph")
    page.keyboard.press("End")
    page.focus("#w-nitrogen")
    page.keyboard.press("Home")
    assert page.get_attribute("#w-ph", "aria-valuenow") == "9.5"
    page.click("#go")
    assert len(results(page)) == 3
    menu(page, "plan")
    page.click("#crop")
    page.click("#allcrops [data-crop=rice]")
    assert "Add nitrogen" in plan(page) and "too alkaline" in plan(page)
    # reload keeps the farm; language can change at any time
    page.reload()
    until(page, "()=>!!window.__f")
    assert page.is_hidden("#choose") and page.inner_text("#homename")
    page.click("#lang")
    page.click("[data-l=ur]")
    assert page.get_attribute("html", "dir") == "rtl" and fits(page)
    menu(page, "plan")
    plan(page)
    shot(page, "08-urdu")
    assert page.problems == []


def test_every_state_and_crop_opens(server, browser):
    page = visit(browser, 1100, 700)
    settle(page, "en", "north", "PB")
    menu(page, "farm")
    page.click("#where")
    regions = page.eval_on_selector_all("[data-r]", "b=>b.map(x=>x.dataset.r)")
    page.click("#close")
    seen = 0
    for region in regions:
        menu(page, "farm")
        page.click("#where")
        page.click(f"[data-r={region}]")
        ids = page.eval_on_selector_all("#states button", "b=>b.map(x=>x.dataset.id)")
        page.click("#close")
        page.click("#close")
        for state in ids:
            menu(page, "farm")
            change_state(page, region, state)
            page.click("#go")
            assert len(results(page)) == 3, state
            menu(page, "plan")
            assert "When to sow" in plan(page), state
            seen += 1
    assert seen == 36
    menu(page, "field")
    page.click("#more")
    crops = page.eval_on_selector_all("#crops button", "b=>b.map(x=>x.dataset.crop)")
    assert len(crops) == 26
    for crop in crops:
        page.click(f"#crops [data-crop={crop}]")
        until(page, "()=>!document.querySelector('#veil').className")
        assert page.evaluate("async()=>{await __f.ready;return __f.render().triangles}") > 100000, crop
    assert page.problems == []


CUT = """()=>[...document.querySelectorAll('#menu span,.page h1,.page h2,.page h3,.page b,.page em,.page p,.page i,.page small,.page button,.page li span')]
.filter(e=>e.offsetParent&&!e.closest('svg,.read,.year,.wheel')&&!e.matches('#cards button')&&getComputedStyle(e).display!='inline'&&e.scrollWidth>e.clientWidth+1).map(e=>e.textContent.slice(0,40))
.concat([...document.querySelectorAll('.year text')].filter(e=>e.getBBox().width>57).map(e=>'month '+e.textContent))"""


def test_phone_in_every_language(server, browser):
    page = visit(browser, 390, 800)
    settle(page, "hi", "south", "TN")
    shot(page, "09-phone")
    menu(page, "farm")
    page.click("#live")
    page.wait_for_selector(".days")
    for lang in page.evaluate("import('/text.js').then(m=>m.LANGS.map(l=>l[0]))"):
        page.click("#lang")
        page.click(f"[data-l={lang}]")
        for name in ("home", "farm", "best", "plan", "field"):
            menu(page, name)
            if name == "best":
                results(page)
                page.click("#whatif")
                page.wait_for_selector(".duel")
            if name == "plan":
                plan(page)
            assert fits(page) and page.evaluate(CUT) == [], (lang, name, page.evaluate(CUT))
            if name == "home":  # the headline stays clear of the logo
                assert page.evaluate("()=>document.querySelector('#homename').getBoundingClientRect().top>=document.querySelector('#brand').getBoundingClientRect().bottom"), lang
        assert page.evaluate("()=>document.querySelector('#menu').offsetHeight") <= 84, lang
    assert page.problems == []


def test_carries_on_when_the_server_stops(server, browser):
    page = visit(browser, 1280, 760)
    settle(page, "en", "east", "OD")
    menu(page, "best")
    online = results(page)
    menu(page, "plan")
    before = plan(page)
    page.wait_for_timeout(5000)  # the offline copy is fetched a few seconds after start
    server.kill()
    server.wait()
    menu(page, "farm")
    page.focus("#w-temp")
    page.keyboard.press("ArrowUp")
    menu(page, "best")
    offline = results(page)
    assert "Working offline" in page.inner_text("#list") and offline[0] == online[0] and "Sow:" in page.inner_text(".rec.top")
    menu(page, "plan")
    page.click("#crop")
    page.click("#allcrops [data-crop=maize]")
    assert "Working offline" in plan(page) and "When to sow" in plan(page) and plan(page) != before
    menu(page, "farm")
    change_state(page, "northeast", "AS")  # My farm may already have fetched the weather of the first state
    page.click("#live")
    page.wait_for_selector("#sky .note")
    assert "not available right now" in page.inner_text("#sky")
    shot(page, "10-offline")


def test_live_weather(server, browser):
    page = visit(browser, 1280, 760)
    settle(page, "en", "north", "PB")
    menu(page, "farm")
    rain = page.get_attribute("#w-rain", "aria-valuenow")
    page.wait_for_selector(".days")  # the week's rain comes by itself
    assert page.get_attribute("#w-temp", "aria-valuenow") != "16.5"  # but it changes nothing until asked
    page.click("#live")
    page.wait_for_selector(".days")
    assert page.get_attribute("#w-temp", "aria-valuenow") == "16.5" and page.get_attribute("#w-humidity", "aria-valuenow") == "64"
    assert page.get_attribute("#w-rain", "aria-valuenow") == rain  # the model's rain scale is not live rain
    assert page.locator(".days li").count() == 7 and "48 mm" in page.inner_text(".days") and page.is_hidden("#live")
    page.focus("#w-temp")
    page.keyboard.press("ArrowUp")
    assert page.is_visible("#live") and "now come from live weather" not in page.inner_text("#sky")
    assert page.problems == []


def test_saved_farms(server, browser):
    page = visit(browser, 1280, 760)
    settle(page, "en", "north", "PB")
    menu(page, "farm")
    page.click("#soil label >> nth=2")
    page.click("#mine")
    page.click("[data-add]")
    page.click("[data-r=south]")
    page.click("#states [data-id=KL]")
    assert page.inner_text("#mine b") == "Kerala" and page.is_checked("#s-laterite")
    page.click("#mine")
    page.click("[data-name='1']")
    nasty = "<img src=x onerror=alert(1)>\"'"
    page.fill("#fname", nasty)
    page.keyboard.press("Enter")
    assert page.locator("#farms b").all_inner_texts() == ["Punjab", nasty] and page.locator("#farms img").count() == 0
    shot(page, "11-farms")
    page.click("[data-farm='0']")
    assert page.inner_text("#mine b") == "Punjab" and page.is_checked("#s-black")  # each farm keeps its own soil
    page.reload()
    until(page, "()=>!!window.__f")
    menu(page, "farm")
    page.click("#mine")
    assert page.locator("#farms b").all_inner_texts() == ["Punjab", nasty]
    page.click("[data-drop='1']")
    assert page.locator(".plot").count() == 2  # asks first
    page.click("[data-drop='1']")
    assert page.locator(".plot").count() == 1 and page.locator("[data-drop]").count() == 0
    for _ in range(9):
        page.click("[data-add]")
        page.click("[data-r=north]")
        page.click("#states [data-id=PB]")
        page.click("#mine")
    assert page.locator(".plot").count() == 10 and page.locator("[data-add]").count() == 0 and page.locator("#farms b").all_inner_texts()[9] == "Punjab 10"
    assert page.problems == []


@pytest.mark.parametrize("kept", ["{", "null", "[]", '{"picked":true}', '{"picked":true,"farms":[{"state":"XX"},null,5],"lang":"en"}',
                                  '{"picked":true,"at":99,"lang":"xx","farms":[{"state":"PB","rain":"wet","temp":1e99,"ph":-5,"soil":"<b>","crop":"weed","name":{"a":1},"report":"yes"}]}'])
def test_damaged_saved_data(server, browser, kept):
    page = visit(browser, 900, 700, f"localStorage.verdia3 = {kept!r}")
    if page.is_visible("#langs"):
        settle(page, "en", "north", "PB")
    menu(page, "best")
    assert len(results(page)) == 3
    menu(page, "plan")
    assert "When to sow" in plan(page) and page.problems == []


VOICES = """window.said=[];window.SpeechSynthesisUtterance=function(t){this.text=t};
Object.defineProperty(window,'speechSynthesis',{value:{getVoices:()=>%s,speak(u){said.push([u.lang,u.text]);setTimeout(()=>u.onend(),%d)},cancel(){said.push('stop')}}})"""


def test_read_aloud(server, browser):
    page = visit(browser, 1280, 760, VOICES % ("[{lang:'en-GB'},{lang:'en-IN'},{lang:'hi_IN'}]", 5))
    settle(page, "en", "north", "PB")
    said = "()=>said.filter(s=>s!='stop').splice(0)"
    for name, words in (("farm", ["Your soil: Alluvial", "Rainfall: 65 mm, Low"]), ("best", ["Best crops for your farm"]), ("plan", ["Wheat", "When to sow", "Sow: November – December"]), ("field", ["Wheat: Harvest"])):
        menu(page, name)
        if name == "best":
            results(page)
        if name == "plan":
            plan(page)
        page.evaluate("()=>{said.length=0}")
        page.click("#say")
        until(page, "()=>document.querySelector('#say').ariaPressed=='false'")
        heard = page.evaluate(said)
        assert {lang for lang, _ in heard} == {"en-IN"} and set(words) <= {t for _, t in heard}, heard
    page.click("#lang")
    page.click("[data-l=mai]")  # Maithili is read by a Hindi voice, which knows the script
    page.evaluate("()=>{said.length=0}")
    page.click("#say")
    until(page, "()=>document.querySelector('#say').ariaPressed=='false'")
    assert page.evaluate(said)[0][0] == "hi_IN"
    page.click("#lang")
    page.click("[data-l=ta]")
    page.click("#say")
    page.wait_for_selector("#tell")
    assert page.get_attribute("#say", "aria-pressed") == "false" and page.problems == []


def test_reading_stops_when_asked(server, browser):
    page = visit(browser, 1280, 760, VOICES % ("[{lang:'en-IN'}]", 400))
    settle(page, "en", "north", "PB")
    menu(page, "farm")
    for stop in ("#say", "#menu [data-view=field]"):
        page.click("#say")
        until(page, "()=>said.at(-1)!='stop'&&said.length")
        page.click(stop)
        assert page.get_attribute("#say", "aria-pressed") == "false" and page.evaluate("()=>said.at(-1)") == "stop"
        n = page.evaluate("()=>said.length")
        page.wait_for_timeout(900)
        assert page.evaluate("()=>said.length") == n


SAVED = """localStorage.verdia3 = JSON.stringify({farms: [{name: '', state: '%s', soil: 'red', crop: '%s', report: false, rain: 90, temp: 27, humidity: 60, growth: 85}], at: 0, lang: '%s', picked: true})"""
SIGNS = "()=>[...document.querySelectorAll('#plots button')].map(b=>b.textContent)"


def test_flight_over_the_fields(server, browser):
    page = visit(browser, 560, 520, SAVED % ("TN", "rice", "en"), moving=True)
    menu(page, "field")
    until(page, "()=>document.getElementById('msg').className=='off'", 120)
    page.click("#lift")
    assert page.inner_text("#hint") == "Crops grown here. Tap a field to go there." and not page.is_visible("#walk")
    until(page, "()=>document.querySelectorAll('#plots button').length>3", 240)
    # only crops with real records in this state are on the map
    grown = {"Rice", "Coconut", "Black gram", "Maize", "Green gram", "Cotton", "Banana", "Pigeon pea", "Chickpea"}
    names = page.evaluate(SIGNS)
    assert set(names) <= grown and len(set(names)) >= 3
    # names never cover each other
    boxes = page.evaluate("()=>[...document.querySelectorAll('#plots button')].map(b=>{const r=b.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom]})")
    assert not any(a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3] for i, a in enumerate(boxes) for b in boxes[i + 1:])
    # down into one of them
    other = next(n for n in names if n != "Rice")
    page.evaluate("n=>[...document.querySelectorAll('#plots button')].find(b=>b.textContent==n).click()", other)
    until(page, "()=>!document.body.classList.contains('up')&&!document.getElementById('fly').className&&!__f.flying", 240)
    assert page.get_attribute("#view", "aria-label") == f"Tamil Nadu, {other}"
    assert page.locator("#plots button").count() == 0 and page.is_visible("#walk")
    # up again, and back without choosing
    page.click("#lift")
    until(page, "()=>document.querySelectorAll('#plots button').length>1", 240)
    page.click("#lift")
    until(page, "()=>!__f.flying", 240)
    assert page.get_attribute("#view", "aria-label") == f"Tamil Nadu, {other}" and page.locator("#plots button").count() == 0
    # leaving the page on the way up puts everything back
    page.click("#lift")
    page.wait_for_timeout(1500)
    menu(page, "plan")
    menu(page, "field")
    assert page.evaluate("()=>__f.flying") == "" and not page.evaluate("()=>document.body.classList.contains('up')")
    assert page.problems == []


def test_photos_and_their_sources(server, browser):
    page = visit(browser, 900, 700, SAVED % ("KL", "coconut", "ml"))
    for name in ("rice", "sky", "air"):
        with urllib.request.urlopen(f"{URL}/photos/{name}.webp") as r:  # nosec B310: fixed local address
            assert r.headers["content-type"] == "image/webp"
    menu(page, "field")
    page.click("a[href='credits.html']")
    page.wait_for_selector("h1")
    assert page.locator("tbody tr").count() >= 20 and page.locator("main").evaluate("e=>getComputedStyle(e).maxWidth") == "1000px"
    page.click("a[href='./']")
    until(page, "()=>!!window.__f")
    assert page.problems == []


def test_home_screen_without_a_server(server, browser):
    """Weather and calendar that cannot be fetched must not freeze the home screen."""
    page = visit(browser, 900, 700, SAVED % ("PB", "wheat", "en"))
    page.route("**/api/**", lambda r: r.abort())
    page.route("**/data/calendar.json", lambda r: r.abort())
    page.reload()
    until(page, "()=>!!window.__f", 20)
    page.wait_for_timeout(500)
    assert page.locator("#cards button").count() == 4 and page.is_visible("#brand")
    menu(page, "farm")
    assert page.is_visible("#soil")


def test_menus_work_while_the_field_is_loading(server, browser):
    """A slow connection holds back the 3D photos, never the advice."""
    context = browser.new_context(viewport={"width": 390, "height": 780})
    context.add_init_script(SAVED % ("TN", "rice", "en"))
    held = []
    context.route("**/photos/*", lambda r: held.append(r))
    page = context.new_page()
    page.goto(URL + "/#still", wait_until="domcontentloaded")
    until(page, "()=>!!window.__f")
    assert not page.evaluate("()=>document.body.classList.contains('open')")
    menu(page, "best")
    assert len(results(page)) == 3 and held
    while held:
        held.pop().continue_()
        page.wait_for_timeout(30)
    until(page, "()=>document.body.classList.contains('open')")
    context.close()


def test_the_logo_leads_home_and_the_field_appears(server, browser):
    page = visit(browser, 1100, 700, SAVED % ("TN", "rice", "ta"))
    assert page.is_visible("#homename") and page.is_hidden("#view")  # home is a painting, the 3D rests
    assert page.evaluate("()=>[...document.querySelectorAll('[data-page=home] img')].every(i=>i.complete&&i.naturalWidth>100)")
    menu(page, "field")
    until(page, "()=>document.body.classList.contains('open')")
    page.wait_for_timeout(1300)
    assert page.evaluate("()=>getComputedStyle(document.getElementById('msg')).visibility") == "hidden"
    page.click("#brand")
    assert page.is_visible("#cards") and page.problems == []


def test_pointing_at_a_button_moves_the_painting(server, browser):
    page = visit(browser, 1280, 760, SAVED % ("TN", "rice", "en"))
    at = "()=>getComputedStyle(document.querySelector('#scene img')).transform"
    seen = {page.evaluate(at)}
    assert seen == {"none"}
    for name in ("farm", "best", "plan", "field"):
        page.hover(f"#cards [data-view={name}]")
        page.wait_for_timeout(1500)
        seen.add(page.evaluate(at))
        # the painting always fills its frame, and never spills over it
        assert page.evaluate("()=>{const f=document.querySelector('#scene').getBoundingClientRect(),p=document.querySelector('#scene img').getBoundingClientRect();return p.left<=f.left+1&&p.right>=f.right-1&&p.top<=f.top+1&&p.bottom>=f.bottom-1}"), name
    assert len(seen) == 5
    page.emulate_media(reduced_motion="reduce")
    page.wait_for_timeout(1500)
    assert page.evaluate(at) == "none"


def test_a_crop_is_chosen_before_its_plan(server, browser):
    page = visit(browser, 1280, 760, SAVED % ("PB", "wheat", "en"))
    # the plan stays out of sight until a crop is chosen, and closing the question changes nothing
    page.click("#cards [data-view=plan]")
    assert page.inner_text("#ct") == "Choose a crop" and page.is_hidden("[data-page=plan]") and "Three crops that suit your farm" in page.inner_text("#suggest")
    page.click("#close")
    page.wait_for_selector("#choose", state="hidden")
    assert page.is_visible("#cards")
    page.click("#cards [data-view=plan]")
    page.keyboard.press("Escape")
    page.wait_for_selector("#choose", state="hidden")
    page.click("#cards [data-view=plan]")
    page.click("#allcrops [data-crop=rice]")
    assert "When to sow" in plan(page) and page.inner_text("#crop b") == "Rice"
    # the browser's Back button goes back one step at a time: plan, question, home
    page.go_back()
    assert page.is_visible("#allcrops")
    page.go_back()
    assert page.is_hidden("#choose") and page.is_visible("#cards")
    # not sure which crop? best crops is there, and its cards open a plan
    page.click("#cards [data-view=plan]")
    page.click("#suggest")
    assert len(results(page)) == 3 and page.get_attribute("#menu [data-view=best]", "aria-current") == "page"
    page.click(".rec.top")
    assert "When to sow" in plan(page)
    # asked again from the menu, also from the map over the fields
    menu(page, "field")
    until(page, "()=>document.body.classList.contains('open')")
    page.click("#lift")
    page.click("#menu [data-view=plan]")
    page.click("#allcrops [data-crop=cotton]")
    assert page.inner_text("#crop b") == "Cotton" and "When to sow" in plan(page) and not page.evaluate("()=>document.body.classList.contains('up')")
    # only the crop question offers best crops
    page.click("#lang")
    assert page.is_hidden("#suggest") and page.problems == []


def test_nothing_covers_the_words_on_the_home_screen(server, browser):
    """The logo, the language button, the headline, the four buttons and the painting stay clear of each other, on any screen."""
    hits = """()=>{const R=s=>{const e=document.querySelector(s);if(!e||!e.offsetParent&&getComputedStyle(e).position!='fixed')return null;
      const g=document.createRange();g.selectNodeContents(e);const r=(e.tagName=='IMG'||s=='#tools'||s=='#scene')?e.getBoundingClientRect():g.getBoundingClientRect();return r.width?r:null};
      const cut=(a,b,t=0)=>a&&b&&a.left<b.right-b.width*t&&b.left+b.width*t<a.right&&a.top<b.bottom&&b.top<a.bottom, out=[];
      const words={line:R('#homename'),by:R('#verseby')};
      for(const b of document.querySelectorAll('#cards button')){const B=b.getBoundingClientRect(),w=b.querySelector('b'),g=document.createRange();g.selectNodeContents(w);const r=g.getBoundingClientRect();
        if(r.left<B.left||r.right>B.right||r.top<B.top||r.bottom>B.bottom) out.push('words outside '+b.dataset.view);
        for(const p of ['#scene','#homename','#verseby']) if(cut(B,R(p))) out.push(b.dataset.view+' '+p);
        if(B.left<0||B.right>innerWidth||innerWidth>860&&B.bottom>innerHeight) out.push(b.dataset.view+' off')}
      for(const [n,w] of Object.entries(words)){if(!w){out.push('no '+n);continue}
        for(const p of ['#scene','#brand img']) if(cut(w,R(p))) out.push(n+' '+p);
        if(w.left<0||w.right>innerWidth) out.push(n+' off')}
      const T=R('#tools'),L=R('#brand img'); if(T.left<0||T.right>innerWidth) out.push('tools off'); if(L.left<0||L.right>innerWidth) out.push('logo off');
      if(cut(T,L)&&!(L.top+L.height*.45>T.bottom-12&&T.left>L.left+L.width*.4)) out.push('tools logo');
      for(const [n,b] of [['tools',T],['logo',L]]) if(cut(b,R('#scene'))) out.push(n+' #scene');
      const rtl=document.dir=='rtl',l=words.line; if(l&&Math.abs(rtl?l.right-L.right:l.left-L.left)>16) out.push('headline not under the logo');
      return out}"""
    page = visit(browser, 1280, 760, SAVED % ("TN", "rice", "en"))
    page.wait_for_function("document.querySelector('#homename').textContent")
    bad = {}
    for lang in page.evaluate("import('/text.js').then(m=>m.LANGS.map(l=>l[0]))"):
        page.set_viewport_size({"width": 1280, "height": 760})
        page.click("#lang")
        page.click(f"[data-l={lang}]")
        page.wait_for_function("document.querySelector('#homename').textContent")
        for w, h in ((1920, 960), (1536, 730), (1366, 650), (1280, 600), (1024, 700), (900, 620), (414, 860), (360, 700), (320, 600)):
            page.set_viewport_size({"width": w, "height": h})
            page.wait_for_timeout(40)
            found = page.evaluate(hits)
            if found:
                bad[lang, w, h] = found
    assert not bad, '\n'.join(f'{k} {v}' for k, v in bad.items())


def test_each_language_loads_only_its_own_font(server, browser):
    files = {"en": [], "hi": ["anek-devanagari", "head-devanagari"], "bn": ["anek-bangla", "head-bangla"], "ta": ["anek-tamil", "head-tamil"], "or": ["anek-odia", "head-odia"], "ur": ["naskh"]}
    for lang, own in files.items():
        page = visit(browser, 1100, 700, "window.seen=1;" + SAVED % ("PB", "wheat", lang))
        for name in ("farm", "plan", "field"):
            menu(page, name)
        page.wait_for_timeout(400)
        got = page.evaluate("()=>performance.getEntriesByType('resource').map(e=>e.name).filter(n=>n.includes('/fonts/')).map(n=>n.split('/').pop().replace('.woff2',''))")
        assert sorted(set(got)) == sorted(["anek-latin", "head-latin", *own]), (lang, got)
        page.context.close()
