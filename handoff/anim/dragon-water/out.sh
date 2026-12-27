set -e
cd /home/claude/anim-ink
rm -rf frames alpha; mkdir frames alpha
nice python3 render.py
ffmpeg -y -loglevel error -framerate 20 -i frames/f%03d.png -vf "scale=390:844:flags=lanczos,palettegen=max_colors=160:stats_mode=full" pal.png
ffmpeg -y -loglevel error -framerate 20 -i frames/f%03d.png -i pal.png -lavfi "scale=390:844:flags=lanczos[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle" -loop 0 /home/claude/out/一條龍_水墨水龍.gif
ffmpeg -y -loglevel error -framerate 20 -i alpha/f%03d.png -vf scale=390:844:flags=lanczos -c:v libvpx-vp9 -pix_fmt yuva420p -crf 36 -b:v 0 -auto-alt-ref 0 alpha.webm
ffmpeg -y -loglevel error -framerate 20 -i alpha/f%03d.png -vf scale=390:844:flags=lanczos -c:v libwebp_anim -q:v 65 -loop 1 alpha.webp || echo "webp failed"
python3 - <<'PY'
import cv2,numpy as np
ims=[]
for i in (31,49,54,72,86,91):
    im=cv2.imread(f'/home/claude/anim-ink/frames/f{i:03d}.png'); ims+=[cv2.resize(im,(390,844),interpolation=cv2.INTER_AREA), np.full((844,8,3),20,np.uint8)]
cv2.imwrite('/home/claude/out/一條龍_水墨水龍.png',np.hstack(ims[:-1]))
PY
ls -l /home/claude/out/一條龍_水墨水龍.* alpha.web*
