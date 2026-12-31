#!/bin/bash
# TEST ONLY. put-gallery.sh <site dir>: the page of still buttons and titles, with that build's own style sheet and its own name for the gradient.
set -eu
css=$(basename "$1"/assets/index-*.css)
name=bg-linear-to-b; grep -q '\.bg-gradient-to-b' "$1/assets/$css" && name=bg-gradient-to-b
sed -e "s#__CSS__#<link rel=\"stylesheet\" href=\"/assets/$css\">#" -e "s#GRAD#$name#g" "$(dirname "$0")/gallery.html" > "$1/gallery.html"
echo "$1: $name"
