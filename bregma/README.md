# Bregma on the web

The phone version of [Bregma](https://github.com/jerjely/Bregma): the whole
Allen CCF at full resolution, one slice fetched at a time, coronal and
sagittal, with the same coordinate maths as the desktop app.

## Putting the data in

The `data/` folder is generated, not committed by hand. From a machine that
already has the atlas (the desktop app downloads it on first launch):

```bash
cd ~/code/Bregma
conda activate bregma
python tools/export_web.py --out ~/code/jerjely.github.io/bregma/data
```

That writes one PNG per coronal and per sagittal slice, plus `meta.json`.
Each PNG carries the picture in its blue channel and the structure label
packed into red and green, so one fetch per slice serves both the image and
the hover lookup.

## Checking it before pushing

GitHub Pages serves this as static files, but `file://` will not do — the
service worker and `fetch` need a real origin:

```bash
cd ~/code/jerjely.github.io/bregma
python -m http.server 8000      # then open http://localhost:8000
```

Tests for the coordinate maths, which mirror the desktop app's:

```bash
node tests/coords.test.js
```

## Linking it from the site

Add a card to the index page pointing at `bregma/`, in the Rigs or
Electrophysiology group, alongside the desktop download.
