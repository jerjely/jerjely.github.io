"""Insert the Bregma card at the top of jerjely.github.io/index.html.

Run once, from the site repository:

    python add_bregma_card.py                 # index.html in this folder
    python add_bregma_card.py path/to/index.html

It writes index.html.bak first, refuses to run twice, and tells you what it
did. If it cannot find the place to insert, it says so and changes nothing.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

BLOCK = """
  <h2 class="group">Surgery</h2>

  <article class="proj" style="--accent:#2bb3a3" data-repo="Bregma">
    <a class="logo-link" href="apps/bregma.html" tabindex="-1" aria-hidden="true">
      <img class="logo" src="assets/bregma.png" alt="">
    </a>
    <div class="body">
      <div class="title">
        <h2><a href="apps/bregma.html">Bregma</a></h2>
        <span class="long">Stereotaxic injection planning on the Allen Mouse Brain Atlas</span>
      </div>
      <p class="desc">Pick a target structure, enter the bregma&ndash;lambda distance
        measured on the animal, and read off AP, ML and depth. Hovering names the
        structure under the cursor, and the track list shows what the pipette
        crosses on the way down. There is a browser version for use at the rig.</p>
      <ul class="facts">
        <li>Allen Mouse Brain Atlas</li>
        <li>AP from bregma or lambda, depth from the dura</li>
        <li>Scaled to the measured bregma&ndash;lambda</li>
      </ul>
      <p class="doc-links"><a class="btn" href="bregma/">Open Bregma in the browser</a></p>
      <div class="dl" data-dl></div>
      <div class="meta" data-meta>
        <a class="more" href="apps/bregma.html">More about Bregma →</a>
      </div>
    </div>
  </article>
"""


CARD_RE = re.compile(
    r'\n?[ \t]*<article\b[^>]*data-repo="Bregma"[^>]*>.*?</article>',
    re.S,
)


def insert(html: str) -> tuple[str, str]:
    """Return the new html and a message, or raise ValueError.

    If a Bregma card is already present it is replaced in place, so the
    script can be re-run after the card changes without restoring a backup.
    """
    if 'data-repo="Bregma"' in html:
        if not CARD_RE.search(html):
            raise ValueError(
                "a Bregma card is here but could not be matched for replacing; "
                "edit index.html by hand"
            )
        new = CARD_RE.sub("\n" + BLOCK.split("<article", 1)[1].join(
            ["  <article", ""]).rstrip(), html, count=1)
        return new, "existing card updated in place"

    match = re.search(r'<main\b[^>]*class="[^"]*projects[^"]*"[^>]*>', html)
    if not match:
        raise ValueError(
            'could not find the <main class="projects"> tag - insert the card '
            "by hand instead"
        )
    at = match.end()
    return html[:at] + BLOCK + html[at:], "inserted at the top of the project list"


def main(argv: list[str]) -> int:
    target = Path(argv[1]) if len(argv) > 1 else Path("index.html")
    if not target.exists():
        print(f"  {target} not found. Run this from the site repository, or "
              f"pass the path to index.html.")
        return 1

    html = target.read_text(encoding="utf-8")
    try:
        new, message = insert(html)
    except ValueError as exc:
        print(f"  Nothing changed: {exc}")
        return 1

    backup = target.with_suffix(target.suffix + ".bak")
    backup.write_text(html, encoding="utf-8")
    target.write_text(new, encoding="utf-8")
    print(f"  {target}: {message}")
    print(f"  previous version kept as {backup.name}")
    print("  check it, then commit index.html, apps/bregma.html and "
          "assets/bregma.png")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
