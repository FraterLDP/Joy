"""Apply Joy's iCloud capabilities to the iOS target created by Tauri."""
from pathlib import Path
import plistlib

root = Path(__file__).resolve().parent.parent / "src-tauri"
targets = list((root / "gen/apple").glob("*_iOS/*_iOS.entitlements"))
if len(targets) != 1:
    raise SystemExit("Initialize the iOS project with npm run tauri ios init.")
target = targets[0]
original = plistlib.loads(target.read_bytes())
requested = plistlib.loads((root / "Joy.entitlements").read_bytes())
if any(original.get(key) != value for key, value in requested.items()):
    original.update(requested)
    temporary = target.with_suffix(".partial")
    temporary.write_bytes(plistlib.dumps(original))
    temporary.replace(target)
