"""Write assets/releases.json: the latest release (tag, date, files) of every app on the site.

The site reads this one file instead of asking GitHub's API once per app on every visit: GitHub allows
only 60 such requests an hour per internet address, and a whole university network can share one.
Run by .github/workflows/releases.yml (every 30 minutes, on every push and by hand).
"""
import json
import os
import re
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OWNER = "jerjely"


def repos():
    found = []
    for name in ["index.html"] + ["apps/" + f for f in sorted(os.listdir(os.path.join(HERE, "apps")))]:
        with open(os.path.join(HERE, name), encoding="utf-8") as f:
            found += re.findall(r'data-repo="([^"]+)"', f.read())
    return sorted(set(found))


def latest(repo, token):
    req = urllib.request.Request("https://api.github.com/repos/%s/%s/releases/latest" % (OWNER, repo),
                                 headers={"Accept": "application/vnd.github+json",
                                          **({"Authorization": "Bearer " + token} if token else {})})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            rel = json.load(r)
    except urllib.error.HTTPError as e:
        if e.code == 404:                       # no release yet (or no repository yet)
            return None
        raise
    return {"tag_name": rel.get("tag_name"), "published_at": rel.get("published_at"),
            "assets": [{"name": a["name"], "size": a["size"], "browser_download_url": a["browser_download_url"]}
                       for a in rel.get("assets", [])]}


def main():
    token = os.environ.get("GITHUB_TOKEN", "")
    out = {}
    for repo in repos():
        out[repo] = latest(repo, token)
        print(repo, (out[repo] or {}).get("tag_name"), len((out[repo] or {}).get("assets", [])), "files")
    p = os.path.join(HERE, "assets", "releases.json")
    with open(p, "w", encoding="utf-8") as f:
        json.dump(out, f, indent=1, sort_keys=True)
        f.write("\n")


if __name__ == "__main__":
    main()
