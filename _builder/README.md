# Camp pages

One camp list in the admin, every page made from it: camps, cities, types, guides, homepage, sitemap, in Chinese and English.

**Add or change a camp:** admin → 新增营期 or 编辑 → fill in both languages → 保存 → 发布网站. A page needs a name in both languages, a city and an address. When dates, ages or price are missing, the page says "contact us to find out more" there, with WhatsApp and WeChat buttons; fill them in later and publish again.

**What happens after Publish:** the camp list is copied as it is at that moment (`se_publish`). A robot on GitHub (`pages.yml`) looks every 15 minutes, builds the pages from that copy, checks them, and puts them online. If a check fails, the website stays as it was.

| File | What it is |
|---|---|
| `build.py` | makes the pages |
| `check.py` | stops the upload if something is wrong |
| `content.py` | texts of the city, type and guide pages |
| `t.css`, `t.js` | look and behaviour |
| `upscale.py`, `models/` | makes small photos bigger and sharper with AI. Runs by itself while the pages are made |
| `config.json` | `base`: where the pages go; `live`: false hides them from Google; `home`: also make the homepage |
| `publish.py` | the same from this computer, one command |
| `backend/`, `admin/` | database, server and admin page |
| `tools/` | used once, to bring in the old list and the homepage design; `home_photos.py` makes the homepage photos sharp |

**Small photos:** a photo under about 1740 × 1300 is made bigger (up to 4 times) and sharper when the pages are made, once per photo. It runs on our own robot: free, and photos are not sent to an AI company. Faces are found first and kept as they are, because AI bends small faces. Settings are under `photos` in `config.json`: `wide` and `tall` (what counts as too small), `strength` (how much AI; 0 only enlarges), `minutes` (photos that do not fit in the time wait for the next run). The original photo is never changed.

Bring back an earlier version: `insert into se_publish (data) select data from se_publish where id = <number>;`
GitHub pauses the timer after 60 days without any change in the repository; pressing Run in Actions wakes it up.

**Back to the old website (before 25 Dec 2026):** the GitHub tag `before-new-site` holds it. Switch off the `pages` robot in GitHub Actions first, or it builds the new pages again.
