#!/usr/bin/env bash
# გამოყენება:  bash push.sh /გზა/TeslaMedia.zip /გზა/შენი/git/TeslaMedia [ბრენჩი]
# ზიპს ხსნის, ფაილებს გადააქვს git საქაღალდეში (.git და node_modules არ ეხება), აკეთებს commit-ს და push-ს.
set -euo pipefail
ZIP="${1:?მიუთითე ზიპი}"; REPO="${2:?მიუთითე git საქაღალდე}"; BRANCH="${3:-claude/update}"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
unzip -q "$ZIP" -d "$TMP"
SRC="$TMP/TeslaMedia"; [ -d "$SRC" ] || SRC="$TMP"
cd "$REPO"
git rev-parse --is-inside-work-tree >/dev/null
git checkout -B "$BRANCH"
rsync -a --delete --exclude '.git' --exclude 'node_modules' "$SRC"/ "$REPO"/
git add -A
git diff --cached --quiet && { echo "ცვლილება არ არის"; exit 0; }
git commit -m "TeslaMedia განახლება $(date +%F)"
git push -u origin "$BRANCH"
echo "მზადაა. GitHub-ზე გახსენი Pull request '$BRANCH' → main და დააჭირე Merge (Render მერე თავად განახლდება)."
