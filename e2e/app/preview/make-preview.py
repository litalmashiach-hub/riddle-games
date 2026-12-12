"""Cuts the store preview video from the films of the in-app run (results/<label> on test/app-preview-video).

python3 make_preview.py <results folder> <out.mp4> [cut.json]

cut.json lists, in order, each scene's name and the frames kept: [{"scene": "...", "from": 0, "to": 200}].
Each scene's sound is the same stretch of the run's sound.wav (the game's own sounds on the film's clock).
Scenes are joined with a short cross-fade of picture and sound. The output follows Apple's app preview
specification for iPhone, sideways: 1920 x 886, 30 frames a second, H.264 High profile level 4.0 at about
10 Mbps, AAC 256 kbps stereo 48 kHz, in an .mp4 file.
"""
import json
import os
import subprocess
import sys
import tempfile

res, out = sys.argv[1], sys.argv[2]
cut = json.load(open(sys.argv[3])) if len(sys.argv) > 3 else None
scenes = {s["name"]: s for s in json.load(open(os.path.join(res, "scenes.json")))}
FPS = 30
XF = 8  # frames of cross-fade between scenes
W, H = 1920, 886

def probe(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,nb_frames", "-of", "json", path], capture_output=True, text=True, check=True)
    return json.loads(r.stdout)["streams"][0]

if cut is None:
    cut = [{"scene": n, "from": 0, "to": s["shots"]} for n, s in scenes.items()]

tmp = tempfile.mkdtemp()
parts = []
for i, c in enumerate(cut):
    s = scenes[c["scene"]]
    src = os.path.join(res, f"scene-{c['scene']}.mp4")
    st = probe(src)
    turn = ""
    if int(st["height"]) > int(st["width"]):
        turn = c.get("turn", "transpose=2") + ","  # upright pictures of a sideways screen: a quarter turn
    n = c["to"] - c["from"]
    # Picture: the kept frames, turned if needed, scaled to cover 1920 x 886 and centre-cropped (a few pixels).
    vf = f"{turn}select='between(n,{c['from']},{c['to'] - 1})',setpts=N/{FPS}/TB,scale={W}:{H}:force_original_aspect_ratio=increase:flags=lanczos,crop={W}:{H},setsar=1,fps={FPS}"
    # Sound: the same instants of the run's sound.
    a0 = s["audioStartMs"] / 1000 + c["from"] / FPS
    dur = n / FPS
    p = os.path.join(tmp, f"p{i}.mkv")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", src, "-ss", f"{a0:.6f}", "-t", f"{dur:.6f}", "-i", os.path.join(res, "sound.wav"),
                    "-filter_complex", f"[0:v]{vf}[v];[1:a]aresample=48000,apad,atrim=0:{dur:.6f}[a]", "-map", "[v]", "-map", "[a]",
                    "-c:v", "libx264", "-crf", "6", "-preset", "medium", "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le", p], check=True)
    parts.append((p, n))

# Join with cross-fades.
inputs = []
for p, _ in parts:
    inputs += ["-i", p]
fc = []
vprev, aprev, length = "0:v", "0:a", parts[0][1]
for i in range(1, len(parts)):
    off = (length - XF) / FPS
    fc.append(f"[{vprev}][{i}:v]xfade=transition=fade:duration={XF / FPS:.6f}:offset={off:.6f}[v{i}]")
    fc.append(f"[{aprev}][{i}:a]acrossfade=d={XF / FPS:.6f}:c1=tri:c2=tri[a{i}]")
    vprev, aprev = f"v{i}", f"a{i}"
    length += parts[i][1] - XF
total = length / FPS
# A short fade from black at the start and to black at the very end, and the sound brought up to a clear level
# (peaks at -1 dB; the game's own mix is quiet), nothing else.
fc.append(f"[{vprev}]fade=t=in:st=0:d=0.2,fade=t=out:st={total - 0.4:.6f}:d=0.4,format=yuv420p[vo]")
fc.append(f"[{aprev}]afade=t=in:st=0:d=0.1,afade=t=out:st={total - 0.4:.6f}:d=0.4,aresample=48000[ap]")
joined = os.path.join(tmp, "joined.mkv")
subprocess.run(["ffmpeg", "-v", "error", "-y", *inputs, "-filter_complex", ";".join(fc), "-map", "[vo]", "-map", "[ap]",
                "-c:v", "libx264", "-crf", "6", "-preset", "medium", "-c:a", "pcm_s16le", "-r", str(FPS), joined], check=True)
r = subprocess.run(["ffmpeg", "-v", "info", "-i", joined, "-af", "volumedetect", "-vn", "-f", "null", "-"], capture_output=True, text=True)
peak = float([l for l in r.stderr.splitlines() if "max_volume" in l][0].split("max_volume:")[1].split("dB")[0])
gain = -1.0 - peak
print(f"length {total:.3f} s; sound peak {peak} dB, raised by {gain:.1f} dB")
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", joined,
                "-c:v", "libx264", "-profile:v", "high", "-level:v", "4.0", "-pix_fmt", "yuv420p", "-preset", "slow",
                "-b:v", "10M", "-maxrate", "11M", "-bufsize", "10M", "-r", str(FPS), "-g", "30", "-x264-params", "nal-hrd=vbr",
                "-af", f"volume={gain:.2f}dB,alimiter=limit=0.89:level=disabled", "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-ac", "2",
                "-movflags", "+faststart", "-metadata:s:v", "rotate=0", out], check=True)
# The same sound as a plain 48 kHz stereo file, for a constant 256 kbps AAC by Apple's own encoder on a Mac.
subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", joined, "-vn", "-af", f"volume={gain:.2f}dB,alimiter=limit=0.89:level=disabled", "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", out[:-4] + "-sound.wav"], check=True)
print("written", out)
