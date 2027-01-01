# TEST ONLY (PBzn1). What each Mac plays; read by job.sh, which gives boot, go and off.
# The levels that a repair changes, the most telling first, and the others.
CHANGED=7,5,12,6,8,15,24,19,28,16,25,9,18,27,14,3,11,33,34
OTHERS=1,2,4,10,13,17,20,21,22,23,26,29,30,31,32,35

case "$LANE" in
a) # Each changed level turned in the middle, lost, with a hint, and won; then one win of each other level.
  if boot 'iPhone SE (3rd generation)' "$IOS"; then
    go turn turn new "$CHANGED" 150 --first up
    go run others new "$OTHERS" 60
    off
  fi ;;
b) # Each changed level as a newcomer plays it, also lost where the loss is long; the scene behind two loss cards; then a larger phone held sideways.
  if boot 'iPhone SE (3rd generation)' "$IOS"; then
    go newcomer play new "$CHANGED" 150 --plan open --loss-max 80
    go newcomer black new 24,15 20 --plan open --loss-max 80 --watch-loss 3 --only-loss yes
    off
  fi
  if boot 'iPhone 17' "$IOS"; then
    go run wide new "$CHANGED" 60 --sideways yes
    off
  fi ;;
esac
