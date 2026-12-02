# TEST ONLY: hides only the torch bar from screen readers, in level 5 as it was before the fix.
p = 'levels/05-bridge-and-torch/src/Scene.tsx'
s = open(p).read()
old = "<div style={{ marginTop: 4, height: 7, borderRadius: 9, background: 'rgba(255,255,255,.18)', overflow: 'hidden' }}>"
assert s.count(old) == 1
open(p, 'w').write(s.replace(old, old.replace('<div ', '<div aria-hidden ')))
