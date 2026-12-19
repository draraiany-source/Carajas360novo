#!/usr/bin/env python3
"""Reconstitui somente a plataforma iOS em uma cópia de QA, sem assinatura."""
import argparse
import pathlib
import plistlib
import re
import shutil

OFFICIAL = "br.com.servicoconecta"
QA = OFFICIAL + ".qa"
PERMISSIONS = (
    "NSLocationWhenInUseUsageDescription", "NSCameraUsageDescription",
    "NSPhotoLibraryUsageDescription", "NSMicrophoneUsageDescription",
)

def prepare(app: pathlib.Path, template: pathlib.Path):
    src = app / "ios"
    native = {p.relative_to(src).as_posix() for p in src.rglob("*") if p.is_file()}
    if native != {"Runner/Info.plist", "Runner/GoogleService-Info.plist"}:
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
                 FirebaseAppDelegateProxyEnabled=False)
    plist["NSAppTransportSecurity"] = {"NSAllowsLocalNetworking": True}
    # Substitui somente a plataforma descartável, após todas as validações.
    saved = app / "ios-original-qa"
    if saved.exists():
        raise ValueError("Backup local já existe")
    src.rename(saved)
    shutil.copytree(platform, src)
    (src / "Runner.xcodeproj/project.pbxproj").write_text(pbx.replace(OFFICIAL, QA))
    (src / "Runner/Info.plist").write_bytes(plistlib.dumps(plist))
    options.write_text(dart.replace("iosBundleId: '" + OFFICIAL + "'", "iosBundleId: '" + QA + "'"))
    print("PASS: scaffold iOS QA separado; quatro permissões preservadas; configuração Dart demo; originais mantidos.")
    print("Firebase iOS usa opções Dart explícitas; Google Sign-In, push e assinatura não homologados.")

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--app-copy", type=pathlib.Path, required=True)
    parser.add_argument("--template", type=pathlib.Path, required=True)
    args = parser.parse_args()
    prepare(args.app_copy.resolve(), args.template.resolve())
