for p in "peach S 黑桃_櫻花" "peony H 紅心_牡丹" "hydra D 方塊_繡球" "plum C 梅花_梅"; do set -- $p; python3 ../../photo3-tools/outro_ground.py $1 $2 out-new/同花順_動漫_$3.gif; done; ls -l out-new
python3 - <<'P'
from PIL import Image, ImageSequence
for i,n in enumerate(['黑桃_櫻花','紅心_牡丹','方塊_繡球','梅花_梅']):
    im=Image.open(f'out-new/同花順_動漫_{n}.gif')
    fr=[f.convert('RGB') for f in ImageSequence.Iterator(im)]
    print(n,len(fr),im.size)
    s=Image.new('RGB',(180*14,320*((len(fr)+13)//14)))
    for k,f in enumerate(fr): s.paste(f.resize((180,320),Image.LANCZOS),((k%14)*180,(k//14)*320))
    s.save(f'/tmp/fx/all{i}.png')
P
