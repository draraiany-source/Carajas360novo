from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main, mock

from verify_android_apk import check_manifest, locate_apkanalyzer

GOOD = """<manifest xmlns:android="http://schemas.android.com/apk/res/android"
  package="br.com.servicoconecta.qa" android:versionName="1.0.0-qa">
  <application android:label="Carajás 360 QA" android:debuggable="true"
       android:usesCleartextTraffic="false" android:networkSecurityConfig="@xml/network_security_config_qa"/>
</manifest>"""

class ApkTest(TestCase):
    def test_valid(self):
        self.assertEqual(len(check_manifest(GOOD)), 6)
    def test_rejects_official_id(self):
        with self.assertRaises(ValueError):
            check_manifest(GOOD.replace("br.com.servicoconecta.qa", "br.com.servicoconecta"))
    def test_rejects_release(self):
        with self.assertRaises(ValueError):
            check_manifest(GOOD.replace('android:debuggable="true"', 'android:debuggable="false"'))
    def test_rejects_global_http(self):
        with self.assertRaises(ValueError):
            check_manifest(GOOD.replace('android:usesCleartextTraffic="false"', 'android:usesCleartextTraffic="true"'))
    def test_rejects_missing_network_policy(self):
        with self.assertRaises(ValueError):
            check_manifest(GOOD.replace('android:networkSecurityConfig="@xml/network_security_config_qa"', ''))
    def test_locates_outside_path(self):
        with TemporaryDirectory() as tmp, mock.patch("shutil.which", return_value=None), mock.patch.dict("os.environ", {"ANDROID_HOME": tmp}, clear=True):
            p = Path(tmp) / "cmdline-tools/21.0/bin/apkanalyzer"
            p.parent.mkdir(parents=True)
            p.touch()
            p.chmod(0o755)
            self.assertEqual(locate_apkanalyzer(), str(p))
    def test_rejects_missing_sdk(self):
        with mock.patch("shutil.which", return_value=None), mock.patch.dict("os.environ", {}, clear=True):
            with self.assertRaises(RuntimeError):
                locate_apkanalyzer()

    def test_smoke_android_launch_recognizes_zero_blaze_and_rejects_invalid(self):
        import re
        script = (Path(__file__).resolve().parent / "smoke_android_launch.sh").read_text(encoding="utf-8")
        m = re.search(r"grep -Eq '(Firebase emuladores:[^']+)'", script)
        self.assertIsNotNone(m, "Regex de validação Firebase demo ausente em smoke_android_launch.sh")
        pattern = re.compile(m.group(1))
        self.assertRegex(
            "12-31 00:56:39.948  2490  2490 I flutter : Firebase emuladores: Auth/Firestore em 10.0.2.2 (9099/8080) · backend=contabo",
            pattern,
        )
        self.assertRegex(
            "12-31 00:56:39.948  2490  2490 I flutter : Firebase emuladores: Auth/Firestore em 10.0.2.2 (9099/8080) · backend=functions-emulator",
            pattern,
        )
        self.assertNotRegex(
            "I flutter : Firebase emuladores: Auth/Firestore em 127.0.0.1 (9099/8080) · backend=contabo",
            pattern,
        )
        self.assertNotRegex(
            "I flutter : Firebase emuladores: Auth/Firestore em 10.0.2.2 (9099/8080) · backend=desconhecido",
            pattern,
        )
        self.assertNotRegex("I flutter : Firebase nao configurado", pattern)

if __name__ == "__main__":
    main()
