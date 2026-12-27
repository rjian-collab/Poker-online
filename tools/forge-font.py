# 鐵支與同花順叫牌專用小字型。用法：python3 tools/forge-font.py ShipporiMinchoB1-ExtraBold.ttf
# 原檔（SIL OFL 1.1）：https://github.com/google/fonts/tree/main/ofl/shipporiminchob1
# 只收鐵支、同花順叫牌的固定字、片假名狀聲詞、數字與 AJQK；玩家名字與「使用了」用主字型。改了 forge.js 的字要重跑。
import os, re, sys
from fontTools import subset
P = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) + '/'
js = open(P + 'src/ui/forge.js', encoding='utf8').read()
words = ''.join(re.findall(r"\['([^']+)', '(?:cool)?', \d", js))  # WORDS 表裡的狀聲詞
assert words, '在 forge.js 找不到狀聲詞'
text = ''.join(sorted(set(words + '鐵支同花順！–- 0123456789AJQK')))
o = subset.Options(); o.flavor = 'woff2'; o.layout_features = []; o.name_IDs = ['*']; o.hinting = False
font = subset.load_font(sys.argv[1], o); s = subset.Subsetter(o); s.populate(text=text); s.subset(font)
out = P + 'public/fonts/forge.woff2'; subset.save_font(font, out, o)
missing = [c for c in text if ord(c) not in subset.load_font(out, o).getBestCmap()]
print(len(text), 'missing', ''.join(missing), os.path.getsize(out))
