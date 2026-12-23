"""Microsoft Store listing images of Descall (Partner Center submission API).

    python desktop/tools/store/store_listing.py check     # offline: every image exists, right size
    python desktop/tools/store/store_listing.py status    # read only: live listing, pending submission
    python desktop/tools/store/store_listing.py draft     # new submission with our images, not committed
    python desktop/tools/store/store_listing.py submit    # the same, committed for certification

Images: images/<language>/<name>.webp (small in the repo), turned into the PNG the Store wants.
A new submission is a copy of the published one: package, texts and age rating stay as they are,
only the images change. A pending submission (a version in certification, a draft of the owner) is
never touched: draft / submit stop with a message.
Env: MSSTORE_TENANT_ID, MSSTORE_CLIENT_ID, MSSTORE_CLIENT_SECRET (same secrets as tauri-store.yml).
Run by .github/workflows/store-listing.yml.
"""
import base64
import io
import json
import os
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
IMAGES = HERE / "images"
STORE_ID = "9P0RB0CH834V"
API = "https://manage.devcenter.microsoft.com/v1.0/my/applications/" + STORE_ID
LANGS = ["tr", "en", "de", "es", "fr", "pt-br", "ru"]
SHOT = (3840, 2160)
# (file, API image type, size), in listing order
SPEC = [
    ("1-chat", "Screenshot", SHOT),
    ("2-voice", "Screenshot", SHOT),
    ("3-share", "Screenshot", SHOT),
    ("4-server", "Screenshot", SHOT),
    ("5-quiz", "Screenshot", SHOT),
    ("6-friends", "Screenshot", SHOT),
    ("7-themes", "Screenshot", SHOT),
    ("8-shop", "Screenshot", SHOT),
    ("hero", "PromotionalArt16x9", SHOT),
    ("poster", "StoreLogo9x16", (1440, 2160)),
    ("box", "StoreLogoSquare", (2160, 2160)),
    ("icon", "Icon", (300, 300)),
]
OURS = {t for _, t, _ in SPEC}
BLOCK = 8 * 1024 * 1024
FAILED = {"CommitFailed", "PreProcessingFailed", "CertificationFailed", "PublishFailed", "ReleaseFailed", "Canceled"}


class Stop(Exception):
    """A clear reason to stop, shown as one line."""


def folder_for(key):
    """Our image folder for a listing key ("tr-tr" -> "tr", "pt-br" -> "pt-br"), else None."""
    k = key.lower()
    if k in LANGS:
        return k
    return k.split("-")[0] if k.split("-")[0] in LANGS else None


def source(lang, name):
    # The app icon is the same in every language.
    return IMAGES / (f"{name}.png" if name == "icon" else f"{lang}/{name}.webp")


def check():
    from PIL import Image

    bad = []
    for lang in LANGS:
        for name, _, size in SPEC:
            p = source(lang, name)
            if not p.exists():
                bad.append(f"{p.relative_to(HERE)} is missing")
                continue
            with Image.open(p) as im:
                if im.size != size:
                    bad.append(f"{p.relative_to(HERE)} is {im.size}, expected {size}")
    if bad:
        raise Stop("\n".join(bad))
    print(f"images ok: {len(LANGS)} languages x {len(SPEC)}")


def png(path):
    from PIL import Image

    if path.suffix == ".png":
        return path.read_bytes()
    out = io.BytesIO()
    with Image.open(path) as im:
        im.convert("RGB").save(out, "PNG", compress_level=6)
    return out.getvalue()


def zip_name(lang, name):
    return "icon.png" if name == "icon" else f"{lang}-{name}.png"


def with_our_images(listings):
    """Listings with the old images of our types marked for deletion and ours added.

    Returns (listings, languages used, listing keys without images of ours)."""
    out, used, skipped = json.loads(json.dumps(listings)), [], []
    for key, listing in out.items():
        lang = folder_for(key)
        base = listing.get("baseListing")
        if not lang or base is None:
            skipped.append(key)
            continue
        images = base.get("images") or []
        for im in images:
            if im.get("imageType") in OURS:
                im["fileStatus"] = "PendingDelete"
        images += [
            {"fileName": zip_name(lang, name), "fileStatus": "PendingUpload", "description": "", "imageType": kind}
            for name, kind, _ in SPEC
        ]
        base["images"] = images
        if lang not in used:
            used.append(lang)
    return out, used, skipped


def request(method, url, token=None, body=None, headers=None, raw=False):
    h = dict(headers or {})
    if token:
        h["Authorization"] = f"Bearer {token}"
    data = body
    if body is not None and not isinstance(body, bytes):
        data = json.dumps(body).encode()
        h["Content-Type"] = "application/json; charset=utf-8"
    if data is None and method in ("POST", "PUT"):
        # The API refuses an empty POST too unless it says JSON (urllib would say form data).
        data = b""
        h["Content-Type"] = "application/json"
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data=data, headers=h, method=method), timeout=300) as r:
            got = r.read()
    except urllib.error.HTTPError as e:
        # Never the URL: the upload address carries a signature.
        raise Stop(f"{method} failed with {e.code}: {e.read()[:600].decode('utf-8', 'replace')}") from None
    return got if raw else (json.loads(got) if got else {})


def sign_in():
    env = {k: (os.environ.get(k) or "").strip() for k in ("MSSTORE_TENANT_ID", "MSSTORE_CLIENT_ID", "MSSTORE_CLIENT_SECRET")}
    missing = [k for k, v in env.items() if not v]
    if missing:
        raise Stop(f"not set: {', '.join(missing)}")
    form = urllib.parse.urlencode({
        "grant_type": "client_credentials",
        "client_id": env["MSSTORE_CLIENT_ID"],
        "client_secret": env["MSSTORE_CLIENT_SECRET"],
        "resource": "https://manage.devcenter.microsoft.com",
    }).encode()
    url = f"https://login.microsoftonline.com/{env['MSSTORE_TENANT_ID']}/oauth2/token"
    return request("POST", url, body=form, headers={"Content-Type": "application/x-www-form-urlencoded"})["access_token"]


def block_plan(size, block=BLOCK):
    return [(f"{i:06d}", start, min(block, size - start)) for i, start in enumerate(range(0, size, block))]


def upload(sas, path):
    """Block upload: one PUT of the whole ZIP is over the limit of older blob versions."""
    ids = []
    with open(path, "rb") as f:
        for name, _, length in block_plan(os.path.getsize(path)):
            bid = base64.b64encode(name.encode()).decode()
            ids.append(bid)
            request("PUT", f"{sas}&comp=block&blockid={urllib.parse.quote(bid, safe='')}", body=f.read(length), headers={"Content-Type": "application/octet-stream"}, raw=True)
    xml = '<?xml version="1.0" encoding="utf-8"?><BlockList>' + "".join(f"<Latest>{i}</Latest>" for i in ids) + "</BlockList>"
    request("PUT", f"{sas}&comp=blocklist", body=xml.encode(), headers={"Content-Type": "application/xml"}, raw=True)


def describe(sub):
    for key, listing in sorted((sub.get("listings") or {}).items()):
        kinds = {}
        for im in (listing.get("baseListing") or {}).get("images") or []:
            kinds[im.get("imageType")] = kinds.get(im.get("imageType"), 0) + 1
        print(f"  {key}: {', '.join(f'{k} x{n}' for k, n in sorted(kinds.items())) or 'no images'}")


def status(token):
    app = request("GET", API, token)
    last, pending = app.get("lastPublishedApplicationSubmission"), app.get("pendingApplicationSubmission")
    if last:
        print("published submission:")
        describe(request("GET", f"{API}/submissions/{last['id']}", token))
    else:
        print("nothing published through the API can be read yet")
    if pending:
        s = request("GET", f"{API}/submissions/{pending['id']}/status", token)
        print(f"pending submission: {s.get('status')}")
    else:
        print("no pending submission")
    return pending


def publish(token, commit):
    app = request("GET", API, token)
    pending = app.get("pendingApplicationSubmission")
    if pending:
        s = request("GET", f"{API}/submissions/{pending['id']}/status", token)
        raise Stop(f"a submission is already pending ({s.get('status')}); run this again once it is published")
    sub = request("POST", f"{API}/submissions", token)
    sid, sas = sub["id"], sub["fileUploadUrl"]
    try:
        listings, used, skipped = with_our_images(sub["listings"])
        if not used:
            raise Stop("no listing language matches our images")
        for key in skipped:
            print(f"::warning::listing {key} has no images of ours, left as it is")
        with tempfile.TemporaryDirectory() as tmp:
            zpath = os.path.join(tmp, "images.zip")
            with zipfile.ZipFile(zpath, "w", zipfile.ZIP_STORED) as z:
                done = set()
                for lang in used:
                    for name, _, _ in SPEC:
                        if zip_name(lang, name) not in done:
                            done.add(zip_name(lang, name))
                            z.writestr(zip_name(lang, name), png(source(lang, name)))
            print(f"{len(done)} images for {', '.join(used)}, {os.path.getsize(zpath) // 2**20} MB")
            sub["listings"] = listings
            request("PUT", f"{API}/submissions/{sid}", token, sub)
            upload(sas, zpath)
    except BaseException:
        # Our own half-made draft would block the next release.
        request("DELETE", f"{API}/submissions/{sid}", token, raw=True)
        raise
    if not commit:
        print("::notice::Draft made with the new images. Not submitted.")
        return
    request("POST", f"{API}/submissions/{sid}/commit", token)
    for _ in range(80):
        s = request("GET", f"{API}/submissions/{sid}/status", token)
        if s.get("status") != "CommitStarted":
            break
        time.sleep(15)
    for w in (s.get("statusDetails") or {}).get("warnings") or []:
        print(f"::warning::{w.get('code')}: {w.get('details')}")
    if s.get("status") in FAILED:
        raise Stop(f"{s['status']}: {json.dumps((s.get('statusDetails') or {}).get('errors'))[:1500]}")
    print(f"::notice::Store listing images submitted for certification ({s.get('status')}).")


def main(argv):
    mode = argv[1] if len(argv) > 1 else "check"
    if mode not in ("check", "status", "draft", "submit"):
        raise Stop(f"unknown mode {mode}")
    if mode != "status":
        check()
    if mode == "check":
        return
    token = sign_in()
    if mode == "status":
        status(token)
    else:
        publish(token, commit=mode == "submit")


if __name__ == "__main__":
    try:
        main(sys.argv)
    except Stop as e:
        print(f"::error::{e}")
        sys.exit(1)
