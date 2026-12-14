"""Generate each scene in one continuous take. Cache only complete MP3s."""
import os, sys, asyncio, json, pathlib, hashlib
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
os.chdir(ROOT)
sys.path.insert(0,str(ROOT/'.python'))
import edge_tts
voice=os.getenv('VOICE','vi-VN-HoaiMyNeural')
async def main():
    for idx,scene in enumerate(json.loads(Path("story.json").read_text(encoding='utf-8-sig')),1):
        phrases=[x.get('speech',x['text']) for x in scene['lines']]
        script=' '.join(phrases)
        key=hashlib.sha256((script+voice+'+5%').encode()).hexdigest()
        base=Path(f'public/audio/scene-{idx}')
        existing=base.with_suffix('.json')
        if existing.exists() and json.loads(existing.read_text())['key']==key and base.with_suffix('.mp3').is_file():
            continue
        print('Tạo lời đọc',idx,voice,flush=True)
        mp3=bytearray()
        marks=[]
        async for chunk in edge_tts.Communicate(script,voice,rate='+5%',boundary='WordBoundary',receive_timeout=28).stream():
            if chunk['type']=='audio': mp3.extend(chunk['data'])
            elif chunk['type']=='WordBoundary':marks.append([chunk['offset']/1e7,chunk['text']])
        if len(mp3)<25000: raise ValueError('Chưa nhận đủ dữ liệu âm thanh')
        base.with_suffix('.mp3').write_bytes(mp3)
        existing.write_text(json.dumps(dict(key=key,voice=voice,marks=marks)),encoding='utf-8')
        print(len(mp3),len(marks),'từ',flush=True)
        await asyncio.sleep(.65)
if __name__=='__main__':asyncio.run(main())
