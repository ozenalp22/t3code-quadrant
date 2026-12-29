#!/bin/sh
# Downloads the T3 Code app for a version, checks that T3 Tools signed it, and names it in $T3_APP.
#   sh scripts/get-app.sh <version>      for the workflows; needs `gh`, signed in
set -eu
version=$1
folder="$RUNNER_TEMP/app"
mkdir -p "$folder"
cd "$folder"
gh release download "v$version" -R pingdotgg/t3code -p "T3-Code-$version-arm64.zip"
ditto -x -k "T3-Code-$version-arm64.zip" .
rm "T3-Code-$version-arm64.zip"
codesign --verify --deep --strict -R='anchor apple generic and certificate leaf[subject.OU] = "ARK85ZXQ4Z"' ./*.app
echo "T3_APP=$(ls -d "$PWD"/*.app)" >> "$GITHUB_ENV"
