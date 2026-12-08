"""Build per-ayah highlight rectangles (line by line) from detected end-of-ayah markers."""
import sys, json; sys.path.insert(0,'/private/tmp/claude-502/s/419946466548/scratchpad/scripts')
from common import *
E=json.load(open(SP+'/expected.json'))
M={r['page']:r for r in json.load(open(SP+'/markers.json'))}
NL=15
def line_grid(im):
    """fit 15 equally spaced line centres to the row ink profile; return centres, pitch, per-line x extents"""
    k=ink(im); H,W=k.shape
    prof=cv2.GaussianBlur(k.sum(1).astype(np.float32).reshape(-1,1),(1,31),0).ravel()
    best=(-1,0,0)
    for pitch in np.arange(H/15.6,H/14.4,0.5):
        for c0 in np.arange(pitch*0.3,pitch*0.8,1.0):
            cs=(c0+pitch*np.arange(NL)).astype(int)
            if cs[-1]>=H: continue
            sc=prof[cs].sum()
            if sc>best[0]: best=(sc,c0,pitch)
    _,c0,pitch=best
    cs=c0+pitch*np.arange(NL)
    ext=[]
    for c in cs:
        band=k[int(max(0,c-pitch*0.3)):int(min(H,c+pitch*0.3))]
        xs=np.where(band.sum(0)>0)[0]
        ext=ext+[(int(xs.min()),int(xs.max())) if len(xs) else (0,W-1)]
    return cs,pitch,ext
def build(p, title_on_prev=False):
    im=load(p); H,W=im.shape[:2]
    cs,pitch,ext=line_grid(im)
    mk=M[p]; r=26*mk['scale']   # marker half-width in px
    marks=[(x,y) for x,y,_ in mk['markers']]
    li=lambda y:int(np.argmin(abs(cs-y)))
    marks=sorted(marks,key=lambda t:(li(t[1]),-t[0]))
    issues=[]
    if mk['status']!='ok': issues.append('marker count %d != %d'%(mk['found'],mk['expected']))
    L=min(e[0] for e in ext); R=max(e[1] for e in ext)   # justified text block
    cur_line, cur_x = 0, R
    out=[]; title_lines=[]
    for i,(s,a) in enumerate(E[str(p)]):
        if i>=len(marks): break
        if a==1:
            if cur_x < R-5: cur_line+=1; cur_x=R
            skip = 1 if s==9 else 2
            if i==0 and title_on_prev: skip -= 1   # surah title printed at the bottom of the previous page
            title_lines += list(range(cur_line,cur_line+skip)); cur_line+=skip
        mx,my=marks[i]; ml=li(my)
        if ml<cur_line: issues.append('ayah %d:%d marker above its start line'%(s,a)); 
        end_x=mx-r
        rects=[]
        for ln in range(cur_line,ml+1):
            x2 = cur_x if ln==cur_line else R
            x1 = end_x if ln==ml else L
            y1=cs[ln]-pitch/2; y2=cs[ln]+pitch/2
            if x2-x1>4: rects.append((round(x1),round(max(0,y1)),round(x2),round(min(H,y2))))
        out.append(dict(s=s,a=a,rects=rects))
        cur_line, cur_x = ml, end_x
        y1=int(cs[ml]-pitch*0.3); y2=int(cs[ml]+pitch*0.3); kk=ink(im)[y1:y2, int(L):max(int(L),int(end_x)-4)]
        if end_x-L < 0.04*W or kk.sum() < 40: cur_line, cur_x = ml+1, R
    # checks: page must end at the last line, every non-title line covered
    title_bottom = cur_line==NL-1 and str(p+1) in E and E[str(p+1)][0][1]==1
    if cur_line!=NL and not title_bottom and mk['status']=='ok': issues.append('page does not end at line 15 (cursor line %d)'%cur_line)
    if title_bottom: title_lines.append(NL-1)
    return dict(title_bottom=title_bottom,page=p,w=W,h=H,pitch=round(pitch,1),title_lines=title_lines,issues=issues,ayahs=out)
if __name__=='__main__':
    pages=list(map(int,sys.argv[1:])) or sorted(M)
    res=[]; prev_tb=False
    for p in pages:
        r=build(p, title_on_prev=prev_tb); res.append(r); prev_tb=r['title_bottom']
    if len(pages)>100: json.dump(res,open(SP+'/regions.json','w'))
    bad=[r for r in res if r['issues']]
    for r in bad[:40]: print(r['page'],r['issues'])
    print('pages with issues:',len(bad),'/',len(res))
