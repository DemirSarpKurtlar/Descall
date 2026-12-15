"""python3 -m unittest discover -s desktop/tools/publish   (needs `cryptography`)

testdata/: a throwaway updater key made with `tauri signer generate` (its private half was
deleted; only the public key and one signature `tauri signer sign` made are kept), so the
check below is the real Tauri format, not our own idea of it.
"""
import base64
import json
import os
import subprocess
import sys
import tempfile
import unittest
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import desktop_release as dr  # noqa: E402

DATA = os.path.join(HERE, "testdata")
SETUP_TOOL = os.path.join(HERE, "..", "..", "crates", "descall-setup", "tools", "release.py")
KEYS = os.path.join(HERE, "..", "..", "keys")


def data(name):
    return os.path.join(DATA, name)


class UpdaterSignature(unittest.TestCase):
    def test_a_tauri_signature_verifies(self):
        dr.verify_updater(data("installer.bin"), data("installer.bin.sig"), data("updater-test.pub"))

    def test_other_bytes_or_key_fail(self):
        with tempfile.TemporaryDirectory() as d:
            bad = os.path.join(d, "x.bin")
            with open(bad, "wb") as f:
                f.write(open(data("installer.bin"), "rb").read() + b"!")
            with self.assertRaises(Exception):
                dr.verify_updater(bad, data("installer.bin.sig"), data("updater-test.pub"))
            other = os.path.join(d, "other.pub")
            line = base64.b64encode(b"Ed" + b"\x01" * 8 + b"\x02" * 32).decode()
            with open(other, "w") as f:
                f.write(base64.b64encode(f"untrusted comment: x\n{line}\n".encode()).decode())
            with self.assertRaisesRegex(ValueError, "another key"):
                dr.verify_updater(data("installer.bin"), data("installer.bin.sig"), other)


class KeyFiles(unittest.TestCase):
    def test_repo_placeholders_are_reported_as_such(self):
        for kind, name in (("setup", "setup-manifest.pub"), ("updater", "tauri-updater.pub")):
            path = os.path.join(KEYS, name)
            text = open(path, encoding="utf-8").read()
            if "REPLACE_WITH" not in text:
                continue  # the owner put the real key in: checked by test_real_keys_parse
            with self.assertRaises(LookupError):
                (dr.setup_pub if kind == "setup" else dr.updater_pub)(text)
            self.assertEqual(dr.main(["key-status", kind, path]), dr.PLACEHOLDER)

    def test_real_keys_parse(self):
        for kind, name in (("setup", "setup-manifest.pub"), ("updater", "tauri-updater.pub")):
            text = open(os.path.join(KEYS, name), encoding="utf-8").read()
            if "REPLACE_WITH" not in text:
                (dr.setup_pub if kind == "setup" else dr.updater_pub)(text)

    def test_updater_pub_formats(self):
        tauri_pub = open(data("updater-test.pub"), encoding="utf-8").read()
        self.assertEqual(dr.updater_pub(tauri_pub), tauri_pub.strip(), "the .pub file as is")
        inner = base64.b64decode(tauri_pub).decode().splitlines()[1]
        wrapped = dr.updater_pub("# comment\n" + inner + "\n")
        self.assertEqual(dr._updater_raw_pub(wrapped), dr._updater_raw_pub(tauri_pub.strip()), "a bare minisign line is wrapped")
        for bad in ["not base64!", base64.b64encode(b"hello").decode(), "a\nb"]:
            with self.assertRaises(ValueError):
                dr.updater_pub(bad)

    def test_setup_pub(self):
        line = base64.b64encode(b"Ed" + b"\x01" * 8 + b"\x02" * 32).decode()
        self.assertEqual(dr.setup_pub("# c\nuntrusted comment: minisign public key\n" + line), line)
        with self.assertRaises(ValueError):
            dr.setup_pub(base64.b64encode(b"Ed" + b"\x01" * 8).decode())


class SetupManifestKey(unittest.TestCase):
    """The setup crate's release.py: keygen -> secret text -> sign from env -> verify."""

    def run_tool(self, *args, env=None):
        return subprocess.run([sys.executable, SETUP_TOOL, *args], capture_output=True, text=True, env=env)

    def test_round_trip_through_an_environment_secret(self):
        with tempfile.TemporaryDirectory() as d:
            key, pub, man = (os.path.join(d, n) for n in ("k.key", "k.pub", "manifest.json"))
            self.assertEqual(self.run_tool("keygen", key, pub).returncode, 0)
            self.assertEqual(self.run_tool("keygen", key, pub).returncode, 1, "never overwrites a secret key")
            dr.setup_pub(open(pub).read())
            with open(man, "w") as f:
                json.dump({"version": "4.0.0"}, f)
            env = dict(os.environ, DESCALL_SETUP_SIGNING_KEY=open(key).read())
            self.assertEqual(self.run_tool("sign", man, "--key", "env:DESCALL_SETUP_SIGNING_KEY", env=env).returncode, 0)
            self.assertEqual(self.run_tool("verify", man, "--pub", pub).returncode, 0)
            env["DESCALL_SETUP_SIGNING_KEY"] = ""
            r = self.run_tool("sign", man, "--key", "env:DESCALL_SETUP_SIGNING_KEY", env=env)
            self.assertNotEqual(r.returncode, 0)
            self.assertIn("empty", r.stderr)
            with open(man, "a") as f:
                f.write(" ")
            self.assertNotEqual(self.run_tool("verify", man, "--pub", pub).returncode, 0, "tampered manifest")


class Outputs(unittest.TestCase):
    def test_payload_is_deterministic_and_safe(self):
        with tempfile.TemporaryDirectory() as d:
            src = os.path.join(d, "Descall.exe")
            with open(src, "wb") as f:
                f.write(b"MZ" * 100)
            a, b = os.path.join(d, "a.zip"), os.path.join(d, "b.zip")
            host = f"{src}=descall-capture-host.exe"
            dr.payload(a, [f"{src}=Descall.exe", host, f"{src}=uninstall.exe"])
            dr.payload(b, [f"{src}=uninstall.exe", f"{src}=Descall.exe", host])
            self.assertEqual(open(a, "rb").read(), open(b, "rb").read())
            self.assertEqual(zipfile.ZipFile(a).namelist(), ["Descall.exe", "descall-capture-host.exe", "uninstall.exe"])
            for bad in ("../x.exe", "/abs.exe", "a\\b.exe"):
                with self.assertRaises(ValueError):
                    dr.payload(os.path.join(d, "c.zip"), [f"{src}={bad}", f"{src}=Descall.exe", host])

    def test_payload_and_app_folder_need_the_capture_helper(self):
        with tempfile.TemporaryDirectory() as d:
            src = os.path.join(d, "Descall.exe")
            with open(src, "wb") as f:
                f.write(b"MZ")
            with self.assertRaises(ValueError) as e:
                dr.payload(os.path.join(d, "p.zip"), [f"{src}=Descall.exe", f"{src}=uninstall.exe"])
            self.assertIn("descall-capture-host.exe", str(e.exception))
            app = os.path.join(d, "app")
            os.makedirs(app)
            self.assertEqual(dr.check_app_dir(app), ["Descall.exe", "descall-capture-host.exe"])
            open(os.path.join(app, "Descall.exe"), "wb").close()
            self.assertEqual(dr.check_app_dir(app), ["descall-capture-host.exe"])
            self.assertEqual(dr.main(["check-app-dir", app]), 1)
            open(os.path.join(app, "descall-capture-host.exe"), "wb").close()
            self.assertEqual(dr.check_app_dir(app), [])
            self.assertEqual(dr.main(["check-app-dir", app]), 0)
            self.assertEqual(dr.check_app_dir(os.path.join(d, "nope")), list(dr.APP_FILES))
            # Descall Dev: its own exe and helper (descall_shell::channel DEV); the production
            # files do not make a Dev folder complete.
            self.assertEqual(dr.check_app_dir(app, "dev"), ["DescallDev.exe", "descall-dev-capture-host.exe"])
            self.assertEqual(dr.main(["check-app-dir", app, "--channel", "dev"]), 1)
            open(os.path.join(app, "DescallDev.exe"), "wb").close()
            open(os.path.join(app, "descall-dev-capture-host.exe"), "wb").close()
            self.assertEqual(dr.main(["check-app-dir", app, "--channel", "dev"]), 0)

    def test_latest_json_is_the_plugins_static_format(self):
        v = dr.latest_json("4.0.1", "https://github.com/o/r/releases/download/desktop-v4.0.1/Descall_4.0.1_x64-setup.exe", data("installer.bin.sig"), "fixes", pub_date="2026-11-19T00:00:00Z")
        self.assertEqual(v["version"], "4.0.1")
        for k in ("windows-x86_64-nsis", "windows-x86_64"):
            self.assertEqual(v["platforms"][k]["signature"], open(data("installer.bin.sig")).read().strip())
        with self.assertRaises(ValueError):
            dr.latest_json("4.0.1", "http://insecure/x.exe", data("installer.bin.sig"), "")


class MacFeedEntries(unittest.TestCase):
    """A notarized universal Mac build joins the Windows feed as darwin-aarch64 / darwin-x86_64."""

    def feed(self, d):
        path = os.path.join(d, "latest.json")
        doc = dr.latest_json("4.5.0", "https://github.com/o/r/releases/download/desktop-v4.5.0/Descall-Desktop-4.5.0-x64-setup.exe", data("installer.bin.sig"), "n", pub_date="2026-12-12T00:00:00Z")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(doc, f)
        return path

    def test_adds_both_architectures(self):
        url = "https://github.com/o/r/releases/download/desktop-v4.5.0/Descall-Desktop-4.5.0-macos-universal.app.tar.gz"
        with tempfile.TemporaryDirectory() as d:
            path = self.feed(d)
            self.assertEqual(dr.main(["latest-json-add", path, "--platform", "darwin-aarch64", "--platform", "darwin-x86_64", "--url", url, "--sig", data("installer.bin.sig")]), 0)
            doc = json.load(open(path, encoding="utf-8"))
            for k in ("darwin-aarch64", "darwin-x86_64"):
                self.assertEqual(doc["platforms"][k]["url"], url)
                self.assertTrue(doc["platforms"][k]["signature"])
            self.assertIn("windows-x86_64-nsis", doc["platforms"], "Windows stays")

    def test_refuses_what_the_backend_would_refuse(self):
        good = "https://github.com/o/r/releases/download/desktop-v4.5.0/a.app.tar.gz"
        with tempfile.TemporaryDirectory() as d:
            path = self.feed(d)
            before = open(path, encoding="utf-8").read()
            for args in (
                ["--platform", "darwin-aarch64", "--url", good.replace("desktop-v4.5.0", "desktop-v4.4.0")],
                ["--platform", "darwin-aarch64", "--url", good.replace("https", "http")],
                ["--platform", "linux-x86_64", "--url", good],
            ):
                self.assertEqual(dr.main(["latest-json-add", path, *args, "--sig", data("installer.bin.sig")]), 1, args)
            empty = os.path.join(d, "empty.sig")
            open(empty, "w").close()
            self.assertEqual(dr.main(["latest-json-add", path, "--platform", "darwin-aarch64", "--url", good, "--sig", empty]), 1)
            self.assertEqual(open(path, encoding="utf-8").read(), before, "a refused add leaves the feed alone")


class WorkflowPinsTheBundler(unittest.TestCase):
    """nsis/hooks.nsh relies on the NSIS template of one tauri-bundler ($UpdateMode, shortcut
    names); `@tauri-apps/cli@2` floated to whatever 2.x was newest on the release day."""

    def test_tauri_cli_is_pinned(self):
        import re
        wf = open(os.path.join(HERE, "..", "..", "..", ".github", "workflows", "tauri-release.yml"), encoding="utf-8").read()
        calls = re.findall(r"@tauri-apps/cli@(\S+)", wf)
        self.assertTrue(calls)
        for c in calls:
            self.assertEqual(c, "${{", "every tauri CLI call uses env.TAURI_CLI: " + c)
        self.assertEqual(len(re.findall(r"@tauri-apps/cli@\$\{\{ env\.TAURI_CLI \}\}", wf)), len(calls))
        pin = re.search(r'TAURI_CLI: "([^"]+)"', wf)
        self.assertTrue(pin and re.fullmatch(r"\d+\.\d+\.\d+", pin.group(1)), "TAURI_CLI is an exact version")


if __name__ == "__main__":
    unittest.main()
