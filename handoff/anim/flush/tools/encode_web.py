# 影格＋軌跡 → 網站用的 public/flush/花色.mp4 和 花色.json
# 注意：原本做正式檔案時用的指令沒有存檔，這支是照成品影片的編碼資訊「重建」的。
# 用法：python3 encode_web.py <flush-render 資料夾> <輸出資料夾>（要先跑完四次 web-capture.mjs）
import json, subprocess, sys, os
src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
for kind, suit, crf in (('peach', 'S', 29), ('peony', 'H', 27), ('hydra', 'D', 27), ('plum', 'C', 27)):
    d = json.load(open(f'{src}/frames/{kind}.json'))
    json.dump([f['q'] for f in d['frames']], open(f'{out}/{suit}.json', 'w'), separators=(',', ':'))
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', str(d['fps']), '-i', f'{src}/frames/{kind}/%03d.png',
                    '-c:v', 'libx264', '-preset', 'veryslow', '-profile:v', 'main', '-level', '3.1', '-crf', str(crf),
                    '-threads', '1', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', f'{out}/{suit}.mp4'], check=True)
