"""Makes small photos bigger and sharper with AI before they go on the website.
  from upscale import Upscaler; im = Upscaler(cfg).better(im)
  py -X utf8 upscale.py photo.jpg out.jpg     try it on one photo

cfg comes from "photos" in config.json:
  wide, tall    a photo smaller than this is made bigger, up to 4 times
  strength      0 to 1, how much of the AI picture is used; the rest is the original
  minutes       the longest it may work in one go; photos left over wait for the next run
Faces are found first and stay as they are: on small faces the AI invents eyes and mouths."""
import pathlib, sys, time
from PIL import Image, ImageFilter
M = pathlib.Path(__file__).parent / 'models'
VERSION = 'a1'  # change this to make every photo again
class Upscaler:
    def __init__(s, cfg): s.c = {'wide': 2000, 'tall': 1500, 'strength': .8, 'minutes': 8} | (cfg or {}); s.t0 = time.time(); s.net = None; s.off = ''; s.done = 0
    def factor(s, w, h):  # 1 = big enough already
        f = max(s.c['wide'] / w, s.c['tall'] / h); return 1 if f <= 1.15 else min(4, f)
    def ready(s):
        if s.net or s.off: return bool(s.net)
        try:
            import cv2, numpy, onnxruntime as o; s.cv, s.np = cv2, numpy; s.net = o.InferenceSession(str(M / 'upscale-x4.onnx'), providers=['CPUExecutionProvider'])
        except Exception as e: s.off = f'photos were not made sharper: {type(e).__name__} {str(e)[:80]}'
        return bool(s.net)
    def late(s): return time.time() - s.t0 > s.c['minutes'] * 60
    def x4(s, im, T=256, P=16):  # in tiles, so a big photo does not fill the memory
        np = s.np; a = np.pad(np.asarray(im, np.float32) / 255, ((P, P), (P, P), (0, 0)), 'reflect'); H, W = im.height, im.width; out = np.zeros((H * 4, W * 4, 3), np.uint8)
        for y in range(0, H, T):
            for x in range(0, W, T):
                h, w = min(T, H - y), min(T, W - x); r = s.net.run(None, {'x': a[y:y + h + 2 * P, x:x + w + 2 * P].transpose(2, 0, 1)[None]})[0][0]
                out[y * 4:(y + h) * 4, x * 4:(x + w) * 4] = (r[:, P * 4:(P + h) * 4, P * 4:(P + w) * 4].clip(0, 1) * 255 + .5).astype(np.uint8).transpose(1, 2, 0)
        return Image.fromarray(out)
    def faces(s, im):  # looked for at three sizes, to catch the small ones at the back
        np, cv, L = s.np, s.cv, []
        for z in (1, 2, 3):
            w, h = im.width * z, im.height * z
            if w * h > 9e6 and z > 1: break
            _, f = cv.FaceDetectorYN.create(str(M / 'faces.onnx'), '', (w, h), .35, .3, 5000).detect(cv.cvtColor(np.asarray(im.resize((w, h), Image.BICUBIC)), cv.COLOR_RGB2BGR))
            if f is not None: L += [tuple(q[:4] / z) for q in f]
        return L
    def better(s, im):
        """returns the photo, bigger if it was too small; or None if it should be made another time"""
        im = im.convert('RGB'); f = s.factor(*im.size)
        if f == 1: return im
        if s.late() or not s.ready(): return None
        np = s.np; size = (round(im.width * f), round(im.height * f)); ai = s.x4(im).resize(size, Image.LANCZOS); plain = im.resize(size, Image.LANCZOS)
        m = np.full((im.height, im.width), s.c['strength'], np.float32)
        for x, y, w, h in s.faces(im):  # the smaller the face, the less AI
            k = s.c['strength'] * .75 * min(1, max(0, (w - 60) / 80)); v = np.full_like(m, 9); s.cv.ellipse(v, (round(float(x + w / 2)), round(float(y + h / 2))), (max(2, round(float(w * .72))), max(2, round(float(h * .72)))), 0, 0, 360, float(k), -1); m = np.minimum(m, v)
        m = Image.fromarray((m * 255).astype(np.uint8)).resize(size, Image.BICUBIC).filter(ImageFilter.GaussianBlur(3 * f)); s.done += 1
        return Image.composite(ai, plain.filter(ImageFilter.UnsharpMask(1.2 * f, 45, 2)), m)
if __name__ == '__main__':
    import json; im = Image.open(sys.argv[1]); u = Upscaler(json.loads((M.parent / 'config.json').read_text('utf8')).get('photos')); t = time.time(); r = u.better(im)
    print(u.off or f'{im.size} -> {r.size}, {time.time() - t:.0f} s, {len(u.faces(im.convert("RGB")))} faces kept' if u.done or u.off else 'big enough already'); r and r.save(sys.argv[2], quality=92)
