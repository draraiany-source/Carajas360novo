#!/usr/bin/env python3
"""Verificação estática, offline, sem deploy. Não substitui SDKs ou testes de dispositivo."""
import argparse
import json
import pathlib
import plistlib
import re
import sys
import xml.etree.ElementTree as ET

ROOT = pathlib.Path(__file__).resolve().parents[1]
ANDROID = '{http://schemas.android.com/apk/res/android}'

def audit(root, paths, android_web_only=False):
    results = []
    def check(label, condition):
        results.append((label, bool(condition)))
    def read(path):
        return (root / path).read_text(encoding='utf-8')
    pubspec = read('pubspec.yaml')
    lock = read('pubspec.lock')
    sdk = re.search(r'^  sdk: "([^"]+)"', pubspec, re.M)
    flutter = re.search(r'^  flutter: "([^"]+)"', pubspec, re.M)
    locked_dart = re.search(r'^  dart: "([^"]+)"', lock, re.M)
    locked_flutter = re.search(r'^  flutter: "([^"]+)"', lock, re.M)
    check('SDK Dart declarado acompanha lock', sdk and locked_dart and sdk[1] == locked_dart[1])
    check('SDK Flutter declarado acompanha lock', flutter and locked_flutter and flutter[1] == locked_flutter[1])
    assets = re.findall(r'^\s*- (?:asset: )?(assets/[^\s]+)', pubspec, re.M)
    for asset in assets:
        check('Asset: '+asset, any(p.startswith(asset) for p in paths) if asset.endswith('/') else asset in paths)
    manifest = json.loads(read('web/manifest.json'))
    check('Manifesto PWA nome/escopo', manifest.get('name') == 'Carajás 360' and manifest.get('scope') == '.' and manifest.get('start_url') == '.')
    for icon in manifest['icons']:
        check('Ícone web: '+icon['src'], 'web/'+icon['src'] in paths)
    gradle = read('android/app/build.gradle')
    check('Identificador oficial preservado', 'applicationId "br.com.servicoconecta"' in gradle)
    check('Debug QA separado', 'applicationIdSuffix ".qa"' in gradle and 'versionNameSuffix "-qa"' in gradle)
    primary = ET.fromstring(read('android/app/src/main/AndroidManifest.xml')).find('application')
    debug = ET.fromstring(read('android/app/src/debug/AndroidManifest.xml')).find('application')
    check('Cleartext principal bloqueado', primary.get(ANDROID+'usesCleartextTraffic') == 'false')
    check('Configuração QA isolada no debug', debug.get(ANDROID+'label') == 'Carajás 360 QA' and debug.get(ANDROID+'networkSecurityConfig') == '@xml/network_security_config_qa' and primary.get(ANDROID+'networkSecurityConfig') is None)
    config = ET.fromstring(read('android/app/src/debug/res/xml/network_security_config_qa.xml'))
    domain_configs = config.findall('domain-config')
    check('HTTP debug limitado a loopback/emulador',config.find('base-config').get('cleartextTrafficPermitted') == 'false' and len(domain_configs)==1 and domain_configs[0].get('cleartextTrafficPermitted')=='true' and {d.text for d in config.findall('.//domain')}=={'10.0.2.2','127.0.0.1','localhost'} and all(d.get('includeSubdomains')=='false' for d in config.findall('.//domain')))
    qa = json.loads(read('android/app/src/debug/google-services.json'))
    check('Firebase Android debug demo exclusivo', qa['project_info']['project_id']=='demo-carajas360' and bool(qa['client']) and all(c['client_info']['android_client_info']['package_name']=='br.com.servicoconecta.qa' and bool(c['api_key']) and all(k['current_key'].startswith('demo-') or 'COLE_SUA' in k['current_key'] or k['current_key']==('A'+'0'*38) for k in c['api_key']) for c in qa['client']))
    if not android_web_only:
        check('iOS identificador preservado', plistlib.loads((root/'ios/Runner/Info.plist').read_bytes())['CFBundleIdentifier']=='br.com.servicoconecta')
        check('iOS projeto Xcode presente', 'ios/Runner.xcodeproj/project.pbxproj' in paths)
    return results

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--tree-json', type=pathlib.Path, help='Inventário Git de uma revisão (para auditoria sem checkout completo).')
    p.add_argument('--android-web-only', action='store_true', help='Escopo Linux; iOS exige CI macOS separado.')
    args=p.parse_args()
    if args.tree_json:
        paths={x['path'] for x in json.loads(args.tree_json.read_text())['tree'] if x['type']=='blob'}
        # Acrescenta apenas os arquivos de preparação desta revisão, verificados no disco.
        for path in ['android/app/src/debug/AndroidManifest.xml','android/app/src/debug/google-services.json','android/app/src/debug/res/xml/network_security_config_qa.xml']:
            if (ROOT/path).is_file():paths.add(path)
    else:
        paths={str(x.relative_to(ROOT)) for x in ROOT.rglob('*') if x.is_file()}
    results=audit(ROOT,paths,args.android_web_only)
    for label,ok in results:print(('PASS' if ok else 'BLOCKED')+' '+label)
    if args.android_web_only: print("INFO: escopo Android/web; resultado não inclui projeto iOS.")
    passed=sum(ok for _,ok in results)
    print(f'{passed}/{len(results)} verificações estáticas; não é build nem homologação.')
    return 0 if passed==len(results) else 1
if __name__=='__main__':
    sys.exit(main())
