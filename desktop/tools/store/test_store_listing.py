import json
import os
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import store_listing as sl

OLD = {"fileName": "a.png", "fileStatus": "Uploaded", "id": "1", "imageType": "Screenshot"}
XBOX = {"fileName": "x.png", "fileStatus": "Uploaded", "id": "2", "imageType": "XboxScreenshot"}


def listings():
    return {"tr-tr": {"baseListing": {"title": "Descall", "description": "metin", "images": [OLD, XBOX]}},
            "pt-br": {"baseListing": {"images": []}}, "ja-jp": {"baseListing": {"images": [OLD]}}}


class Images(unittest.TestCase):
    def test_every_image_is_there(self):
        sl.check()

    def test_limits(self):
        shots = [s for s in sl.SPEC if s[1] == "Screenshot"]
        self.assertLessEqual(len(shots), 10)

    def test_folder(self):
        self.assertEqual([sl.folder_for(k) for k in ("tr-tr", "en-us", "PT-BR", "pt", "ja-jp")], ["tr", "en", "pt-br", None, None])

    def test_listing_change(self):
        src = listings()
        out, used, skipped = sl.with_our_images(src)
        self.assertEqual((used, skipped), (["tr", "pt-br"], ["ja-jp"]))
        tr = out["tr-tr"]["baseListing"]
        self.assertEqual(tr["description"], "metin")
        self.assertEqual([i["fileStatus"] for i in tr["images"][:2]], ["PendingDelete", "Uploaded"])
        self.assertEqual(len(tr["images"]), 2 + len(sl.SPEC))
        self.assertEqual(out["ja-jp"], src["ja-jp"])
        self.assertEqual(src["tr-tr"]["baseListing"]["images"][0]["fileStatus"], "Uploaded")

    def test_blocks_cover_the_file(self):
        p = sl.block_plan(20, 8)
        self.assertEqual([(s, n) for _, s, n in p], [(0, 8), (8, 8), (16, 4)])
        self.assertEqual(len({len(i) for i, _, _ in p}), 1)


class Request(unittest.TestCase):
    def test_empty_post_says_json(self):
        seen = []

        class Answer:
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def read(self):
                return b"{}"

        with mock.patch.object(sl.urllib.request, "urlopen", lambda r, timeout: seen.append(r) or Answer()):
            sl.request("POST", "https://example.test/submissions", "t")
        self.assertEqual((seen[0].data, seen[0].get_header("Content-type")), (b"", "application/json"))


class Publish(unittest.TestCase):
    def run_publish(self, pending=None, commit=True, status="PreProcessing", upload_error=None):
        calls, names = [], []

        def request(method, url, token=None, body=None, headers=None, raw=False):
            path = url.replace(sl.API, "")
            calls.append((method, path))
            if (method, path) == ("GET", ""):
                return {"pendingApplicationSubmission": pending}
            if (method, path) == ("POST", "/submissions"):
                return {"id": "9", "fileUploadUrl": "https://blob?sig=s", "listings": listings()}
            if path.endswith("/status"):
                return {"status": status, "statusDetails": {"errors": [{"code": "X"}]}}
            return {}

        def upload(sas, path):
            if upload_error:
                raise upload_error
            names.extend(zipfile.ZipFile(path).namelist())

        with mock.patch.object(sl, "request", request), mock.patch.object(sl, "upload", upload), \
                mock.patch.object(sl, "png", lambda p: b"png"), mock.patch.object(sl.time, "sleep", lambda s: None):
            try:
                sl.publish("t", commit)
                err = None
            except Exception as e:
                err = e
        return calls, names, err

    def test_submit(self):
        calls, names, err = self.run_publish()
        self.assertIsNone(err)
        self.assertIn(("POST", "/submissions/9/commit"), calls)
        self.assertEqual(len(names), len(set(names)))
        self.assertEqual(len(names), 2 * (len(sl.SPEC) - 1) + 1)
        self.assertNotIn("DELETE", [m for m, _ in calls])

    def test_draft_is_not_committed(self):
        calls, _, err = self.run_publish(commit=False)
        self.assertIsNone(err)
        self.assertNotIn(("POST", "/submissions/9/commit"), calls)

    def test_pending_submission_is_never_touched(self):
        calls, _, err = self.run_publish(pending={"id": "5"}, status="Certification")
        self.assertIsInstance(err, sl.Stop)
        self.assertEqual({m for m, _ in calls}, {"GET"})

    def test_failed_upload_removes_only_our_draft(self):
        calls, _, err = self.run_publish(upload_error=sl.Stop("x"))
        self.assertIsInstance(err, sl.Stop)
        self.assertEqual([p for m, p in calls if m == "DELETE"], ["/submissions/9"])

    def test_failed_commit_is_an_error(self):
        _, _, err = self.run_publish(status="CommitFailed")
        self.assertIn("CommitFailed", str(err))


if __name__ == "__main__":
    unittest.main()
