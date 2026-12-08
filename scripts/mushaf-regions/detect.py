import sys, json; sys.path.insert(0,'/private/tmp/claude-502/s/419946466548/scratchpad/scripts')
from common import *
E=json.load(open(SP+'/expected.json'))
def make_template(p, box):
    im=load(p); g=cv2.cvtColor(im,cv2.COLOR_BGR2GRAY)
    x0,y0,x1,y1=box; c=g[y0:y1,x0:x1]
    ys,xs=np.where(c<160); c=c[ys.min():ys.max()+1, xs.min():xs.max()+1]
    h,w=c.shape
    mask=np.full((h,w),255,np.uint8)
    # mask out the digits: inner disk around the ring centre (ring sits in lower part, ornaments on top)
    cy=int(h*0.56); cx=w//2; r=int(min(w,h)*0.27)
    cv2.circle(mask,(cx,cy),r,0,-1)
    return c,mask
TPL=None
def templates():
    global TPL
    if TPL is None:
        TPL=[make_template(50,(640,175,725,245))]
    return TPL
def nms(pts,dist=25):
    pts=sorted(pts,key=lambda t:-t[2]); keep=[]
    for x,y,s in pts:
        if all(abs(x-kx)>dist or abs(y-ky)>dist for kx,ky,_ in keep): keep.append((x,y,s))
    return keep
def detect(p,thr=0.55,tpls=None):
    g=cv2.cvtColor(load(p),cv2.COLOR_BGR2GRAY)
    pts=[]
    for t,m in (tpls or templates()):
        for sc in (0.95,1.0,1.05):
            tt=cv2.resize(t,None,fx=sc,fy=sc); mm=cv2.resize(m,None,fx=sc,fy=sc,interpolation=cv2.INTER_NEAREST)
            r=cv2.matchTemplate(g,tt,cv2.TM_CCOEFF_NORMED,mask=mm)
            r=np.nan_to_num(r,nan=0,posinf=0,neginf=0)
            ys,xs=np.where(r>=thr)
            h,w=tt.shape
            pts+= [(x+w/2,y+h/2,float(r[y,x])) for y,x in zip(ys,xs)]
    return nms(pts)
if __name__=='__main__':
    t,m=templates()[0]; cv2.imwrite(SP+'/out/template.png',cv2.resize(cv2.bitwise_and(t,t,mask=m)|(255-m),None,fx=4,fy=4))
    for p in map(int,sys.argv[1:]):
        d=detect(p); print(p,'found',len(d),'expected',len(E[str(p)]))
