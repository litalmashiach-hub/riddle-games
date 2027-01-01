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
c) # A connection that dies without a word, with the repairs and without; then what the version without the repairs does in the levels compared.
  if boot 'iPhone SE (3rd generation)' "$IOS"; then
    for t in level dots fails; do go line "new-$t" new $t 0; go line "base-$t" base $t 0; done
    go turn base base 5,7,6,8,3,24,28,12 60 --first up
    off
  fi ;;
d) # iOS 15.5: levels 19 and 28, the gold buttons, the name on the map; then the first iPhone SE, whose page is the lowest and narrowest.
  if boot 'iPhone SE (3rd generation)' 15-5; then
    go look new new "19,28,1,$CHANGED" 50
    go run new new 19,28 20
    go look base base 19,28,1 12
    off
  fi
  if boot 'iPhone SE (1st generation)' 15-5; then
    go look small-new new 12,1,19,28 15
    go turn small-new new 12u,7u,5u 40
    go run small-new new 19,28 20
    go look small-base base 12,1 10
    off
  fi ;;
e) # The first iPhone SE again: levels 12 and 7 won and played as a newcomer does, also without the repairs, and turned.
  if boot 'iPhone SE (1st generation)' 15-5; then
    go run small-more new 12,7,5 20
    go newcomer small-play new 12,7 30 --plan open --loss-max 80
    go newcomer small-play-base base 12,7 30 --plan open --loss-max 80
    go turn small-turn new 12u,7u 30
    off
  fi ;;
f|g) # Levels 24 and 15 lost upright, the phone never turned: the scene behind the loss card, without the repairs and with them, on two systems.
  if boot 'iPhone SE (3rd generation)' "$IOS"; then
    go newcomer black-base base 24,15 20 --plan open --loss-max 80 --watch-loss 3 --only-loss yes
    go newcomer black-new new 24,15 20 --plan open --loss-max 80 --watch-loss 3 --only-loss yes
    off
  fi ;;
esac
