#!/bin/bash
# TEST ONLY: puts autoplay.js into the built page as its first script.
cp e2e/netproc/autoplay.js apps/web/dist-app/autoplay.js
perl -0pi -e 's#<head>#<head>\n    <script src="./autoplay.js"></script>#' apps/web/dist-app/index.html; grep -c autoplay apps/web/dist-app/index.html
