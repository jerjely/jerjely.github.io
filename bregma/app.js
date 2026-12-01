/* Bregma web viewer - coronal and sagittal slices of the Allen CCF,
 * streamed one slice at a time, with stereotaxic coordinates scaled to the
 * bregma-lambda distance measured on the animal. */
(function () {
  "use strict";

  var DATA = "data/";
  var CACHE_LIMIT = 48;

  var meta = null;
  var frame = null;
  var palette = {};            // palette index -> {acronym, name}
  var structures = [];
  var selected = null;         // the searched structure, highlighted
  var members = null;          // Set of palette indices to highlight

  var state = { ap: 0, dv: 0, ml: 0 };
  var slices = new Map();      // "plane:index" -> Promise<slice>
  var current = { coronal: null, sagittal: null };
  var loupe = null;            // {plane, col, row} while dragging

  var saved = [];              // the saved site list, persisted locally

  var el = {};
  ["coronal", "sagittal", "apSlider", "mlSlider", "apLabel", "mlLabel",
   "hereName", "readout", "track", "bl", "bregmaAp", "bregmaDv", "scaleMlDv",
   "searchBtn", "searchPane", "searchInput", "searchResults", "searchClose",
   "flipBtn", "atlasNote", "siteLabel", "saveBtn", "savedList", "savedCount",
   "copyBtn", "csvBtn", "clearBtn", "saveNote", "shareBtn", "shareAllBtn", "goAp", "goApRef", "goMl",
   "goMlSide", "goDv", "goDvRef", "goBtn", "goNote"].forEach(function (id) {
    el[id] = document.getElementById(id);
  });

  /* ------------------------------------------------------------ data -- */

  function sliceUrl(plane, i) {
    return DATA + plane + "/" + String(i).padStart(4, "0") + ".png";
  }

  function loadSlice(plane, i) {
    var key = plane + ":" + i;
    if (slices.has(key)) return slices.get(key);

    var p = fetch(sliceUrl(plane, i))
      .then(function (r) {
        if (!r.ok) throw new Error("slice " + i + " missing");
        return r.blob();
      })
      .then(createImageBitmap)
      .then(function (bmp) {
        var w = bmp.width, h = bmp.height;
        var src = document.createElement("canvas");
        src.width = w; src.height = h;
        var sctx = src.getContext("2d", { willReadFrequently: true });
        sctx.drawImage(bmp, 0, 0);
        bmp.close && bmp.close();

        var raw = sctx.getImageData(0, 0, w, h);
        var split = Coords.unpackSlice(raw.data, w, h);

        var pic = document.createElement("canvas");
        pic.width = w; pic.height = h;
        pic.getContext("2d").putImageData(new ImageData(split.grey, w, h), 0, 0);
        return {
          w: w, h: h, indices: split.indices,
          pic: pic, tint: null, tintFor: null,
        };
      });

    slices.set(key, p);
    if (slices.size > CACHE_LIMIT) {
      var oldest = slices.keys().next().value;
      if (oldest !== key) slices.delete(oldest);
    }
    return p;
  }

  /* Pre-render the highlight for the selected structure, once per slice. */
  function tintFor(slice) {
    if (!members) return null;
    if (slice.tint && slice.tintFor === selected) return slice.tint;

    var img = new ImageData(slice.w, slice.h);
    var d = img.data;
    var any = false;
    for (var k = 0, o = 0; k < slice.indices.length; k++, o += 4) {
      if (members.has(slice.indices[k])) {
        d[o] = 255; d[o + 1] = 170; d[o + 2] = 60; d[o + 3] = 115;
        any = true;
      }
    }
    if (!any) { slice.tint = null; slice.tintFor = selected; return null; }
    var c = document.createElement("canvas");
    c.width = slice.w; c.height = slice.h;
    c.getContext("2d").putImageData(img, 0, 0);
    slice.tint = c; slice.tintFor = selected;
    return c;
  }

  /* -------------------------------------------------------- geometry -- */

  function um(axis, index) { return index * meta.resolution_um[axis]; }

  /* Where the marker sits in each plane: [column, row]. */
  function markerFor(plane) {
    return plane === "coronal" ? [state.ml, state.dv] : [state.ap, state.dv];
  }

  function setFromPlane(plane, col, row) {
    if (plane === "coronal") { state.ml = col; state.dv = row; }
    else { state.ap = col; state.dv = row; }
    clampState();
  }

  function clampState() {
    var s = meta.shape;
    state.ap = Math.max(0, Math.min(s.ap - 1, state.ap));
    state.dv = Math.max(0, Math.min(s.dv - 1, state.dv));
    state.ml = Math.max(0, Math.min(s.ml - 1, state.ml));
  }

  function surfaceDvUm(slice) {
    var row = Coords.surfaceRow(slice.indices, slice.w, slice.h, state.ml);
    return row === null ? null : um("dv", row);
  }

  /* --------------------------------------------------------- drawing -- */

  function draw(plane) {
    var slice = current[plane];
    var canvas = el[plane];
    if (!slice) return;

    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var cssW = canvas.clientWidth || 320;
    var cssH = cssW * slice.h / slice.w;
    if (canvas.width !== Math.round(cssW * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }
    canvas.style.height = cssH + "px";

    var ctx = canvas.getContext("2d");
    var s = canvas.width / slice.w;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(slice.pic, 0, 0, canvas.width, canvas.height);

    var tint = tintFor(slice);
    if (tint) ctx.drawImage(tint, 0, 0, canvas.width, canvas.height);

    var m = markerFor(plane);
    var x = (m[0] + 0.5) * s, y = (m[1] + 0.5) * s;

    ctx.strokeStyle = "rgba(255,122,89,.45)";
    ctx.lineWidth = Math.max(1, dpr);
    ctx.beginPath();
    ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height);
    ctx.moveTo(0, y); ctx.lineTo(canvas.width, y);
    ctx.stroke();

    ctx.strokeStyle = "#fff";
    ctx.lineWidth = Math.max(2, 2 * dpr);
    ctx.beginPath(); ctx.arc(x, y, 7 * dpr, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = "#ff4646";
    ctx.lineWidth = Math.max(1, dpr);
    ctx.beginPath(); ctx.arc(x, y, 7 * dpr, 0, Math.PI * 2); ctx.stroke();

    if (loupe && loupe.plane === plane) drawLoupe(ctx, slice, canvas, dpr);
  }

  /* A magnified inset, because a fingertip covers a lot of voxels. */
  function drawLoupe(ctx, slice, canvas, dpr) {
    var R = 11;                              // voxels either side
    var size = Math.min(canvas.width * 0.42, 190 * dpr);
    var pad = 8 * dpr;
    var m = markerFor(loupe.plane);
    var left = (m[0] + 0.5) * (canvas.width / slice.w) > canvas.width / 2;
    var x0 = left ? pad : canvas.width - size - pad;
    var y0 = pad;

    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, size, size);
    ctx.clip();
    ctx.fillStyle = "#0c1215";
    ctx.fillRect(x0, y0, size, size);
    ctx.imageSmoothingEnabled = false;
    var span = R * 2 + 1;
    ctx.drawImage(slice.pic, m[0] - R, m[1] - R, span, span, x0, y0, size, size);
    var tint = tintFor(slice);
    if (tint) ctx.drawImage(tint, m[0] - R, m[1] - R, span, span, x0, y0, size, size);

    var px = size / span;
    ctx.strokeStyle = "#ff4646";
    ctx.lineWidth = Math.max(1.5, dpr);
    ctx.strokeRect(x0 + R * px, y0 + R * px, px, px);
    ctx.restore();

    ctx.strokeStyle = "rgba(255,255,255,.35)";
    ctx.lineWidth = dpr;
    ctx.strokeRect(x0, y0, size, size);
  }

  /* -------------------------------------------------------- readout -- */

  function nameOf(index) {
    if (!index) return { acronym: "-", name: "outside the brain" };
    return palette[index] || { acronym: "?", name: "unknown" };
  }

  function refreshReadout() {
    var cor = current.coronal;
    if (!cor) return;

    var here = nameOf(cor.indices[state.dv * cor.w + state.ml]);
    el.hereName.textContent = here.acronym === "-"
      ? "outside the brain"
      : here.acronym + " — " + here.name;

    var surf = surfaceDvUm(cor);
    var d = frame.describe(um("ap", state.ap), um("dv", state.dv), um("ml", state.ml), surf);

    var rows = [
      ["AP from bregma", fmt(d.apBregmaMm), true],
      ["AP from lambda", fmt(d.apLambdaMm), true],
      ["ML from midline", d.mlMm.toFixed(2) + " mm " + d.mlSide, true],
      ["DV from dura", d.dvSurfaceMm == null ? "n/a" : fmt(d.dvSurfaceMm), true],
      ["DV from bregma", fmt(d.dvBregmaMm), false],
      ["AP scale", d.scale.toFixed(3), false],
    ];
    el.readout.innerHTML = rows.map(function (r) {
      return "<dt>" + r[0] + "</dt><dd" + (r[2] ? ' class="key"' : "") + ">" + r[1] + "</dd>";
    }).join("");

    var track = Coords.trackDown(cor.indices, cor.w, cor.h, state.ml, state.dv);
    el.track.innerHTML = track.filter(function (t) { return t.index !== 0; })
      .map(function (t) {
        var n = nameOf(t.index);
        var mm = (t.voxels * meta.resolution_um.dv / 1000).toFixed(2);
        return "<li>" + n.acronym + " <em>" + mm + " mm</em></li>";
      }).join("") || "<li>the track does not enter the brain here</li>";

    el.apLabel.textContent = "AP " + fmt(d.apBregmaMm) + "  ·  λ " + fmt(d.apLambdaMm);
    el.mlLabel.textContent = "ML " + d.mlMm.toFixed(2) + " " + d.mlSide;
  }

  function fmt(mm) { return (mm >= 0 ? "+" : "") + mm.toFixed(2) + " mm"; }

  /* ---------------------------------------------------------- update -- */

  function refresh(planes) {
    clampState();
    var jobs = (planes || ["coronal", "sagittal"]).map(function (plane) {
      var i = plane === "coronal" ? state.ap : state.ml;
      return loadSlice(plane, i).then(function (slice) {
        current[plane] = slice;
        draw(plane);
      });
    });
    el.apSlider.value = state.ap;
    el.mlSlider.value = state.ml;
    return Promise.all(jobs).then(refreshReadout).catch(function (err) {
      el.hereName.textContent = "Could not load a slice: " + err.message;
    });
  }

  /* ----------------------------------------------------- interaction -- */

  function voxelAt(plane, ev) {
    var canvas = el[plane];
    var slice = current[plane];
    if (!slice) return null;
    var r = canvas.getBoundingClientRect();
    var s = r.width / slice.w;
    var col = Math.floor((ev.clientX - r.left) / s);
    var row = Math.floor((ev.clientY - r.top) / s);
    if (col < 0 || row < 0 || col >= slice.w || row >= slice.h) return null;
    return [col, row];
  }

  function wirePointer(plane) {
    var canvas = el[plane];
    var dragging = false;

    function apply(ev) {
      var v = voxelAt(plane, ev);
      if (!v) return;
      setFromPlane(plane, v[0], v[1]);
      loupe = { plane: plane };
      // the other plane's slice index may have changed
      refresh();
    }

    canvas.addEventListener("pointerdown", function (ev) {
      dragging = true;
      canvas.setPointerCapture(ev.pointerId);
      apply(ev);
      ev.preventDefault();
    });
    canvas.addEventListener("pointermove", function (ev) {
      if (!dragging) return;
      apply(ev);
      ev.preventDefault();
    });
    ["pointerup", "pointercancel"].forEach(function (name) {
      canvas.addEventListener(name, function () {
        dragging = false;
        loupe = null;
        draw(plane);
      });
    });
  }

  function wireControls() {
    el.apSlider.addEventListener("input", function () {
      state.ap = +el.apSlider.value;
      refresh(["coronal"]).then(function () { draw("sagittal"); });
    });
    el.mlSlider.addEventListener("input", function () {
      state.ml = +el.mlSlider.value;
      refresh(["sagittal"]).then(function () { draw("coronal"); });
    });

    document.querySelectorAll("[data-nudge]").forEach(function (b) {
      b.addEventListener("click", function () {
        var parts = b.dataset.nudge.split(":");
        state[parts[0]] += +parts[1];
        refresh();
      });
    });

    el.flipBtn.addEventListener("click", function () {
      state.ml = meta.shape.ml - 1 - state.ml;
      refresh();
    });

    el.bl.addEventListener("input", function () {
      var v = parseFloat(el.bl.value);
      if (v > 0) { frame.blMeasuredMm = v; refreshReadout(); }
    });
    el.bregmaAp.addEventListener("input", function () {
      frame.bregmaApUm = parseFloat(el.bregmaAp.value) || 0; refreshReadout();
    });
    el.bregmaDv.addEventListener("input", function () {
      frame.bregmaDvUm = parseFloat(el.bregmaDv.value) || 0; refreshReadout();
    });
    el.scaleMlDv.addEventListener("change", function () {
      frame.scaleMlDv = el.scaleMlDv.checked; refreshReadout();
    });

    window.addEventListener("resize", function () {
      draw("coronal"); draw("sagittal");
    });
  }

  /* ----------------------------------------------------------- search -- */

  function openSearch(open) {
    el.searchPane.hidden = !open;
    if (open) { el.searchInput.focus(); el.searchInput.select(); }
  }

  function runSearch(q) {
    q = q.trim().toLowerCase();
    var hits;
    if (!q) hits = structures.slice(0, 80);
    else {
      var exact = [], starts = [], contains = [];
      structures.forEach(function (s) {
        var a = s.acronym.toLowerCase();
        if (a === q) exact.push(s);
        else if (a.indexOf(q) === 0) starts.push(s);
        else if (s.name.toLowerCase().indexOf(q) >= 0) contains.push(s);
      });
      hits = exact.concat(starts, contains).slice(0, 120);
    }

    el.searchResults.innerHTML = hits.map(function (s, i) {
      return '<li data-i="' + i + '"><b>' + s.acronym + "</b><small>" + s.name + "</small></li>";
    }).join("");
    el.searchResults.querySelectorAll("li").forEach(function (li) {
      li.addEventListener("click", function () { choose(hits[+li.dataset.i]); });
    });
  }

  function choose(s) {
    selected = s.acronym;
    members = new Set(s.members || []);
    slices.forEach(function (p) { p.then(function (sl) { sl.tint = null; sl.tintFor = null; }); });
    state.ap = s.ap; state.dv = s.dv; state.ml = s.ml;
    openSearch(false);
    refresh();
  }

  /* ------------------------------------------------------ saved sites -- */

  function describeHere() {
    var cor = current.coronal;
    var surf = cor ? surfaceDvUm(cor) : null;
    return frame.describe(um("ap", state.ap), um("dv", state.dv),
                          um("ml", state.ml), surf);
  }

  function structureHere() {
    var cor = current.coronal;
    if (!cor) return "";
    return nameOf(cor.indices[state.dv * cor.w + state.ml]).acronym;
  }

  function renderSaved() {
    el.savedCount.textContent = saved.length;
    if (!saved.length) {
      el.savedList.innerHTML =
        '<li class="empty"><span class="what"><small>nothing saved yet</small>' +
        "</span></li>";
      return;
    }
    el.savedList.innerHTML = saved.map(function (s, i) {
      var dv = s.dv_surface_mm == null ? "n/a" : s.dv_surface_mm.toFixed(2);
      return '<li><span class="what" data-go="' + i + '">' +
        "<b>" + escapeHtml(s.label) + "</b><small>AP " + s.ap_bregma_mm.toFixed(2) +
        " · λ " + s.ap_lambda_mm.toFixed(2) + " · ML " + s.ml_mm.toFixed(2) + " " +
        s.ml_side + " · DV " + dv + " · B-L " + s.bregma_lambda_mm +
        '</small></span><button class="drop" data-drop="' + i +
        '" aria-label="Remove">×</button></li>';
    }).join("");

    el.savedList.querySelectorAll("[data-go]").forEach(function (node) {
      node.addEventListener("click", function () {
        var s = saved[+node.dataset.go];
        state.ap = s.ap; state.dv = s.dv; state.ml = s.ml;
        refresh();
      });
    });
    el.savedList.querySelectorAll("[data-drop]").forEach(function (node) {
      node.addEventListener("click", function () {
        saved.splice(+node.dataset.drop, 1);
        persist();
      });
    });
  }

  function escapeHtml(text) {
    return String(text).replace(/[&<>"]/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch];
    });
  }

  function persist() {
    var ok = Sites.save(window.localStorage, saved);
    el.saveNote.textContent = ok
      ? "Kept in this browser. Export the CSV for anything you need to keep."
      : "This browser will not store the list (private mode?) - export the CSV.";
    renderSaved();
  }

  function download(name, text, type) {
    var blob = new Blob([text], { type: type });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  /** Hand text (and a CSV file where the platform allows it) to the OS
   *  share sheet, falling back to the clipboard on desktop browsers. */
  function shareOut(title, text, file) {
    if (navigator.share) {
      var payload = { title: title, text: text };
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        payload.files = [file];
      }
      navigator.share(payload).then(function () {
        el.saveNote.textContent = "Shared.";
      }, function (err) {
        if (err && err.name === "AbortError") return;   // the user dismissed it
        copyOut(text);
      });
      return;
    }
    copyOut(text);
  }

  function copyOut(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        el.saveNote.textContent = "Copied to the clipboard.";
      }, function () { download("sites.txt", text, "text/plain"); });
    } else {
      download("sites.txt", text, "text/plain");
    }
  }

  function currentSite() {
    return Sites.makeSite({
      label: el.siteLabel.value,
      structure: selected || structureHere(),
      ap: state.ap, dv: state.dv, ml: state.ml,
      described: describeHere(),
      blMeasuredMm: frame.blMeasuredMm,
    });
  }

  function wireSaving() {
    el.saveBtn.addEventListener("click", function () {
      if (!current.coronal) return;
      saved.push(currentSite());
      el.siteLabel.value = "";
      persist();
    });

    el.shareBtn.addEventListener("click", function () {
      if (!current.coronal) return;
      var site = currentSite();
      var link = Sites.shareLink(window.location.href, site);
      shareOut("Bregma - " + site.label,
               Sites.toText([site]) + "\n" + link);
    });

    el.shareAllBtn.addEventListener("click", function () {
      if (!saved.length) return;
      var csv = Sites.toCSV(saved);
      var file = null;
      try {
        file = new File([csv], "injection_sites.csv", { type: "text/csv" });
      } catch (e) {
        file = null;                       // older browsers have no File ctor
      }
      shareOut("Bregma - " + saved.length + " sites", Sites.toText(saved), file);
    });

    el.copyBtn.addEventListener("click", function () {
      if (!saved.length) return;
      var text = Sites.toText(saved);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function () {
          el.saveNote.textContent = "Copied " + saved.length + " site(s).";
        }, function () { download("sites.txt", text, "text/plain"); });
      } else {
        download("sites.txt", text, "text/plain");
      }
    });

    el.csvBtn.addEventListener("click", function () {
      if (!saved.length) return;
      download("injection_sites.csv", Sites.toCSV(saved), "text/csv");
    });

    el.clearBtn.addEventListener("click", function () {
      if (!saved.length) return;
      if (!window.confirm("Remove all " + saved.length + " saved sites?")) return;
      saved = [];
      persist();
    });
  }

  /* -------------------------------------------------- typed coordinates -- */

  function goToTyped() {
    var apMm = parseFloat(el.goAp.value);
    var mlMm = parseFloat(el.goMl.value);
    var dvMm = parseFloat(el.goDv.value);
    if (isNaN(apMm) && isNaN(mlMm) && isNaN(dvMm)) {
      el.goNote.textContent = "Type at least one coordinate.";
      return;
    }

    if (!isNaN(apMm)) {
      var fromBregma = el.goApRef.value === "lambda"
        ? apMm - frame.blMeasuredMm
        : apMm;
      state.ap = Math.round(frame.apUmFromBregmaMm(fromBregma) / meta.resolution_um.ap);
    }
    if (!isNaN(mlMm)) {
      state.ml = Math.round(
        frame.mlUmFromMm(mlMm, el.goMlSide.value) / meta.resolution_um.ml
      );
    }
    clampState();

    /* depth from the dura needs the surface above the new column, so the
       coronal slice has to be in hand before dv can be resolved */
    refresh(["coronal"]).then(function () {
      if (!isNaN(dvMm)) {
        var dvUm;
        if (el.goDvRef.value === "dura") {
          var surf = surfaceDvUm(current.coronal);
          if (surf == null) {
            el.goNote.textContent =
              "That AP and ML is outside the brain, so there is no dura to measure from.";
            return;
          }
          dvUm = frame.dvUmFromSurfaceMm(dvMm, surf);
        } else {
          dvUm = frame.dvUmFromBregmaMm(dvMm);
        }
        state.dv = Math.round(dvUm / meta.resolution_um.dv);
      }
      clampState();
      return refresh().then(function () {
        var here = structureHere();
        el.goNote.textContent = here && here !== "-"
          ? "Landed in " + here + "."
          : "That point is outside the brain.";
      });
    });
  }

  /* ------------------------------------------------------------- boot -- */

  function boot() {
    fetch(DATA + "meta.json")
      .then(function (r) {
        if (!r.ok) throw new Error("meta.json not found - run tools/export_web.py");
        return r.json();
      })
      .then(function (m) {
        meta = m;
        m.palette.forEach(function (p) { palette[p.i] = p; });
        structures = m.structures;

        frame = new Coords.Frame({
          midlineMlUm: m.midline_ml_um,
          bregmaApUm: m.bregma.ap_um,
          bregmaDvUm: m.bregma.dv_um,
          blReferenceMm: m.bl_reference_mm,
          blMeasuredMm: m.bl_reference_mm,
        });

        el.bl.value = m.bl_reference_mm;
        el.bregmaAp.value = m.bregma.ap_um;
        el.bregmaDv.value = m.bregma.dv_um;
        el.apSlider.max = m.shape.ap - 1;
        el.mlSlider.max = m.shape.ml - 1;
        el.atlasNote.textContent =
          m.atlas + " · " + m.shape.ap + "×" + m.shape.dv + "×" + m.shape.ml +
          " voxels at " + m.resolution_um.ap + " µm";

        var params = new URLSearchParams(window.location.search);
        var shared = Sites.fromQuery(function (k) { return params.get(k); });
        if (shared) {
          state.ap = shared.ap; state.dv = shared.dv; state.ml = shared.ml;
          if (shared.bregma_lambda_mm) {
            frame.blMeasuredMm = shared.bregma_lambda_mm;
            el.bl.value = shared.bregma_lambda_mm;
          }
          if (shared.label) el.siteLabel.value = shared.label;
        } else {
          state.ap = Math.round(m.shape.ap * 0.62);
          state.dv = Math.round(m.shape.dv * 0.35);
          state.ml = Math.round(m.shape.ml * 0.62);
        }

        wirePointer("coronal");
        wirePointer("sagittal");
        wireControls();
        wireSaving();
        el.goBtn.addEventListener("click", goToTyped);
        [el.goAp, el.goMl, el.goDv].forEach(function (input) {
          input.addEventListener("keydown", function (ev) {
            if (ev.key === "Enter") goToTyped();
          });
        });
        saved = Sites.load(window.localStorage);
        renderSaved();
        runSearch("");
        return refresh();
      })
      .catch(function (err) {
        el.hereName.textContent = err.message;
      });

    el.searchBtn.addEventListener("click", function () { openSearch(true); });
    el.searchClose.addEventListener("click", function () { openSearch(false); });
    el.searchInput.addEventListener("input", function () { runSearch(el.searchInput.value); });

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("sw.js").catch(function () {});
    }
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
