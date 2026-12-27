# 用法：python3 tools/mist-font.py HinaMincho-Regular.ttf CactusClassicalSerif-Regular.ttf（兩個都來自 google/fonts，OFL 授權）
# 清龍動畫的玩家名字。名字可能有任何字，所以收 Big5 常用字；雛明朝沒有的（你、她、吳…）由仙人掌古典明體補，瀏覽器遇到才下載第二個檔。
import sys, os
from fontTools.ttLib import TTFont
from fontTools import subset
P = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) + '/public/fonts/'
left = {bytes([a, b]).decode('big5', 'ignore') for a in range(0xA4, 0xC7) for b in [*range(0x40, 0x7F), *range(0xA1, 0xFF)]} - {''}
left = {c for c in left if ord(c) > 0x2fff} | {chr(i) for i in range(32, 127)}
for src, name in zip(sys.argv[1:3], ('mist', 'mist-more')):
    has = TTFont(src).getBestCmap(); hit = {c for c in left if ord(c) in has}; left -= hit
    o = subset.Options(); o.flavor = 'woff2'; o.layout_features = []; o.hinting = False
    f = subset.load_font(src, o); s = subset.Subsetter(o); s.populate(text=''.join(hit)); s.subset(f); subset.save_font(f, P + name + '.woff2', o)
    print(name, len(hit), os.path.getsize(P + name + '.woff2'))
print('沒有的字', ''.join(sorted(left)))
