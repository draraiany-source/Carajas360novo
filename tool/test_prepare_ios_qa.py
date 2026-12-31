import pathlib
import plistlib
import shutil
import tempfile
import unittest

from prepare_ios_qa import prepare, QA, OFFICIAL, PERMISSIONS, NATIVE_FILES, DEMO_IOS_KEY

ROOT = pathlib.Path(__file__).resolve().parents[1]

class PrepareIOSQA(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.base = pathlib.Path(self.tmp.name)
        self.app = self.base / 'app'
        self.app.mkdir()
        for name in NATIVE_FILES:
            dest = self.app / 'ios' / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            if name in {'Runner/Info.plist', 'Runner/GoogleService-Info.plist'}:
                shutil.copyfile(ROOT / 'ios' / name, dest)
            else:
                dest.write_bytes(('fixture:' + name).encode())
        (self.app / 'lib').mkdir()
        shutil.copyfile(ROOT / 'lib/firebase_options.dart', self.app / 'lib/firebase_options.dart')
        self.template = self.base / 'template'
        runner = self.template / 'ios/Runner'
        runner.mkdir(parents=True)
        (runner / 'Assets.xcassets/AppIcon.appiconset').mkdir(parents=True)
        (runner / 'Assets.xcassets/AppIcon.appiconset/placeholder.png').write_bytes(b'placeholder')
        (runner / 'Base.lproj').mkdir()
        project = self.template / 'ios/Runner.xcodeproj'
        project.mkdir()
        (project / 'project.pbxproj').write_text('PRODUCT_BUNDLE_IDENTIFIER = '+OFFICIAL+';')
        (runner / 'Info.plist').write_bytes(plistlib.dumps({'CFBundleExecutable': '$(EXECUTABLE_NAME)'}))
        self.old = (self.app / 'ios/Runner/Info.plist').read_bytes()

    def tearDown(self):
        self.tmp.cleanup()

    def test_preserves_source_and_separates_copy(self):
        prepare(self.app, self.template)
        info = plistlib.loads((self.app / 'ios/Runner/Info.plist').read_bytes())
        self.assertEqual(info['CFBundleIdentifier'], '$(PRODUCT_BUNDLE_IDENTIFIER)')
        self.assertEqual(info['CFBundleExecutable'], '$(EXECUTABLE_NAME)')
        self.assertEqual(info['CFBundleDisplayName'], 'Carajás 360 QA')
        self.assertTrue(all(info[k] == plistlib.loads(self.old)[k] for k in PERMISSIONS))
        self.assertNotIn('CFBundleURLTypes', info)
        self.assertFalse(info['FirebaseMessagingAutoInitEnabled'])
        self.assertFalse(info['FirebaseCrashlyticsCollectionEnabled'])
        self.assertTrue(info['FIREBASE_ANALYTICS_COLLECTION_DEACTIVATED'])
        dart = (self.app / 'lib/firebase_options.dart').read_text()
        self.assertRegex(DEMO_IOS_KEY, r'^A[0-9]{38}$')
        self.assertIn("apiKey: '"+DEMO_IOS_KEY+"'", dart)
        self.assertIn("projectId: 'demo-carajas360'", dart)
        source_dart = (ROOT / 'lib/firebase_options.dart').read_text()
        ios_block = source_dart.split('static const ios =')[1].split('static const web =')[0]
        self.assertNotIn(DEMO_IOS_KEY, ios_block)

        self.assertFalse(info['NSAppTransportSecurity'].get('NSAllowsArbitraryLoads', False))
        self.assertEqual((self.app / 'ios-original-qa/Runner/Info.plist').read_bytes(), self.old)
        self.assertEqual((self.app / 'ios/Runner.xcodeproj/project.pbxproj').read_text(),
                         'PRODUCT_BUNDLE_IDENTIFIER = '+QA+';')
        self.assertIn("iosBundleId: '"+QA+"'", (self.app / 'lib/firebase_options.dart').read_text())
        self.assertEqual((ROOT / 'ios/Runner/Info.plist').read_bytes(), self.old)
        for name in NATIVE_FILES:
            self.assertTrue((self.app / 'ios-original-qa' / name).is_file())
            if 'Assets.xcassets/' in name or name.endswith('LaunchScreen.storyboard'):
                self.assertEqual((self.app / 'ios' / name).read_bytes(),
                                 (self.app / 'ios-original-qa' / name).read_bytes())
        self.assertFalse((self.app / 'ios/Runner/Assets.xcassets/AppIcon.appiconset/placeholder.png').exists())

    def test_refuses_official_firebase(self):
        p = self.app / 'ios/Runner/GoogleService-Info.plist'
        d = plistlib.loads(p.read_bytes())
        d['PROJECT_ID'] = 'not-demo'
        p.write_bytes(plistlib.dumps(d))
        with self.assertRaisesRegex(ValueError, 'não é demo'):
            prepare(self.app, self.template)
        self.assertFalse((self.app / 'ios-original-qa').exists())

    def test_refuses_unexpected_ios_key(self):
        p = self.app / 'lib/firebase_options.dart'
        p.write_text(p.read_text().replace('COLE_SUA_IOS_API_KEY','unexpected'))
        with self.assertRaisesRegex(ValueError, 'Chave iOS demo inesperada'):
            prepare(self.app, self.template)
        self.assertFalse((self.app / 'ios-original-qa').exists())

    def test_refuses_extra_native_code(self):
        (self.app / 'ios/Runner/Existing.swift').write_text('keep me')
        with self.assertRaisesRegex(ValueError, 'Inventário iOS inesperado'):
            prepare(self.app, self.template)
        self.assertTrue((self.app / 'ios/Runner/Existing.swift').exists())

    def test_refuses_wrong_template_identifier(self):
        p = self.template / 'ios/Runner.xcodeproj/project.pbxproj'
        p.write_text('PRODUCT_BUNDLE_IDENTIFIER = other.id;')
        with self.assertRaisesRegex(ValueError, 'Template sem identidade'):
            prepare(self.app, self.template)
        self.assertFalse((self.app / 'ios-original-qa').exists())

if __name__ == '__main__':
    unittest.main()
