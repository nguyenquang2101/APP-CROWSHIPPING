"""Mix at 48 kHz. Frame boundaries always coincide with sample boundaries."""
import json,os,sys,subprocess,wave,math,textwrap
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
os.chdir(ROOT)
sys.path.insert(0,str(ROOT/'.python'))
import numpy as np
import imageio_ffmpeg
ff=imageio_ffmpeg.get_ffmpeg_exe()
probe=next(Path("node_modules/@remotion").glob("compositor-*/ffprobe*"),'ffprobe')
R=48000
FPS=30
Q=R//FPS
S=lambda t:round(t*R)
def seconds(p):
    return float(subprocess.check_output([str(probe),'-v','error','-show_entries','format=duration','-of','csv=p=0',str(p)]))
def read(p,speed=1):
    return np.frombuffer(subprocess.check_output([ff,'-v','error','-i',str(p),'-af',f'aresample={R},atempo={speed:.7f}','-ac','1','-ar',str(R),'-f','f32le','-']),dtype='<f4').copy()
def write(p,x):
    with wave.open(str(p),'wb') as fp:
        fp.setparams((1 if x.ndim==1 else 2,2,R,0,'NONE','NONE'))
        fp.writeframes((np.clip(x,-.998,.998)*32767).astype('<i2').tobytes())
def rms(x):return np.mean(x*x)**.5+1.e-10
def trim_normalize(x):
    pos=np.flatnonzero(abs(x)>.012)
    x=x[max(0,pos[0]-S(.045)):pos[-1]+S(.085)]
    x[:480]*=np.linspace(0,1,480)
    x[-384:]*=np.linspace(1,0,384)
    return x*(.134/rms(x))
def stamp(frame,srt=False):
    ms=round(frame/FPS*1000)
    if srt:return f'00:{ms//60000:02}:{ms//1000%60:02},{ms%1000:03}'
    return f'{ms//60000:02}:{ms//1000%60:02}'
def balanced(t):
    for phrase in ('sinh viên đi học','từ hiệu sách','140.000 đồng','quanh ga,','đến tay người nhận','giao lại, còn','hoặc gửi tại quầy','sinh viên vẫn','hệ thống ghi nhận'):
        place=t.find(phrase)
        if 21<place<67 and len(t)-place<=65:
            if phrase=='quanh ga,': place+=len(phrase)
            return t[:place].strip()+'\n'+t[place:].strip()
    if len(t)<=67:return t
    split=min((k for k,c in enumerate(t) if c==' '),key=lambda k:abs(len(t)*.5-k)-(6 if t[k-1] in ',.!?' else 0))
    return t[:split]+'\n'+t[split+1:]
story=json.loads(Path("story.json").read_text(encoding='utf-8-sig'))
timeline=[];captions=[];srt=[];src=[];voices=[];at=0
edge='--edge' in sys.argv
for i,scene in enumerate(story,1):
    lines=scene['lines']
    name=f'public/audio/scene-{i}'
    if edge:
        marks=json.loads(Path(name+'.json').read_text())['marks']
        raw=read(name+'.mp3');lengths=[len(l.get('speech',l['text']).split()) for l in lines]
        cuts=[0]+[S(marks[round(n*len(marks)/sum(lengths))][0]) for n in np.cumsum(lengths)[:-1]]+[len(raw)]
        chunks=[raw[a:b].copy() for a,b in zip(cuts,cuts[1:])]
    else:
        chunks=[read(f'review/takes/{i}-{j}.wav') for j in range(len(lines))]
    chunks=list(map(trim_normalize,chunks))
    duration=scene['seconds']*FPS
    available=duration*Q-S(.50)
    slack=available-sum(map(len,chunks))
    if slack<S(.16)*(len(chunks)-1) or slack>S(.55)*(len(chunks)-1):
        rate=sum(map(len,chunks))/(available-S(.30)*(len(chunks)-1))
        rate=max(.93,rate)
        for j,x in enumerate(chunks):
            write('review/adjust.wav',x)
            chunks[j]=trim_normalize(read('review/adjust.wav',rate))
    slack=available-sum(map(len,chunks))
    assert slack>=0, 'Lời bình vượt cảnh'
    voice=np.zeros(available,dtype='f')
    cues=[];cursor=0
    for j,(ln,x) in enumerate(zip(lines,chunks)):
        voice[cursor:cursor+len(x)]=x
        a=round(cursor/Q)+7;b=round((cursor+len(x))/Q)+7
        cues.append(a)
        captions.append(dict(start=at+a-2,end=at+min(duration-2,b+2),text=balanced(ln['text'])))
        cursor+=len(x)+slack//(len(chunks)-1)
    write(name+'.wav',voice)
    measured=seconds(name+'.wav')
    frames=round(measured*FPS)+15
    assert frames==duration
    print(i,measured,'s + 15 frames',frames,cues)
    timeline.append(dict(start=at,duration=frames,name=scene['title'],cues=cues))
    voices.append(np.pad(voice,(7*Q,8*Q)))
    src.append(stamp(at)+' – '+stamp(at+frames)+'   '+scene['title']+'\n'+' '.join(l['text'] for l in lines))
    at+=frames
for j,c in enumerate(captions):
    if j+1<len(captions):
        c['end']=min(c['end'],captions[j+1]['start'])
    srt.append(f"{j+1}\n{stamp(c['start'],True)} --> {stamp(c['end'],True)}\n{c['text']}\n")
Path("out/uniway-subtitles.srt").write_text('\n'.join(srt),encoding='utf-8')
Path("out/uniway-loi-binh.txt").write_text('\n\n'.join(src),encoding='utf-8')
Path("src/timeline.json").write_text(json.dumps(dict(total=at,scenes=timeline,captions=captions),ensure_ascii=False,indent=2),encoding='utf-8')

vo=np.concatenate(voices)
N=len(vo); music=np.zeros((N,2),dtype='f'); fx=np.zeros_like(music)
rng=np.random.default_rng(57)
def play(arr,at,wave,pan=0):
    n=max(0,min(len(wave),N-S(at)))
    if n:arr[S(at):S(at)+n]+=wave[:n,None]*np.array([math.sqrt(1-pan),math.sqrt(1+pan)])
def note(arr,t,f,d,amp,pan=0,attack=.02,decay=1.,bells=.07):
    u=np.arange(S(d))/R;a=u*2*math.pi*f
    env=(1-np.exp(-u/attack))*np.exp(-u/decay)*np.clip((d-u)/min(d*.25,.28),0,1)
    y=np.sin(a+.035*np.sin(u*13))+bells*np.sin(a*2.003)+bells*.42*np.sin(a*3.002)
    play(arr,t,y*amp*env,pan)
hz=lambda m:440*2**((m-69)/12)
# Soft felt keys, electric bass, brushed shaker and a four-note signature.
chords=[[38,54,57,61,64],[33,52,57,59,61],[35,50,54,57,61],[31,50,54,57,59],
        [38,52,54,57,61],[33,49,52,59,64],[35,50,54,57,62],[31,50,54,57,61]]
beat=60/96
for bar in range(42):
    t=bar*4*beat;ch=chords[bar%8]
    if bar==41:ch=chords[0]
    note(music,t,hz(ch[0]),2.8,.48,0,.07,1.4,.18)
    for k,p in enumerate(ch[1:]):
        note(music,t+.037*k,hz(p),3.65,.23,(k-1.5)*.35,.018,1.05,.14)
        note(music,t+.024*k,hz(p)*1.002,3.8,.12,-(k-1.5)*.37,.52,2.6,.15)
    if bar%4 in [0,2] and bar>1:
        for k,p in enumerate([ch[2],ch[4],ch[3],ch[1]]):
            note(music,t+beat*(.75+k*.78),hz(p+12),1,.105,(-1)**k*.4,.012,.45,.21)
    if 2<=bar<40:
        for k in range(8):
            u=np.arange(S(.115))/R; noise=rng.normal(size=len(u))
            sh=np.diff(noise,prepend=0)*np.exp(-u*47)*(.013 if k%2 else .006)
            play(music,t+k*beat*.5,sh,(-1)**k*.36)
        for k in [0,2.5]:
            u=np.arange(S(.32))/R
            play(music,t+k*beat,.26*np.sin(2*math.pi*(56*u-1.1*np.exp(-38*u)))*np.exp(-u*16)*np.minimum(1,u*500))
music*=rms(vo)/rms(music)*10**(-22/20)
music[:S(.45)]*=np.linspace(0,1,S(.45))[:,None]
music[-S(1.05):]*=np.linspace(1,0,S(1.05))[:,None]
def bell(t,ps,amp=.043):
    for k,p in enumerate(ps):note(fx,t+k*.105,hz(p),.88,amp,-.15+k*.13,.005,.22,.25)
def beep(t):
    for dt,f in [(0,1046.5),(.094,1318.5)]:note(fx,t+dt,f,.109,.035,.2,.003,.065)
def air(t,d):
    y=rng.normal(size=S(d)+39)
    v=np.convolve(y,np.hanning(40)/9,'valid')
    play(fx,t,v*np.sin(np.linspace(0,np.pi,len(v)))**2*.018,-.14)
for s in timeline[1:]:air(s['start']/30-.33,.58)
for t in [.58,1.18]:note(fx,t,495,.28,.022,.24,.025,.21)
air(4.3,2.8);bell(9.2,[74,78,81]);bell(32.65,[78,81]);beep(37.16)
bell(44.45,[78,81]);beep(46.7);bell(50.5,[81]);air(53,3.5)
beep(59.55);bell(62.3,[74,81]);bell(66.3,[81,85]);beep(69.22);bell(72.2,[74,78,81,86])
for t in [75,77.6,80.8,83.7]:bell(t,[78],.026)
bell(101.1,[74,78,81,86],.058)
# A very short early reflection eases the edges of the close-miked dry voice.
mix=music+fx+vo[:,None]
for ch,lag in enumerate([.036,.048]):mix[S(lag):,ch]+=vo[:-S(lag)]*.041
mix=.655*np.tanh(mix/.655)
write('public/audio/mix.wav',mix)
print('Voice %.1f dB, music %.1f dB, peak %.1f dB' % tuple(20*np.log10(x) for x in [rms(vo),rms(music),abs(mix).max()]))
