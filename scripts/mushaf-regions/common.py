import json, re, numpy as np, cv2
from PIL import Image
SP='/private/tmp/claude-502/s/419946466548/scratchpad'
IMG=SP+'/wt/public/quran-pages/%03d.webp'
B=json.load(open(SP+'/wt/src/data/quran/ayahBounds.json'))
num=r'(-?[\d.]+)'
def load(p):
    im=Image.open(IMG%p)
    if im.mode=='RGBA':
        bg=Image.new('RGBA',im.size,(255,255,255,255)); bg.alpha_composite(im); im=bg
    return cv2.cvtColor(np.array(im.convert('RGB')),cv2.COLOR_RGB2BGR)
def rects(p):
    """bounds rects in image pixels: list of (s,a,[(x1,y1,x2,y2)])"""
    d=B[str(p)]; vx,vy,vw,vh=map(float,d['v'].split())
    im=load(p); H,W=im.shape[:2]; sx=W/vw; sy=H/vh
    out=[]
    for it in d['b']:
        rs=[]
        for sub in it['d'].split('Z'):
            nums=[float(x) for x in re.findall(num,sub)]
            if not nums: continue
            xs=nums[0::2]; ys=nums[1::2]
            rs.append(((min(xs)-vx)*sx,(min(ys)-vy)*sy,(max(xs)-vx)*sx,(max(ys)-vy)*sy))
        out.append((it['s'],it['a'],rs))
    return out
def ink(im):
    g=cv2.cvtColor(im,cv2.COLOR_BGR2GRAY); return (g<140).astype(np.uint8)
