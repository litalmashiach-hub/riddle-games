"""profiles.py <folder>: invented provisioning profiles as property lists, with the keys of a real one and sizes like it."""
import datetime, os, plistlib, random, ssl, sys
d = sys.argv[1]; os.makedirs(d + "/profiles", exist_ok=True)
der = ssl.PEM_cert_to_DER_cert(open(d + "/owner/leaf.pem").read()[open(d + "/owner/leaf.pem").read().index("-----BEGIN"):])
now = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None, microsecond=0)
rnd = random.Random(38)
def make(name, **more):
    ent = {"application-identifier": "THROWAWAY1.dev.throwaway.uploadtest", "com.apple.developer.team-identifier": "THROWAWAY1",
           "get-task-allow": name.startswith("development"), "beta-reports-active": True,
           "keychain-access-groups": ["THROWAWAY1.*", "com.apple.token"]}
    p = {"AppIDName": "Throwaway test", "ApplicationIdentifierPrefix": ["THROWAWAY1"], "CreationDate": now, "Platform": ["iOS", "xrOS", "visionOS"],
         "IsXcodeManaged": False, "DeveloperCertificates": [der], "DER-Encoded-Profile": rnd.randbytes(3000), "Entitlements": ent,
         "ExpirationDate": now + datetime.timedelta(days=15), "Name": "Throwaway " + name, "TeamIdentifier": ["THROWAWAY1"],
         "TeamName": "Throwaway Test", "TimeToLive": 15, "UUID": "00000000-38EA-4000-8000-%012d" % len(name), "Version": 1, **more}
    # In the order in which Apple writes them: the device list stands after the name, before the team.
    order = [k for k in p if k not in more]; at = order.index("Name") + 1
    keys = order[:at] + list(more) + order[at:]
    with open(f"{d}/profiles/{name}.plist", "wb") as f: plistlib.dump({k: p[k] for k in keys}, f, sort_keys=False)
def phones(n): return ["%08X-%016X" % (rnd.getrandbits(32), rnd.getrandbits(64)) for _ in range(n)]
make("store")
make("development-1-phone", ProvisionedDevices=phones(1))
make("development-100-phones", ProvisionedDevices=phones(100))
make("development-500-phones", ProvisionedDevices=phones(500))
make("adhoc-3-phones", ProvisionedDevices=phones(3))
make("enterprise", ProvisionsAllDevices=True)
make("store-other-team", TeamIdentifier=["OTHERTEAM1"])
make("store-other-app", Entitlements={"application-identifier": "THROWAWAY1.dev.throwaway.other", "get-task-allow": False})
