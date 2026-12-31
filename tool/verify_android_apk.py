#!/usr/bin/env python3
"""Inspeção do manifesto compilado (não valida instalação ou execução)."""
import os
import pathlib
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET

NS = "{http://schemas.android.com/apk/res/android}"
EXPECTED = "br.com.servicoconecta.qa"

def locate_apkanalyzer():
    direct = shutil.which("apkanalyzer")
    if direct:
        return direct
    for name in ("ANDROID_HOME", "ANDROID_SDK_ROOT"):
        root = os.environ.get(name)
        if not root:
            continue
        sdk = pathlib.Path(root)
        candidates = [sdk / "cmdline-tools/latest/bin/apkanalyzer"]
        candidates += sorted(sdk.glob("cmdline-tools/*/bin/apkanalyzer"), reverse=True)
        candidates.append(sdk / "tools/bin/apkanalyzer")
        for candidate in candidates:
            if candidate.is_file() and os.access(candidate, os.X_OK):
                return str(candidate)
    raise RuntimeError("apkanalyzer não encontrado no PATH nem nos diretórios do SDK")

def check_manifest(xml):
    root = ET.fromstring(xml)
    app = root.find("application")
    if app is None:
        raise ValueError("Manifesto sem application")
    checks = {
        "ID independente": root.get("package") == EXPECTED,
        "Versão QA": (root.get(NS + "versionName") or "").endswith("-qa"),
        "Debug habilitado": app.get(NS + "debuggable") == "true",
        "Nome QA": app.get(NS + "label") == "Carajás 360 QA",
        "Cleartext global não habilitado": app.get(NS + "usesCleartextTraffic") == "false",
        "Política de rede presente": bool(app.get(NS + "networkSecurityConfig")),
    }
    for name, result in checks.items():
        print(f"{'PASS' if result else 'FAIL'}: {name}")
    if not all(checks.values()):
        raise ValueError("Manifesto compilado não atende isolamento QA")
    return checks

def inspect(apk):
    if not apk.is_file() or apk.stat().st_size == 0:
        raise ValueError("APK ausente")
    analyzer = locate_apkanalyzer()
    print("Ferramenta SDK: " + analyzer)
    def command(*args):
        return subprocess.check_output([analyzer, *args, str(apk)], text=True).strip()
    if command("manifest", "application-id") != EXPECTED:
        raise ValueError("APK está com ID de aplicativo incorreto")
    if command("manifest", "debuggable") != "true":
        raise ValueError("APK não identificado como debug")
    check_manifest(command("manifest", "print"))
    print("PASS: 6 verificações do manifesto compilado, ID e debug confirmados por consulta adicional.")

if __name__ == "__main__":
    try:
        inspect(pathlib.Path(sys.argv[1]))
    except (OSError, ValueError, RuntimeError, subprocess.CalledProcessError, ET.ParseError) as e:
        print("BLOCKED/FAIL: " + str(e), file=sys.stderr)
        sys.exit(1)
