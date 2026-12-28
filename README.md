# Verdia

![Verdia: the home screen, the 3D field, the map of fields and a crop plan](docs/verdia.jpg)

Helps Indian farmers plan a farm, in 16 languages, around a 3D field they can walk in. There is a home screen and four menus:

| Menu | What it does |
|---|---|
| **My farm** | Soil, weather wheels, live weather, a soil report, and up to 10 saved farms |
| **Best crops** | The three best crops with risk, reasons and sowing months, and what changes if the rains fail |
| **Crop plan** | Asks which of 26 crops first, then shows when to sow it, what the soil needs, and what to grow after it. Best crops is offered there too, for anyone who isn't sure |
| **Field view** | Look all around, walk, and turn the season wheel to watch the crop grow. **See from above** lifts you up over a map of fields planted with the crops your state really grows. Tap a field to fly down into it |

"Read aloud" reads any screen, for people who would rather listen.

## The look

One painting sets everything: The Gleaners by Jean-François Millet (1857). The paper colour comes from its sky, the ink from its shadows and the green from its field. Under the name is a line from the Tirukkural's chapter on farming (verse 1031): in Tamil as written, in the other languages in our own translation. Beside the painting are four large green buttons. Point at one and the painting moves in to the part that goes with it: the haystacks for My farm, the wheat in her hand for Best crops, hands in the soil for Crop plan, the open field and village for Field view. It stays still for people who ask their device for less motion. Green marks what to press. In the field, the crop board shows the crop's name in the farmer's language. The plain paper carries soft prints of leaves, fruits and vegetables from old botanical plates, and they fade out behind the words. The painting and the plates are public domain.

The name and the English headings are set in [Gloock](https://github.com/duartp/gloock), with sharp serifs and strong thick and thin strokes. Headings in Indian scripts are set in [Tiro](https://github.com/TiroTypeworks/Indigo), with Noto Serif for Malayalam, Gujarati and Odia. Everything else is set in [Anek](https://github.com/EkType/Anek), one family drawn for the Indian scripts, with Noto Naskh Arabic for Urdu. Each language loads only its own files. All fonts are under the SIL Open Font License (`frontend/fonts/OFL.txt`).

## Run it

- **Windows:** double-click `start.bat`
- **Mac or Linux:** `sh start.sh`

It needs Python 3.11 or newer. The first start downloads two packages, so do it once with internet. Use Chrome or Edge for the smoothest 3D. After that it runs with no connection at all, except for live weather.

To open it on phones on the same Wi-Fi: `start.bat --lan`

## What's inside

| Part | How |
|---|---|
| App | Plain HTML, CSS and JavaScript. 16 languages, right-to-left Urdu, phone and laptop |
| 3D farm | Three.js. True 3D plants covered with real photos of leaves, ears, flowers and fruits, on photographed soil under a real sky: 26 crops, 8 landscapes, live shadows and weather. Sources are in `CREDITS.md` and in the app |
| Map of fields | About 100 plots, planted with the state's crops from the government records. Crops with more land get more plots |
| Server | Python, FastAPI. Serves the app and the API |
| Model | Random forest plus a range check, stored as plain JSON. Runs on the server, and in the browser if the server is lost |

```
backend/    app.py (server), model.py (scoring), plan.py (crop plans), weather.py (live weather)
frontend/   the app; app.js runs the menus, text.js has every word
            field.js is the 3D farm and the map, plants.js builds the crops, scenery.js the trees and the farmhouse
            logo.svg, icon.svg, art/ and fonts/ are the look. The colours are at the top of style.css
            photos/ has the plant, soil and sky pictures; photos.js and scene.js say where each piece is in them
            model.js and plan.js are the offline copies of the two Python files
ml/         train.py, build_states.py and build_calendar.py, which make the files in frontend/data
tests/      178 tests, plus 20 browser journeys in tests/e2e
```

## How the 3D plants are made

1. Single leaves, ears, flowers, pods and fruits are cut out of freely licensed photos and laid out flat, one picture sheet per crop (8 to 160 KB each).
2. `plants.js` grows each crop from its own shape rules and lays the photo pieces on it. The colour then follows age, feeding and thirst, so one photo serves from seedling to harvest and through a drought.
3. Plants near you are full 3D. Further out, the app photographs those same plants on the spot and uses the pictures, which keeps it fast on an ordinary laptop.
4. It looks for the sharpest picture that still runs smoothly on the device.

## How good is the model?

Measured on 440 rows that were never used for training. "Top 3" means the right crop was among the three shown.

| Inputs | Before | Now: best crop | Now: top 3 |
|---|---|---|---|
| Exactly as in the data | 99.5% / 100% | 99.1% | 100% |
| Roughly right (shifted about 5% of the range) | 88.4% / 99.1% | 94.5% | 99.8% |
| A farmer's estimate (shifted about 10%) | 66.4% / 92.3% | 76.4% | 94.8% |

"Before" is the same method without training on roughened copies of the data (best crop / top 3).

**The near-perfect first row is not real-world accuracy.** The public data is unusually tidy, so almost any method scores 99% on it. The third row is closer to how people would use this. Nothing here has been checked in real fields.

## Data

- **Crops:** Crop Recommendation Dataset (Kaggle), 2,200 rows, 22 crops, built by its authors from rainfall, climate and fertiliser data for India. Check its Kaggle page for licence terms before any commercial use.
- **States:** district-wise crop production statistics, Ministry of Agriculture, data.gov.in, 1997-2015. Used for "Crops in your state" and "Grown in your state". A crop with no record in the state is marked down. The same records say which seasons each crop is grown in, state by state (2003-2015), which decides "What to grow next".
- **Sowing and harvest months:** `ml/data/calendar.csv`, with a source for every row in `ml/data/calendar_sources.md`. Rows marked 8 there are common practice that we could not match to a document. Check those first.
- **Live weather:** Open-Meteo.com, data under CC BY 4.0, free for non-commercial use. Our server asks for one farming area in each state and keeps the answer for half an hour.

## How the crop plan decides

- **Soil advice** compares the farm's values with the range each crop has in the training data, and says add, right, or too much. It never gives an amount, because the data's units aren't documented. Wheat, mustard, barley and tea aren't in that data, so they only get pH advice.
- **What to grow next** takes the next season with a crop that can still be sown after the harvest, and shows the state's biggest crops in it. If the crop just grown isn't a pulse and the state grows one, one of the three is a pulse, which puts nitrogen back in the soil.

## Limits we know about

- The model can't score wheat, mustard, barley or tea, because the data doesn't include them. The app says so and shows them separately.
- Starting values for each state and soil are rough examples, not measurements. The rainfall scale is the data's own, and its period isn't documented.
- Records stop in 2015, miss Delhi and Lakshadweep, and are thin on fruit.
- Sowing months are usual ones for a state, not for a village or a year.
- Live weather sets temperature and humidity only. Real rainfall is on a different scale from the training data, so it is shown but not fed to the model.
- The map shows a state's biggest crops from the records, all at their best stage, whatever the month. It is a picture of what the state grows, not of real field borders. The number of plots only roughly follows the land area, so that small crops can be seen too. Delhi borrows Haryana's crops and Lakshadweep borrows Kerala's.
- Some plants use a close look-alike where no free photo was good enough, for example sorghum leaves for maize. `CREDITS.md` lists them all.
- Read aloud uses the voices on the device. Windows and Android usually have Hindi and English. Other languages depend on the device, and the app says when there is no voice. Maithili, Nepali and Konkani are read by a Hindi or Marathi voice.
- Translations need checking by native speakers, above all Konkani, Maithili, Odia and Assamese.
- It doesn't know prices, water supply, pests or seed availability. Farmers should ask their local farm office before planting.

## Security

Strict content security policy with no inline scripts, nothing loaded from other sites, one fixed outside address (the weather service) that visitors can't change, exact input limits, 2 KB request cap, rate limit per address, host-name check, errors that never reveal input or internals, no pickle files, no accounts, no cookies and no stored personal data. Saved farms stay in the browser. The tests in `tests/test_security.py` cover each of these.

It is built to run on your own computer or Wi-Fi. Before putting it on the public internet, add HTTPS and set `VERDIA_HOSTS` to your domain. Behind a proxy, the rate limit would also need the visitor's real address.

## Tests

```
pip install -r requirements-dev.txt
python -m pytest
playwright install chromium
python -m pytest tests/e2e
```
