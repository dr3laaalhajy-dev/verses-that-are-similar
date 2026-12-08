"""Pages 1 and 2: centred lines, different size -> detect lines from the ink profile instead of a 15-line grid."""
import sys, json; sys.path.insert(0,'/private/tmp/claude-502/s/419946466548/scratchpad/scripts')
from common import *
import detect3
detect3.SCALES=[0.9,1.0,1.1,1.2,1.3,1.4]
def bands(im):
    g=cv2.cvtColor(im,cv2.COLOR_BGR2GRAY); k=(g<110).astype(np.uint8)
    prof=cv2.GaussianBlur(k.sum(1).astype(np.float32).reshape(-1,1),(1,21),0).ravel()
    on=prof>0.12*prof.max(); out=[]; y=0
    while y<len(on):
        if on[y]:
            y0=y
            while y<len(on) and on[y]: y+=1
            if y-y0>25: out.append((y0,y))
        y+=1
    return out,k
def build(p, skip):
    im=load(p); H,W=im.shape[:2]; bs,k=bands(im)
    bs=bs[skip:]
    cs=np.array([(a+b)/2 for a,b in bs]); r=detect3.run(p); rad=26*r['scale']
    li=lambda y:int(np.argmin(abs(cs-y)))
    marks=sorted([(x,y) for x,y,_ in r['markers']],key=lambda t:(li(t[1]),-t[0]))
    ext=[]
    for a,b in bs:
        xs=np.where(k[a:b].sum(0)>0)[0]; ext.append((xs.min()-6,xs.max()+6))
    pad=10; out=[]; cur_line=0; cur_x=ext[0][1]
    for (s,a),(mx,my) in zip(detect3.E[str(p)],marks):
        ml=li(my); end_x=mx-rad; rects=[]
        for ln in range(cur_line,ml+1):
            x2=cur_x if ln==cur_line else ext[ln][1]
            x1=end_x if ln==ml else ext[ln][0]
            y1,y2=bs[ln]
            if x2-x1>4: rects.append((int(x1),int(y1-pad),int(x2),int(y2+pad)))
        out.append(dict(s=s,a=a,rects=rects)); cur_line,cur_x=ml,end_x
        if end_x-ext[ml][0]<0.04*W: cur_line,cur_x=ml+1,(ext[ml+1][1] if ml+1<len(ext) else 0)
    return dict(page=p,w=W,h=H,title_lines=[],issues=[] if r['status']=='ok' else ['count'],ayahs=out,title_bottom=False)
if __name__=='__main__':
    R=json.load(open(SP+'/regions.json')); R=[x for x in R if x['page']>2]
    for p,skip in ((1,1),(2,2)):
        b,_=bands(load(p)); print(p,'bands',b)
        R.insert(p-1,build(p,skip))
    json.dump(R,open(SP+'/regions.json','w')); print(len(R))
