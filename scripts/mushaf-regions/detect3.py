import sys, json, os; sys.path.insert(0,'/private/tmp/claude-502/s/419946466548/scratchpad/scripts')
from common import *
from detect import make_template
from multiprocessing import Pool
E=json.load(open(SP+'/expected.json'))
T=[make_template(50,(640,175,725,245)), make_template(14,(40,190,120,250)), make_template(596,(40,1190,120,1262))]
SCALES=[0.70,0.75,0.8,0.85,0.9,0.95,1.0,1.05,1.1,1.15]
OUT=SP+'/markers.jsonl'
def resp(g,t,m,sc):
    tt=cv2.resize(t,None,fx=sc,fy=sc,interpolation=cv2.INTER_AREA); mm=cv2.resize(m,None,fx=sc,fy=sc,interpolation=cv2.INTER_NEAREST)
    r=cv2.matchTemplate(g,tt,cv2.TM_CCOEFF_NORMED,mask=mm); r=np.nan_to_num(r,nan=0,posinf=0,neginf=0)
    return r.astype(np.float32),tt.shape
def peaks(r,shape,thr):
    h,w=shape; k=max(3,int(0.6*w))|1
    mx=cv2.dilate(r,np.ones((k,k),np.uint8))
    ys,xs=np.where((r>=thr)&(r==mx))
    return [(x+w/2,y+h/2,float(r[y,x])) for y,x in zip(ys,xs)]
def nms(pts,dist):
    keep=[]
    for x,y,s in sorted(pts,key=lambda t:-t[2]):
        if all(abs(x-kx)>dist or abs(y-ky)>dist for kx,ky,_ in keep): keep.append((x,y,s))
    return keep
def run(p):
    g=cv2.cvtColor(load(p),cv2.COLOR_BGR2GRAY); n=len(E[str(p)])
    best=(-1,0,1.0); cache={}
    for ti,(t,m) in enumerate(T):
        for sc in SCALES:
            r,sh=resp(g,t,m,sc); cache[(ti,sc)]=(r,sh)
            top=sorted([s for *_,s in nms(peaks(r,sh,0.35),0.6*sh[1])],reverse=True)[:n]
            score=sum(top)/max(n,1)
            if score>best[0]: best=(score,ti,sc)
    _,ti,sc=best; log=[]
    near=[k for k in cache if abs(k[1]-sc)<0.06]
    for th in [0.55,0.5,0.45,0.4]:
        pts=[]
        for k in near: pts+=peaks(*cache[k],th)
        pk=nms(pts,0.6*T[ti][0].shape[1]*sc); log.append((th,len(pk)))
        if len(pk)>=n: break
    status='ok' if len(pk)==n else ('more' if len(pk)>n else 'fewer')
    if len(pk)>n: pk=sorted(pk,key=lambda t:-t[2])[:n]
    return dict(page=p,expected=n,found=len(pk),status=status,tpl=ti,scale=sc,thr=th,log=log,
                markers=[(round(x,1),round(y,1),round(s,3)) for x,y,s in pk])
if __name__=='__main__':
    done=set()
    if os.path.exists(OUT): done={json.loads(l)['page'] for l in open(OUT)}
    pages=[p for p in range(3,605) if p not in done]
    with Pool(4) as pool, open(OUT,'a') as f:
        for i,r in enumerate(pool.imap_unordered(run,pages)):
            f.write(json.dumps(r)+'\n'); f.flush()
            if i%50==0: print(i,flush=True)
    res=sorted([json.loads(l) for l in open(OUT)],key=lambda r:r['page'])
    json.dump(res,open(SP+'/markers.json','w'))
    for r in res:
        if r['status']!='ok': print(r['page'],r['expected'],r['found'],r['status'],r['tpl'],r['scale'],r['log'])
    print('pages ok:',sum(r['status']=='ok' for r in res),'/',len(res),' markers:',sum(r['found'] for r in res),'/',sum(r['expected'] for r in res))
