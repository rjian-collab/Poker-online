# 用法：python3 tools/font.py  從 @fontsource/chiron-goround-tc 900 的分片取出介面用字，合併成一個 woff2
import re, glob, os, io
from fontTools.ttLib import TTFont
from fontTools import subset, merge
P = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) + '/'
text = ''.join(open(f, encoding='utf8').read() for f in glob.glob(P + 'src/**/*.js', recursive=True) if (not re.search(r'/(glyphs|health|relay|net|outbox|tally|photos|profile|memory|runner)\.js$', f) or f.endswith('/ui/profile.js')) and not f.endswith('src/account.js'))
text = re.sub(r"h\('p', \{[^}]*\}, ['`][^'`]*['`]", '', text)  # 內文段落也不用標題字型
text = re.sub(r"new Oops\(.*?\)|NOTE = '[^']*'", '', text)  # 頭像的錯誤與說明用內文字型
text = re.sub(r"\bdesc: '[^']*'", '', text)  # 成就說明用內文字型
text = re.sub(r'^\s*(//|\*|/\*).*$', '', text, flags=re.M)
text = re.sub(r'(?<![:\'"])//.*$', '', text, flags=re.M)
want = {ord(c) for c in text if ord(c) > 0x2fff and ord(c) < 0xff60} | set(range(0x20, 0x7f)) | {ord(c) for c in '–—！？：，。、「」%×廢票胡配順鐵支張喊使用了'}
parts, left = [], set(want)
for f in glob.glob('/tmp/font/package/files/*-900-normal.woff'):
    t = TTFont(f); hit = left & set(t.getBestCmap())
    if not hit: continue
    left -= hit
    o = subset.Options(); o.layout_features = []; o.hinting = False; o.name_IDs = ['*']; o.drop_tables += ['GSUB', 'GPOS', 'GDEF', 'STAT', 'vhea', 'vmtx', 'VORG', 'BASE']
    s = subset.Subsetter(o); s.populate(unicodes=hit); s.subset(t); t.flavor = None
    n = f'/tmp/font/p{len(parts)}.ttf'; t.save(n); parts.append(n)
m = merge.Merger().merge(parts); m.flavor = 'woff2'
os.makedirs(P + 'public/fonts', exist_ok=True)
m.save(P + 'public/fonts/title.woff2')
print(len(want), 'missing', ''.join(map(chr, left)), os.path.getsize(P + 'public/fonts/title.woff2'))
