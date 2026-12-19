"""Testa fluxo com gerenciador simulado; nunca instala SDK real."""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

SCRIPT = Path(__file__).with_name('prepare_android_sdk_ci.sh').resolve()

class AndroidSDKTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.sdk = root / 'sdk'
        manager = self.sdk / 'cmdline-tools/latest/bin/sdkmanager'
        manager.parent.mkdir(parents=True)
        manager.write_text('''#!/bin/bash
set -e
echo attempt >> "$ANDROID_HOME/attempts"
if [[ "$FAKE_MODE" == "fail" ]]; then exit 1; fi
if [[ "$FAKE_MODE" == "retry" && $(wc -l < "$ANDROID_HOME/attempts") == 1 ]]; then exit 1; fi
n="$ANDROID_HOME/ndk/28.2.13676358"
c="$ANDROID_HOME/cmake/3.22.1/bin"
mkdir -p "$n" "$c"
printf 'Pkg.Revision = 28.2.13676358\n' > "$n/source.properties"
touch "$n/ndk-build" "$c/cmake"
chmod +x "$n/ndk-build" "$c/cmake"
''')
        manager.chmod(0o755)
        bindir = root / 'bin'
        bindir.mkdir()
        sleep = bindir / 'sleep'
        sleep.write_text('#!/bin/sh\nexit 0\n')
        sleep.chmod(0o755)
        self.env = dict(os.environ, GITHUB_ACTIONS='true', RUNNER_OS='Linux',
                        RUNNER_TEMP=str(root), ANDROID_HOME=str(self.sdk),
                        PATH=str(bindir) + os.pathsep + os.environ['PATH'])
    def tearDown(self):
        self.tmp.cleanup()
    def run_script(self, mode, **env):
        return subprocess.run(['bash', str(SCRIPT)], env=dict(self.env, FAKE_MODE=mode, **env),
                              capture_output=True, text=True)
    def test_retries_corrupt_download(self):
        p = self.run_script('retry')
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        self.assertEqual((self.sdk / 'attempts').read_text().count('attempt'), 2)
    def test_three_failures_stop(self):
        p = self.run_script('fail')
        self.assertEqual(p.returncode, 1)
        self.assertEqual((self.sdk / 'attempts').read_text().count('attempt'), 3)
    def test_existing_installation_not_reinstalled(self):
        self.assertEqual(self.run_script('success').returncode, 0)
        self.assertEqual(self.run_script('fail').returncode, 0)
        self.assertEqual((self.sdk / 'attempts').read_text().count('attempt'), 1)
    def test_real_machine_guard(self):
        p = self.run_script('success', GITHUB_ACTIONS='false')
        self.assertEqual(p.returncode, 2)
        self.assertFalse((self.sdk / 'attempts').exists())

if __name__ == '__main__':
    unittest.main()
