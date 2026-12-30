"""cut.py <work folder>: cuts the signed step and the two single checks out of old, new and new2, word for word."""
import os, sys
w = sys.argv[1]
os.makedirs(w + "/cut", exist_ok=True)
def between(text, start, end, keep_end=False):
    assert text.count(start) == 1, (start, text.count(start))
    i = text.index(start) + len(start); j = text.index(end, i)
    return text[i:j + (len(end) if keep_end else 0)]
for v in ("old", "new", "new2"):
    yml = open(f"{w}/{v}/.github/workflows/testflight.yml").read()
    body = between(yml, "      - name: Archive for the App Store, signed with your certificate and profile\n"
                        "        if: env.CHECK_ONLY != 'true'\n        run: |\n", "\n      - name:")
    step = "\n".join(l[10:] for l in body.split("\n")).rstrip("\n") + "\n"
    open(f"{w}/cut/step-{v}.sh", "w").write(step)
    signer = between(step, "grep -E '^(Identifier|TeamIdentifier)='\n", 'test -f "$APP/embedded')
    assert "Authority=" in signer
    open(f"{w}/cut/signer-{v}.sh", "w").write("set -o pipefail\n" + signer)
    sig = open(f"{w}/{v}/apps/mobile/scripts/testflight-signing.sh").read()
    cert = between(sig, "step 8 of the launch steps).\" ;;\n      esac\n", "\n      fi\n", True)
    assert "find-identity -v" in cert
    open(f"{w}/cut/cert-{v}.sh", "w").write(
        'set -euo pipefail\ndie() { echo "Stopped: $*" >&2; exit 1; }\n' + cert)
