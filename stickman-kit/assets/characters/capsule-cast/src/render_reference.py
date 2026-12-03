"""Reference renderer used to draw the Capsule Cast. Pure Python, no deps.
figure(pose, side, cfg, pose_name) returns SVG markup in a 300x600 box, ground at y=560."""
import json, math, copy
OUT="/home/claude/canvas/project/"
FG="#ECEFF1"; BG="#2E3841"; FLOOR="#20272E"; INK="#1A2026"
BASE={
 "Walking":dict(head=(166,94),neck=(160,142),hip=(150,320),sh=(158,158),
   arms=[[(126,234),(104,300)],[(186,236),(218,294)]],
   legs=[[(128,440),(98,560)],[(186,428),(216,556)]]),
 "Startled":dict(head=(128,104),neck=(138,150),hip=(156,324),sh=(140,164),
   arms=[[(96,118),(82,58)],[(190,116),(216,60)]],
   legs=[[(130,442),(110,560)],[(186,440),(208,560)]]),
}
STAND=dict(head=(150,92),neck=(150,142),hip=(150,320),sh=(150,158),
   arms=[[(114,238),(106,318)],[(186,238),(194,318)]],
   legs=[[(132,440),(124,560)],[(168,440),(176,560)]])
def L(a,b,w,c=FG): return f'<line x1="{a[0]:.1f}" y1="{a[1]:.1f}" x2="{b[0]:.1f}" y2="{b[1]:.1f}" stroke="{c}" stroke-width="{w}" stroke-linecap="round"/>'
def C(p,r,c=FG,extra=""): return f'<circle cx="{p[0]:.1f}" cy="{p[1]:.1f}" r="{r}" fill="{c}"{extra}/>'
def add(a,d): return (a[0]+d[0],a[1]+d[1])

def eyes(h,side,style,r=40):
    x,y=h; xs=[x+r*0.35] if side else [x-r*0.33,x+r*0.33]
    s=""
    for ex in xs:
        if style=="dot": s+=C((ex,y-2),4.5,INK)
        elif style=="big": s+=C((ex,y-2),6.5,INK)
        elif style=="sleepy": s+=f'<rect x="{ex-6}" y="{y-2}" width="12" height="4" rx="2" fill="{INK}"/>'
        elif style=="wide": s+=C((ex,y-3),8,INK)+C((ex,y-3),2.5,FG)
        elif style=="pin": s+=f'<circle cx="{ex}" cy="{y-3}" r="8" fill="none" stroke="{INK}" stroke-width="3"/>'+C((ex,y-3),2,INK)
    return s

def figure(p,side,cfg,pose):
    r=cfg.get("head_r",40)
    h=p["head"]; n=p["neck"]; hip=p["hip"]
    back=cfg["back"](p,side,pose) if cfg.get("back") else ""
    s=back
    # legs
    for k,f in p["legs"]:
        s+=L(hip,k,24,cfg.get("leg",FG))+L(k,f,22,cfg.get("leg",FG))
        if cfg.get("shoe"): s+=f'<ellipse cx="{f[0]+(6 if side else 0):.1f}" cy="{f[1]+4:.1f}" rx="20" ry="11" fill="{cfg["shoe"]}"/>'
    s+=L(n,hip,cfg.get("torso_w",46),cfg.get("torso",FG))
    if cfg.get("mid"): s+=cfg["mid"](p,side,pose)
    for e,hd in p["arms"]:
        sl=cfg.get("sleeve",FG)
        s+=L(p["sh"],e,24,sl)+L(e,hd,22,sl)
        if sl!=FG: s+=C(hd,12)
    s+=C(h,r)
    st=cfg["eyes_startled"] if pose=="Startled" else cfg["eyes"]
    s+=eyes(h,side,st,r)
    if cfg.get("front"): s+=cfg["front"](p,side,pose)
    return s

# ---- characters
def hood_back(p,side,pose):
    h=p["head"]; return C(add(h,(-10 if side else 0,6)),52,"#A8B8C6")
def hood_mid(p,side,pose):
    n=p["neck"]; s=""
    if not side:
        s+=L(add(n,(-10,4)),add(n,(-12,40)),4,FG)+L(add(n,(10,4)),add(n,(12,40)),4,FG)
    s+=f'<rect x="{p["hip"][0]-28}" y="{p["hip"][1]-70}" width="56" height="26" rx="10" fill="#93A4B3"/>' if not side else ""
    return s
def hood_front(p,side,pose):
    if pose=="Idle":
        hd=p["arms"][1][1]; return f'<rect x="{hd[0]-14}" y="{hd[1]-26}" width="20" height="34" rx="4" fill="{INK}"/><rect x="{hd[0]-11}" y="{hd[1]-23}" width="14" height="24" rx="2" fill="#E0A458"/>'
    if pose=="Startled":
        return f'<rect x="200" y="560" width="34" height="9" rx="3" fill="{INK}" transform="rotate(-8 217 564)"/>'
    return ""

def neat_front(p,side,pose):
    x,y=p["head"]; n=p["neck"]
    if side:
        hair=f'<path d="M{x-40} {y-4} C{x-40} {y-48} {x+30} {y-54} {x+40} {y-18} C{x+20} {y-26} {x-10} {y-30} {x-26} {y-10} Z" fill="#C9B79C"/>'
        gl=f'<circle cx="{x+14}" cy="{y-2}" r="11" fill="none" stroke="{INK}" stroke-width="3"/><line x1="{x+3}" y1="{y-4}" x2="{x-26}" y2="{y-8}" stroke="{INK}" stroke-width="3"/>'
    else:
        hair=f'<path d="M{x-40} {y-2} C{x-42} {y-50} {x+42} {y-52} {x+40} {y-6} C{x+30} {y-28} {x-2} {y-30} {x-12} {y-22} C{x-20} {y-16} {x-30} {y-12} {x-40} {y-2} Z" fill="#C9B79C"/>'
        gl=f'<circle cx="{x-13}" cy="{y-2}" r="11" fill="none" stroke="{INK}" stroke-width="3"/><circle cx="{x+13}" cy="{y-2}" r="11" fill="none" stroke="{INK}" stroke-width="3"/><line x1="{x-2}" y1="{y-3}" x2="{x+2}" y2="{y-3}" stroke="{INK}" stroke-width="3"/>'
    tie=""
    if not side:
        hp=p["hip"]; t=(n[0]*0.55+hp[0]*0.45, n[1]*0.55+hp[1]*0.45)
        tie=f'<polygon points="{n[0]-7},{n[1]+4} {n[0]+7},{n[1]+4} {t[0]+9},{t[1]} {t[0]},{t[1]+14} {t[0]-9},{t[1]}" fill="#D98E73"/>'
    else:
        tie=f'<polygon points="{n[0]+14},{n[1]+6} {n[0]+22},{n[1]+8} {n[0]+30},{n[1]+70} {n[0]+20},{n[1]+66}" fill="#D98E73"/>'
    return tie+hair+gl

def kid_back(p,side,pose):
    x,y=p["head"]; hp=p["hip"]; n=p["neck"]
    bx=(n[0]+hp[0])/2-(36 if side else 0); by=(n[1]+hp[1])/2
    pack=f'<rect x="{bx-34}" y="{by-50}" width="68" height="96" rx="20" fill="#8FB5A0"/>' if (side or pose=="Startled") else ""
    bun=C((x-(30 if side else 0),y-48),18)
    return pack+bun
def kid_front(p,side,pose):
    s=""
    if not side and pose!="Startled":
        for e,hd in [] : pass
        sh=p["sh"]; s+=L(add(sh,(-20,6)),add(p["hip"],(-26,-60)),7,"#8FB5A0")+L(add(sh,(20,6)),add(p["hip"],(26,-60)),7,"#8FB5A0")
    x,y=p["head"]
    s+=f'<ellipse cx="{x-(14 if not side else -14)}" cy="{y+14}" rx="7" ry="4" fill="#E3A8A0" opacity="0.9"/>' if not side else f'<ellipse cx="{x+22}" cy="{y+14}" rx="7" ry="4" fill="#E3A8A0"/>'
    if not side: s+=f'<ellipse cx="{x+14}" cy="{y+14}" rx="7" ry="4" fill="#E3A8A0"/>'
    return s

def jit_front(p,side,pose):
    x,y=p["head"]
    pts=[]
    for i in range(9):
        a=math.radians(200+i*17.5); rr=40 if i%2==0 else 60
        pts.append((x+math.cos(a)*rr,y+math.sin(a)*rr))
    hair='<polygon points="'+" ".join(f"{a:.1f},{b:.1f}" for a,b in pts)+f' {x+38},{y-10} {x-38},{y-10}" fill="#D7DCB5"/>'
    s=hair
    s+=L((x-20,y-20),(x-8,y-23),3,INK)+L((x+8,y-23),(x+20,y-20),3,INK) if not side else L((x+6,y-21),(x+22,y-24),3,INK)
    if pose!="Walking":
        for hd in [a[1] for a in p["arms"]]:
            s+=L(add(hd,(-30,-8)),add(hd,(-40,-12)),3,"#AEB9C2")+L(add(hd,(28,-6)),add(hd,(38,-10)),3,"#AEB9C2")
    else:
        s+=L((x-56,y+6),(x-70,y+2),3,"#AEB9C2")+L((x-58,y+20),(x-72,y+20),3,"#AEB9C2")
    return s

def elder_back(p,side,pose):
    x,y=p["head"]; return C((x-(36 if side else 0),y-(18 if side else 40)),20,"#D9D4CC")
def elder_front(p,side,pose):
    x,y=p["head"]; s=""
    s+=f'<path d="M{x-40} {y-6} C{x-38} {y-46} {x+38} {y-46} {x+40} {y-6} C{x+20} {y-24} {x-20} {y-24} {x-40} {y-6} Z" fill="#D9D4CC"/>' if not side else f'<path d="M{x-40} {y+6} C{x-46} {y-42} {x+24} {y-56} {x+40} {y-14} C{x+12} {y-26} {x-16} {y-24} {x-28} {y+8} Z" fill="#D9D4CC"/>'
    if pose=="Startled":
        s+=L((60,566),(250,548),8,"#C9B79C")
    else:
        hd=p["arms"][1][1]; s+=L(hd,(hd[0]+10,560),8,"#C9B79C")+f'<path d="M{hd[0]-14} {hd[1]-8} Q{hd[0]} {hd[1]-22} {hd[0]+6} {hd[1]}" stroke="#C9B79C" stroke-width="8" fill="none" stroke-linecap="round"/>'
    # cardigan buttons
    if not side:
        n=p["neck"]; hp=p["hip"]
        for t in (0.35,0.55,0.75): s+=C((n[0]+(hp[0]-n[0])*t,n[1]+(hp[1]-n[1])*t),3.5,"#7C6E8E")
    return s

def nb_back(p,side,pose):
    n=p["neck"]; hp=p["hip"]; sh=p["sh"]
    kx=(p["legs"][0][0][0]+p["legs"][1][0][0])/2; ky=(p["legs"][0][0][1]+p["legs"][1][0][1])/2+10
    w=(110 if pose=="Startled" else 86) if not side else 74
    return f'<path d="M{sh[0]-34} {sh[1]-6} L{sh[0]+34} {sh[1]-6} L{kx+w/2+8} {ky} L{kx-w/2-8} {ky} Z" fill="#A7AFB5" stroke="#A7AFB5" stroke-width="14" stroke-linejoin="round"/>'
def nb_front(p,side,pose):
    x,y=p["head"]
    off=12 if side else 0
    s=f'<rect x="{x-48+off}" y="{y-12}" width="96" height="16" rx="6" fill="#8E9A86"/>'
    s+=f'<path d="M{x-32+off*0.5} {y-10} C{x-30} {y-56} {x+30} {y-56} {x+32+off*0.5} {y-10} Z" fill="#8E9A86"/>'
    s+=f'<rect x="{x-38+off*0.3}" y="{y+4}" width="{76}" height="11" fill="{INK}" opacity="0.55"/>'
    if pose=="Startled":
        s+=(C((x+14,y+9),3.5,FG) if side else C((x-13,y+9),3.5,FG)+C((x+13,y+9),3.5,FG))
    if not side:
        n=p["neck"]; s+=L(n,(n[0],n[1]+150),3,"#8A939A")
    return s

def poses_for(key):
    P={"Idle":copy.deepcopy(STAND),"Walking":copy.deepcopy(BASE["Walking"]),"Startled":copy.deepcopy(BASE["Startled"])}
    if key=="hood":
        I=P["Idle"]; I["head"]=(150,104); I["neck"]=(150,150); I["sh"]=(150,166)
        I["arms"][1]=[(184,262),(164,212)]; I["arms"][0]=[(118,250),(116,318)]
        W=P["Walking"]; W["head"]=(178,108); W["neck"]=(168,150); W["sh"]=(164,166)
    if key=="neat":
        I=P["Idle"]; I["arms"]=[[(124,238),(124,318)],[(176,238),(176,318)]]; I["legs"]=[[(140,440),(138,560)],[(160,440),(162,560)]]
        I["head"]=(150,86)
    if key=="kid":
        I=P["Idle"]; I["arms"][1]=[(212,170),(232,104)]
    if key=="jit":
        I=P["Idle"]; I["sh"]=(150,150); I["arms"]=[[(112,250),(178,214)],[(188,250),(122,214)]]
        I["legs"]=[[(140,440),(150,560)],[(160,440),(150,558)]]
        I["legs"]=[[(136,440),(140,560)],[(164,440),(160,560)]]
        I["head"]=(150,90)
    if key=="elder":
        for k,(dx,dy) in {"Idle":(0,16),"Walking":(22,18)}.items():
            Q=P[k]; Q["head"]=add(Q["head"],(dx,dy)); Q["neck"]=add(Q["neck"],(dx*0.6,dy*0.6)); Q["sh"]=add(Q["sh"],(dx*0.5,dy*0.5))
        P["Idle"]["arms"][1]=[(186,250),(206,320)]
        P["Walking"]["arms"][1]=[(200,246),(226,312)]
    if key=="nb":
        I=P["Idle"]; I["arms"]=[[(112,240),(128,312)],[(188,240),(172,312)]]
        W=P["Walking"]; W["arms"]=[[(150,240),(166,312)],[(170,240),(184,310)]]
    return P

CAST=[
 ("Cast01NightShift","07 · Night-shift","Slouched, sleepy eyes, hoodie up, always holding a phone. Drops it when startled.","hood",
   dict(torso="#A8B8C6",sleeve="#A8B8C6",torso_w=56,eyes="sleepy",eyes_startled="wide",back=hood_back,mid=hood_mid,front=hood_front)),
 ("Cast02Neat","08 · The Neat One","Upright, side-parted hair, glasses and a tie. Stands too straight. Pinprick eyes when scared.","neat",
   dict(eyes="dot",eyes_startled="pin",front=neat_front)),
 ("Cast03Kid","09 · Little One","A smaller body with a bigger head, a hair bun, a backpack, bright sneakers and a friendly wave.","kid",
   dict(eyes="big",eyes_startled="wide",shoe="#E6C36A",back=kid_back,front=kid_front,scale=0.8)),
 ("Cast04Jittery","10 · Jittery","Spiky hair and raised brows. Hugs themself, and shakes all the time.","jit",
   dict(eyes="wide",eyes_startled="pin",front=jit_front)),
 ("Cast05Elder","11 · The Elder","Hunched, with a bun, a cardigan and a walking cane. The cane clatters to the floor when startled.","elder",
   dict(torso="#B7A8C9",sleeve="#B7A8C9",torso_w=52,eyes="sleepy",eyes_startled="wide",back=elder_back,front=elder_front)),
 ("Cast06Neighbour","12 · The Neighbour","A long coat, hands in pockets and a bucket hat shading the eyes. Friendly or not? Unclear.","nb",
   dict(torso="#A7AFB5",sleeve="#A7AFB5",eyes="none",eyes_startled="none",mid=nb_back,front=nb_front)),
]
