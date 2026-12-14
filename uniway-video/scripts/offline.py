"""Offline Vietnamese takes. Piper + VAIS1000, attribution in README."""
from pathlib import Path
import json, os, sys, wave, re, io
root=Path(__file__).resolve().parents[1]
os.chdir(root)
sys.path.insert(0,str(root/'.python'))
import numpy as np
from piper_tts import PiperVoice,SynthesisConfig
voice=PiperVoice.load("voices/vi_VN-vais1000-medium.onnx")
story=json.loads(Path("story.json").read_text(encoding='utf-8-sig'))
Path("review/takes").mkdir(exist_ok=True,parents=True)
for idx,s in enumerate(story,1):
    total=0
    for j,l in enumerate(s['lines']):
        path=f"review/takes/{idx}-{j}.wav"
        if len(sys.argv)>1 and f'{idx}-{j}' not in sys.argv:continue
        parts=re.split(r'(?<=[.!?])\s+',l.get('speech',l['text']))
        # Separate natural pauses. Use the same pronunciation of UniWay in the two brand lines.
        with wave.open(path,'wb') as f:
            f.setparams((1,2,22050,0,'NONE','NONE'))
            for k,part in enumerate(parts):
                if k: f.writeframes(b'\0\0'*int(22050*(.22 if idx!=7 else .29)))
                if idx==7 and j==3 and k==0:
                    # Reprise of the same three syllables from the opening.
                    with wave.open('review/takes/1-2.wav','rb') as first:
                        word=np.frombuffer(first.readframes(int(22050*.855)),'<i2').astype('f')
                    word[-230:]*=np.linspace(1,0,230)
                    f.writeframes(word.astype('<i2').tobytes())
                    continue
                tmp=io.BytesIO()
                with wave.open(tmp,'wb') as out:
                    voice.synthesize_wav(part,out,syn_config=SynthesisConfig(length_scale=1.14 if (idx,j)!=(7,3) else 1.29,noise_scale=.40,noise_w_scale=.26))
                tmp.seek(0)
                with wave.open(tmp,'rb') as raw:
                    x=np.frombuffer(raw.readframes(raw.getnframes()),'<i2').astype('f')
                x[:128]*=np.linspace(0,1,128);x[-128:]*=np.linspace(1,0,128)
                f.writeframes(x.astype('<i2').tobytes())
        with wave.open(path) as f:
            n=f.getnframes()/f.getframerate()
        total+=n
        print(f'{idx}-{j}  {n:.2f} s',end='  ')
    print(f"Total {total:.2f} / {s['seconds']-0.5} s",flush=True)
