"""Decode the delivered file, verify both streams and create contact sheets for human review."""
from pathlib import Path
import sys,subprocess,json,os,hashlib
ROOT=Path(__file__).resolve().parents[1]
os.chdir(ROOT)
sys.path.insert(0,str(ROOT/'.python'))
import numpy as np
import imageio_ffmpeg
ff=imageio_ffmpeg.get_ffmpeg_exe()
probe=next(Path("node_modules/@remotion").glob("compositor-*/ffprobe*"),'ffprobe')
film=Path('out/uniway-supply-chain-explainer.mp4')
Path("review").mkdir(exist_ok=True)
meta=json.loads(subprocess.check_output([str(probe),'-v','error','-show_streams','-show_format','-of','json',str(film)]))
v=next(s for s in meta['streams'] if s['codec_type']=='video')
a=next(s for s in meta['streams'] if s['codec_type']=='audio')
timeline=json.loads(Path('src/timeline.json').read_text(encoding='utf-8'))
count=timeline['total'];secs=count/30
assert [v['codec_name'],v['width'],v['height'],v['avg_frame_rate'],int(v['nb_frames'])]==['h264',1920,1080,'30/1',count]
assert a['codec_name']=='aac' and a['channels']==2 and a['sample_rate']=='48000'
assert abs(float(v['duration'])-secs)<.034 and abs(float(a['duration'])-secs)<.034
print(v['codec_name'],v['width'],v['height'],v['avg_frame_rate'],v['duration'],v['nb_frames'],a['codec_name'],a['duration'],a['sample_rate'],a['channels'],flush=True)
def decode(*args):
    return subprocess.check_output([ff,'-loglevel','error','-nostdin','-i',str(film),*args])
# Inspect every frame, including wipes, not only the illustrated keyframes.
frames=np.frombuffer(decode('-an','-vf','scale=120:68:flags=area,format=gray','-pix_fmt','gray','-f','rawvideo','-'),dtype='uint8').reshape((-1,68,120))
assert len(frames)==count
black=np.flatnonzero((frames<17).mean((1,2))>.98)
assert not black.size,black
samples=np.frombuffer(decode('-vn','-ac','1','-ar','48000','-f','f32le','-'),dtype='<f4')[:round(48000*secs)]
rms=lambda a:float(10*np.log10(np.mean(a*a)+1e-12))
loud=[round(rms(samples[i:i+4800]),2) for i in range(0,len(samples)-4799,4800)]
assert min(loud)>-72 and max(abs(samples))<1
caps=timeline['captions'];assert all(0<=c['start']<c['end']<=count and len(c['text'].splitlines())<=2 for c in caps)
assert all(a['end']<=b['start'] for a,b in zip(caps,caps[1:]))
print(f"{count} frames, black {len(black)}, {len(caps)} captions, RMS {rms(samples):.2f} dBFS, peak {20*np.log10(max(abs(samples))):.2f} dBFS, minimum 100 ms {min(loud)} dBFS",flush=True)
summary=dict(duration=secs,width=1920,height=1080,fps=30,frames=count,video=v['codec_name'],audio=a['codec_name'],sampleRate=a['sample_rate'],channels=a['channels'],blackFrames=len(black),rmsDbfs=round(rms(samples),2),min100msDbfs=min(loud),captions=len(caps),bytes=film.stat().st_size,sha256=hashlib.sha256(film.read_bytes()).hexdigest())
Path('review/ffprobe.json').write_text(json.dumps(meta,indent=2),encoding='utf8')
Path('review/verification.json').write_text(json.dumps(summary,indent=2),encoding='utf8')
marks=[65,202,319,453,562,700,855,1018,1097,1164,1292,1393,1485,1632,1721,1796,1957,2051,2174,2279,2361,2464,2542,2684,2843,2993,3063,3121]
# Only the final MP4 is sampled. Four sheets of six and one of four.
select='+'.join('eq(n\\,'+str(m)+')' for m in marks)
decode('-an','-vf','select='+select+',scale=640:360:flags=lanczos,tile=2x3:padding=4:margin=4:color=0xAABDB5','-fps_mode','vfr','-y','review/sheet-%02d.png')
near=[s['start']+off for s in timeline['scenes'][1:] for off in [-10,-4,0,4,10]]
select='+'.join('eq(n\\,'+str(m)+')' for m in near)
decode('-an','-vf','select='+select+',scale=320:180,tile=5x6:padding=3:margin=2:color=0xD0E0D0','-fps_mode','vfr','-y','review/transitions.png')
print('28 keyframes + 30 transition frames',flush=True)
