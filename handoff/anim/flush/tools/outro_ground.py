# 主片 + 收回牌桌轉場。python3 outro.py 花名 花色 輸出.gif
import sys, json, math, random, glob
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
kind, suit, out = sys.argv[1:]
A = '/home/claude/photo3/ground/frames/'; T = '/home/claude/photo3/table/'; S = 2; W, H = 720, 1280
info = json.load(open(A + kind + '.json')); tinfo = json.load(open(T + suit + '.json'))
scene = np.asarray(Image.open(A + kind + '-scene.png').convert('RGB').resize((W, H), Image.LANCZOS))
text = Image.open(A + kind + '-text.png').convert('RGBA').resize((W, H), Image.LANCZOS)
empty = Image.open(T + suit + '-empty.png').convert('RGBA'); withc = Image.open(T + suit + '-with.png').convert('RGBA')
cards = [Image.open(T + f'{suit}-card{i}.png').convert('RGBA') for i in range(5)]
tint = {'peach': (248, 238, 240), 'peony': (246, 238, 220), 'hydra': (230, 235, 246), 'plum': (247, 244, 234)}[kind]
pal = {'peach': [(251, 214, 224), (255, 238, 242), (240, 170, 192)], 'peony': [(226, 130, 164), (246, 196, 212), (196, 86, 128)],
       'hydra': [(160, 176, 236), (196, 190, 244), (150, 200, 236)], 'plum': [(252, 252, 244), (232, 236, 226), (255, 255, 255)]}[kind]
cl = lambda v: max(0.0, min(1.0, v))
ease = lambda t: cl(t) * cl(t) * (3 - 2 * cl(t))
cw = tinfo['w']; ch = cw * 1.4
def target(i):
    s = tinfo['slots'][i]; a = math.radians(s['r'])
    return [((s['x'] + x * math.cos(a) - y * math.sin(a)) * S, (s['y'] + x * math.sin(a) + y * math.cos(a)) * S) for x, y in ((-cw/2, -ch/2), (cw/2, -ch/2), (cw/2, ch/2), (-cw/2, ch/2))]
start = [[(x * S, y * S) for x, y in q] for q in info['quads']]
tg = [target(i) for i in range(5)]
C = (sum(p[0] for q in tg for p in q) / 20, sum(p[1] for q in tg for p in q) / 20)

def warp(img, quad):
    w, h = img.size; src = [(0, 0), (w, 0), (w, h), (0, h)]; M, b = [], []
    for (x, y), (u, v) in zip(quad, src):
        M += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]; b += [u, v]
    co = np.linalg.solve(np.array(M, float), np.array(b, float))
    return img.transform((W, H), Image.PERSPECTIVE, tuple(co), Image.BICUBIC)

rng = random.Random({'peach': 3, 'peony': 4, 'hydra': 5, 'plum': 6}[kind])
blooms = info['layout']['blooms']; weights = [b[2] ** 2 for b in blooms]
petals = []
for n in range(110):
    b = rng.choices(blooms, weights)[0]; rad = b[2] / 100 * H * .9
    x = b[0] / 100 * W + rng.uniform(-rad, rad); y = b[1] / 100 * H + rng.uniform(-rad, rad)
    land = n < 8
    end = (C[0] + rng.uniform(-200, 200), C[1] + rng.uniform(20, 150)) if land else (C[0] + rng.uniform(-60, 60), C[1] + rng.uniform(-50, 50))
    petals.append(dict(p=(x, y), end=end, land=land, t0=rng.uniform(0, .25), dur=rng.uniform(.6, .9) if not land else rng.uniform(.8, 1.0),
        wind=(rng.uniform(80, 320), rng.uniform(-260, 60)), sz=rng.uniform(16, 36) if not land else rng.uniform(18, 26), col=rng.choice(pal), ph=rng.uniform(0, 6.28), spin=rng.uniform(-400, 400)))

def petal_sprite(sz, col):
    s = int(sz * 4); im = Image.new('RGBA', (s, s)); d = ImageDraw.Draw(im); pts = []
    for i in range(41):
        a = i / 40 * 2 * math.pi; x = math.sin(a) * .34; y = -math.cos(a) * .48
        if kind == 'peach' and y < -.3: y += .14 * math.exp(-(x / .08) ** 2)     # 櫻花瓣尖缺口
        if y > 0: x *= 1 - y * 1.3
        pts.append(((x + .5) * s, (y + .5) * s))
    d.polygon(pts, fill=col + (255,), outline=tuple(int(c * .72) for c in col) + (255,), width=max(2, s // 28))
    return im.resize((int(sz), int(sz)), Image.LANCZOS)

yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
dx, dy = xx - C[0], yy - C[1]; dist = np.hypot(dx, dy); ang = np.arctan2(dy, dx)
RMAX = float(dist.max()) + 60

def frame(u):   # u：秒（0 起）
    base = empty.copy()
    e = ease(u / .82)
    if e < 1:
        # 整個場景旋著被吸向五張牌，圓形開口同步縮小
        s = 1 - .7 * e; a = ang - 1.1 * e * np.clip(1 - dist / RMAX, 0, 1)
        mir = lambda v, n: (n - 1) - np.abs((v % (2 * n - 2)) - (n - 1))   # 超出邊界用鏡射，避免拉出條紋
        sx = mir(C[0] + np.cos(a) * dist / s, W).astype(np.int32); sy = mir(C[1] + np.sin(a) * dist / s, H).astype(np.int32)
        R = RMAX * (1 - e) ** 1.25
        alpha = np.clip((R - dist) / (20 + 70 * min(1, u * 3)) + .5, 0, 1) * min(1, R / 90)
        rgb = scene[sy, sx].astype(np.float32)
        rim = np.exp(-((dist - R) / 26) ** 2) * min(1, u * 5) * (1 - e) * 1.2
        rgb += rim[..., None] * (np.array(pal[1], np.float32) - rgb)
        layer = Image.fromarray(np.dstack([rgb, alpha * 255]).clip(0, 255).astype(np.uint8), 'RGBA')
        base.alpha_composite(layer)
    # 五張牌落回出牌區
    k = ease((u - .08) / .68); settle = math.sin(cl((u - .76) / .22) * math.pi) * .035
    for i in range(5):
        q = []
        for (x0, y0), (x1, y1) in zip(start[i], tg[i]): q.append((x0 + (x1 - x0) * k, y0 + (y1 - y0) * k - math.sin(k * math.pi) * 46))
        cx = sum(p[0] for p in q) / 4; cy = sum(p[1] for p in q) / 4
        q = [(cx + (x - cx) * (1 + settle), cy + (y - cy) * (1 + settle)) for x, y in q]
        face = cards[i]
        mix = 1 - ease(u / .6)
        r, g, b, al = face.split(); face = Image.merge('RGBA', [c.point(lambda v, t=t: int(v * (1 - mix * (1 - t / 255)))) for c, t in zip((r, g, b), tint)] + [al])
        lay = warp(face, q)
        sh = Image.new('RGBA', (W, H), (0, 0, 0, 0)); sh.putalpha(lay.getchannel('A').point(lambda v: int(v * .42)))
        off = 6 + int(18 * math.sin(k * math.pi))
        base.alpha_composite(sh.filter(ImageFilter.GaussianBlur(5 + off / 3)), (off // 2, off)); base.alpha_composite(lay)
    # 落定後換成遊戲原本的畫面（陰影、大小完全一致）
    m = ease((u - .9) / .12)
    if m > 0: base = Image.blend(base, withc, m)
    # 花瓣
    for p in petals:
        v = (u - p['t0']) / p['dur']
        fade = cl((u - p['t0']) / .08) * (1 - ease((u - 1.25) / .3) if p['land'] else 1 - ease((v - .72) / .28))
        if u < p['t0'] or fade <= .02: continue
        w_ = ease(v); (x0, y0), (x1, y1), (wx, wy) = p['p'], p['end'], p['wind']
        bend = math.sin(cl(v) * math.pi)
        x = x0 + (x1 - x0) * w_ + wx * bend + (0 if p['land'] and v >= 1 else math.sin(p['ph'] + u * 9) * 14)
        y = y0 + (y1 - y0) * w_ + wy * bend
        down = p['land'] and v >= 1
        t = p['ph'] * 60 + p['spin'] * min(u, p['t0'] + p['dur'])
        sp = petal_sprite(p['sz'] * (1 if p['land'] else 1 - .55 * w_), p['col'])
        flip = .6 if down else max(.18, abs(math.cos(p['ph'] + u * 11)))
        sp = sp.resize((max(1, int(sp.width * flip)), sp.height), Image.BILINEAR).rotate(t, expand=True, resample=Image.BICUBIC)
        if fade < 1: sp.putalpha(sp.getchannel('A').point(lambda a_: int(a_ * fade)))
        base.alpha_composite(sp, (int(x - sp.width / 2), int(y - sp.height / 2)))
    ta = 1 - ease(u / .22)
    if ta > 0:
        t2 = text.copy(); t2.putalpha(t2.getchannel('A').point(lambda a_: int(a_ * ta))); base.alpha_composite(t2)
    return base.convert('RGB').resize((360, 640), Image.LANCZOS)

main = [Image.open(f).convert('RGB').resize((360, 640), Image.LANCZOS) for f in sorted(glob.glob(A + kind + '/*.png'))]
tail = [frame(i / 20) for i in range(1, 32)]     # 0.05–1.55 秒：1 秒收回 + 花瓣落定淡出
fr = main + tail
dur = [83] * len(main) + [50] * len(tail); dur[len(main) - 1] = 1400; dur[-1] = 1200
keys = main[::8] + tail[4::6] + [tail[-1], tail[-1]]
sheet = Image.new('RGB', (360 * len(keys), 640))
for i, f in enumerate(keys): sheet.paste(f, (i * 360, 0))
p = sheet.quantize(255, method=Image.MEDIANCUT)
q = [f.quantize(palette=p, dither=Image.FLOYDSTEINBERG) for f in fr]
q[0].save(out, save_all=True, append_images=q[1:], duration=dur, loop=0, optimize=True)
# 檢查用：轉場分鏡
pick = [main[-1]] + [tail[i] for i in (3, 7, 11, 15, 19, 24, 30)]
st = Image.new('RGB', (360 * 8, 640))
for i, f in enumerate(pick): st.paste(f, (i * 360, 0))
st.save(A + kind + '-outro.png')
# 手機用的小檔：同樣的格子另存 MP4
import subprocess
mp4 = out[:-4] + '.mp4'
ff = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '360x640', '-r', '60', '-i', '-', '-r', '30', '-c:v', 'libx264', '-threads', '1', '-crf', '23', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4], stdin=subprocess.PIPE)
acc = 0.0; done = 0
for f, ms in zip(fr, dur):
    acc += ms * .06; n = round(acc) - done; done += n; ff.stdin.write(f.tobytes() * n)
ff.stdin.close(); assert ff.wait() == 0
