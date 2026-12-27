#!/bin/sh
# 把動畫原始碼放回腳本寫死的路徑（/home/claude/...），並編譯 C 程式。
# 用法（在專案根目錄）：sh handoff/restore.sh
set -e
H="$(cd "$(dirname "$0")" && pwd)/anim"
R=/home/claude
mkdir -p $R/out $R/anim-ink $R/anim-elements $R/photo3/ground $R/photo3/anime $R/photo3/anime-dl $R/photo3/table $R/photo3-tools $R/flush-render /tmp/fx
cp -r "$H"/dragon-water/. $R/anim-ink/
cp -r "$H"/dragons/. $R/anim-elements/
cp -r "$H"/flush/ground/. $R/photo3/ground/
cp -r "$H"/flush/anime-dl/. $R/photo3/anime-dl/
cp -r "$H"/flush/table/. $R/photo3/table/
cp -r "$H"/flush/tools/. $R/photo3-tools/
cp -r "$H"/flush/render/. $R/flush-render/
mkdir -p $R/photo3/ground/out-new
for d in anim-ink anim-elements; do gcc -O3 -shared -fPIC $R/$d/raster.c -o $R/$d/raster.so -lm; done
gcc -O3 -shared -fPIC $R/anim-elements/silk.c -o $R/anim-elements/silkc.so -lm
for e in fire wind earth; do mkdir -p $R/anim-elements/$e/frames $R/anim-elements/$e/alpha $R/anim-elements/$e/test; done
(cd $R/photo3/ground && npm install --no-audit --no-fund)
ln -sfn $R/photo3/ground/node_modules $R/flush-render/node_modules
echo 完成
