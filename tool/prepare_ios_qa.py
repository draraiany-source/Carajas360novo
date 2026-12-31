#!/usr/bin/env python3
"""Reconstitui somente a plataforma iOS em uma cópia de QA, sem assinatura."""
import argparse
import pathlib
import plistlib
import re
import shutil

OFFICIAL = "br.com.servicoconecta"
QA = OFFICIAL + ".qa"
# Chave FICTÍCIA, apenas formato exigido por Firebase Installations no iOS.
# Não é uma credencial Google: não pertence a nenhum projeto real.
DEMO_IOS_KEY = "A" + "0" * 38
# Inventário confirmado no checkout integral do CI 50550163054.
NATIVE_FILES = {
    "Podfile", "Runner/AppDelegate.swift", "Runner/GeneratedPluginRegistrant.h",
    "Runner/GeneratedPluginRegistrant.m", "Runner/Info.plist",
    "Runner/PrivacyInfo.xcprivacy",
    "Runner/GoogleService-Info.plist", "Runner/Base.lproj/LaunchScreen.storyboard",
    "Runner/Assets.xcassets/Contents.json",
    *{"Runner/Assets.xcassets/AppIcon.appiconset/" + name for name in (
        "Contents.json", "Icon-1024.png", "Icon-20.png", "Icon-20@2x-ipad.png",
        "Icon-20@2x.png", "Icon-20@3x.png", "Icon-29.png", "Icon-29@2x-ipad.png",
        "Icon-29@2x.png", "Icon-29@3x.png", "Icon-40.png", "Icon-40@2x-ipad.png",
        "Icon-40@2x.png", "Icon-40@3x.png", "Icon-60@2x.png", "Icon-60@3x.png",
        "Icon-76.png", "Icon-76@2x.png", "Icon-83.5@2x.png",
    )},
}
PERMISSIONS = (
    "NSLocationWhenInUseUsageDescription", "NSCameraUsageDescription",
    "NSPhotoLibraryUsageDescription", "NSMicrophoneUsageDescription",
)

def prepare(app: pathlib.Path, template: pathlib.Path):
    src = app / "ios"
    native = {p.relative_to(src).as_posix() for p in src.rglob("*") if p.is_file()}
    if native != NATIVE_FILES or any(p.is_symlink() for p in src.rglob("*")):
        raise ValueError(f"Inventário iOS inesperado: {sorted(native)}")
    old = plistlib.loads((src / "Runner/Info.plist").read_bytes())
    firebase = plistlib.loads((src / "Runner/GoogleService-Info.plist").read_bytes())
    if old.get("CFBundleIdentifier") != OFFICIAL or firebase.get("BUNDLE_ID") != OFFICIAL:
        raise ValueError("Identidade original inesperada")
    if firebase.get("PROJECT_ID") != "demo-carajas360":
        raise ValueError("Configuração Firebase não é demo")
    options = app / "lib/firebase_options.dart"
    dart = options.read_text()
    if "demo-carajas360" not in dart or "carajas360-a17c5" in dart:
        raise ValueError("Opções Dart não são demo")
    if dart.count("iosBundleId: '" + OFFICIAL + "'") != 1:
        raise ValueError("Identidade Dart inesperada")
    if dart.count("apiKey: 'COLE_SUA_IOS_API_KEY'") != 1:
        raise ValueError("Chave iOS demo inesperada")
    # A opção fictícia só será escrita na cópia e o build exige emulador.
    dart_qa = dart.replace("apiKey: 'COLE_SUA_IOS_API_KEY'",
                           "apiKey: '" + DEMO_IOS_KEY + "'")

    platform = template / "ios"
    project = platform / "Runner.xcodeproj/project.pbxproj"
    info = platform / "Runner/Info.plist"
    pbx = project.read_text()
    if not re.search(r"PRODUCT_BUNDLE_IDENTIFIER = " + re.escape(OFFICIAL) + r";", pbx):
        raise ValueError("Template sem identidade esperada")
    if QA in pbx:
        raise ValueError("Template já modificado")
    plist = plistlib.loads(info.read_bytes())
    # Preserva chaves estruturais geradas pelo Flutter. Não inclui
    # o URL scheme de Google Sign-In ainda não configurado.
    for key in PERMISSIONS:
        if not isinstance(old.get(key), str) or not old[key]:
            raise ValueError(f"Descrição de permissão ausente: {key}")
        plist[key] = old[key]
    plist.update(CFBundleDisplayName="Carajás 360 QA",
                 CFBundleName="Carajás 360 QA",
                 CFBundleIdentifier="$(PRODUCT_BUNDLE_IDENTIFIER)",
                 FirebaseAppDelegateProxyEnabled=False,
                 FirebaseMessagingAutoInitEnabled=False,
                 FirebaseCrashlyticsCollectionEnabled=False)
    plist["FIREBASE_ANALYTICS_COLLECTION_DEACTIVATED"] = True
    plist["NSAppTransportSecurity"] = {"NSAllowsLocalNetworking": True}
    # Substitui somente a plataforma descartável, após todas as validações.
    saved = app / "ios-original-qa"
    if saved.exists():
        raise ValueError("Backup local já existe")
    src.rename(saved)
    shutil.copytree(platform, src)
    (src / "Runner.xcodeproj/project.pbxproj").write_text(pbx.replace(OFFICIAL, QA))
    (src / "Runner/Info.plist").write_bytes(plistlib.dumps(plist))
    # Ícones originais e launch storyboard substituem os padrões do template.
    # AppDelegate/Podfile/registrantes legados ficam no backup: o AppDelegate
    # original inicializa Firebase e Maps nativamente com placeholders.
    old_assets = saved / "Runner/Assets.xcassets"
    assets = src / "Runner/Assets.xcassets"
    icon_dir = assets / "AppIcon.appiconset"
    if icon_dir.exists():
        shutil.rmtree(icon_dir)
    shutil.copytree(old_assets / "AppIcon.appiconset", icon_dir)
    shutil.copyfile(old_assets / "Contents.json", assets / "Contents.json")
    launch = "Runner/Base.lproj/LaunchScreen.storyboard"
    shutil.copyfile(saved / launch, src / launch)
    privacy = "Runner/PrivacyInfo.xcprivacy"
    shutil.copyfile(saved / privacy, src / privacy)
    options.write_text(dart_qa.replace("iosBundleId: '" + OFFICIAL + "'", "iosBundleId: '" + QA + "'"))
    print("PASS: scaffold iOS QA separado; quatro permissões preservadas; configuração Dart demo; originais mantidos.")
    print("Firebase iOS usa opções Dart explícitas; Google Sign-In, push e assinatura não homologados.")

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--app-copy", type=pathlib.Path, required=True)
    parser.add_argument("--template", type=pathlib.Path, required=True)
    args = parser.parse_args()
    prepare(args.app_copy.resolve(), args.template.resolve())
