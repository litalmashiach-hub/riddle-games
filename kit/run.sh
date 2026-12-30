#!/bin/bash
# run.sh <results>: the second run looks only into Xcode's files. (The first run's version is one commit back.)
mkdir -p "$1"; python3 "$(dirname "$0")/chain.py" /Applications/Xcode_26.6.app "$1/chain.txt" 2> "$1/chain-errors.txt"; wc "$1"/*
