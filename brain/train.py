"""Trains Autio from nothing (random numbers) on the sentences from data.py.

    python train.py            # about 25 minutes on 4 CPU cores
    python train.py --eval     # score the saved model on eval/dev.txt
    python train.py --eval test

Needs torch and numpy. The result is app/src/core/autio/autio.bin, which the app runs by
itself (app/src/core/autio/net.mjs), with no Python and no internet.

The model is a small transformer. It reads the artist's words and writes a program such as
"VOL [3..4] UP SMALL", where [3..4] points at words in the sentence.
"""

import json
import multiprocessing as mp
import random
import re
import struct
import sys
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

import data

HERE = Path(__file__).parent
OUT = HERE.parent / "app/src/core/autio/autio.bin"
DIM, HEADS, FF, ENC, DEC = 128, 4, 320, 3, 2
BUCKETS, GRAMS = 6000, 14  # hashed letter groups, so typos and unseen names still land close by
MAXSRC, MAXOUT = 48, 32
SPECIAL = ["PAD", "BOS", "EOS", ";", "PTR"]  # PTR is followed by a start and an end word
VOCAB = SPECIAL + [w for w in data.vocab() if w != ";"]
VID = {w: i for i, w in enumerate(VOCAB)}
V = len(VOCAB)

TOKEN = re.compile(r"\d+(?:\.\d+)?|[a-z]+(?:'[a-z]+)*|[^\sa-z0-9]")


# --- must match app/src/core/autio/words.mjs exactly ---
def fnv(s):
    h = 2166136261
    for b in s.encode("utf-8"):
        h = ((h ^ b) * 16777619) & 0xFFFFFFFF
    return h


def words(text):
    return [(m.group(), m.start(), m.end()) for m in TOKEN.finditer(text.lower())][:MAXSRC]


CACHE = {}


def features(w):
    f = CACHE.get(w)
    if f is None:
        plain = w.replace("'", "")
        if plain[:1].isdigit():
            parts = ["#num", "#dec" if "." in plain else f"#len{len(plain)}"] + (["=808"] if plain == "808" else [])
        else:
            s = f"<{plain}>"
            parts = ["=" + plain] + [s[i:i + 3] for i in range(len(s) - 2)] + [s[i:i + 4] for i in range(len(s) - 3)]
        f = [1 + fnv(p) % (BUCKETS - 1) for p in parts[:GRAMS]]
        CACHE[w] = f
    return f


def encode(text, prog, rng=None):
    """-> feature ids [n, GRAMS], mixer flags [n], targets"""
    ws = words(text)
    if not ws:
        return None
    out, flag = [], [0] * len(ws)
    for p in prog:
        if isinstance(p, tuple):
            idx = [i for i, (_, a, b) in enumerate(ws) if a < p[1] and b > p[0]]
            if not idx:
                return None
            out += [VID["PTR"], V + idx[0], V + idx[-1]]
            # The app marks words that match a mixer track. Usually, not always.
            if rng and not text[p[0]:p[1]].strip()[:1].isdigit() and rng.random() < 0.6:
                for i in idx:
                    flag[i] = 1
        else:
            out.append(VID[p])
    if rng and rng.random() < 0.12:
        flag[rng.randrange(len(ws))] = 1
    out.append(VID["EOS"])
    return ([features(w) for w, _, _ in ws], flag, out) if len(out) < MAXOUT else None


class Block(nn.Module):
    def __init__(self, cross):
        super().__init__()
        self.n1, self.n2 = nn.LayerNorm(DIM), nn.LayerNorm(DIM)
        self.qkv, self.o = nn.Linear(DIM, 3 * DIM), nn.Linear(DIM, DIM)
        self.a, self.b = nn.Linear(DIM, FF), nn.Linear(FF, DIM)
        self.cross = cross
        if cross:
            self.n3 = nn.LayerNorm(DIM)
            self.cq, self.ckv, self.co = nn.Linear(DIM, DIM), nn.Linear(DIM, 2 * DIM), nn.Linear(DIM, DIM)
        self.drop = nn.Dropout(0.1)

    @staticmethod
    def split(x):
        return x.view(x.shape[0], x.shape[1], HEADS, -1).transpose(1, 2)

    def attend(self, q, k, v, mask=None, causal=False):
        y = F.scaled_dot_product_attention(self.split(q), self.split(k), self.split(v), attn_mask=mask, is_causal=causal)
        return y.transpose(1, 2).flatten(2)

    def forward(self, x, mask=None, mem=None):
        q, k, v = self.qkv(self.n1(x)).chunk(3, -1)
        x = x + self.drop(self.o(self.attend(q, k, v, None if self.cross else mask, self.cross)))
        if self.cross:
            k, v = self.ckv(mem).chunk(2, -1)
            x = x + self.drop(self.co(self.attend(self.cq(self.n3(x)), k, v, mask)))
        return x + self.drop(self.b(F.relu(self.a(self.n2(x)))))


class Autio(nn.Module):
    def __init__(self):
        super().__init__()
        self.grams = nn.Embedding(BUCKETS, DIM, padding_idx=0)
        self.flag = nn.Embedding(2, DIM)
        self.pos, self.opos = nn.Embedding(MAXSRC, DIM), nn.Embedding(MAXOUT, DIM)
        self.tok = nn.Embedding(V, DIM)
        self.enc = nn.ModuleList(Block(False) for _ in range(ENC))
        self.dec = nn.ModuleList(Block(True) for _ in range(DEC))
        self.en, self.dn = nn.LayerNorm(DIM), nn.LayerNorm(DIM)
        self.head, self.pq, self.pk = nn.Linear(DIM, V), nn.Linear(DIM, DIM), nn.Linear(DIM, DIM)
        self.cp = nn.Linear(DIM, DIM)  # a pointed-at word, fed back in
        for n, p in self.named_parameters():
            if "grams" in n or "pos" in n or "tok" in n or "flag" in n:
                nn.init.normal_(p, std=0.05)
        with torch.no_grad():
            self.grams.weight[0] = 0
        self.drop = nn.Dropout(0.1)

    def encode(self, g, flag):
        n = (g > 0).sum(-1, keepdim=True).clamp(min=1).sqrt()
        x = self.grams(g).sum(2) / n + self.flag(flag) + self.pos.weight[:g.shape[1]]
        mask = (g[:, :, 0] > 0)[:, None, None, :]
        x = self.drop(x)
        for b in self.enc:
            x = b(x, mask)
        return self.en(x), mask

    def decode(self, mem, mask, prev):
        is_ptr = prev >= V
        e = self.tok(prev.masked_fill(is_ptr, 0))
        at = (prev - V).clamp(min=0)
        c = self.cp(mem).gather(1, at[..., None].expand(-1, -1, DIM))
        x = torch.where(is_ptr[..., None], c, e) + self.opos.weight[:prev.shape[1]]
        x = self.drop(x)
        for b in self.dec:
            x = b(x, mask, mem)
        x = self.dn(x)
        ptr = self.pq(x) @ self.pk(mem).transpose(1, 2) / DIM ** 0.5
        ptr = ptr.masked_fill(~mask[:, 0], -1e4)
        return torch.cat([self.head(x), ptr], -1)


def collate(rows):
    n, m = max(len(r[0]) for r in rows), max(len(r[2]) for r in rows)
    g, fl = np.zeros((len(rows), n, GRAMS), np.int64), np.zeros((len(rows), n), np.int64)
    prev, tgt = np.zeros((len(rows), m), np.int64), np.full((len(rows), m), -100, np.int64)
    for i, (f, flag, out) in enumerate(rows):
        for j, w in enumerate(f):
            g[i, j, :len(w)] = w
        fl[i, :len(flag)] = flag
        prev[i, 0] = VID["BOS"]
        prev[i, 1:len(out)] = out[:-1]
        tgt[i, :len(out)] = out
    return g, fl, prev, tgt


def producer(seed, q, size):
    mk, rng = data.Maker(seed), random.Random(seed)
    while True:
        rows = []
        while len(rows) < size * 16:
            r = encode(*mk.one(), rng)
            if r:
                rows.append(r)
        rows.sort(key=lambda r: len(r[0]))
        batches = [collate(rows[i:i + size]) for i in range(0, len(rows), size)]
        rng.shuffle(batches)
        for b in batches:
            q.put(b)


@torch.no_grad()
def greedy(model, text, tracks=()):
    ws = words(text)
    if not ws:
        return []
    known = {w for t in tracks for w, _, _ in words(t)}
    g, fl, _, _ = collate([([features(w) for w, _, _ in ws], [int(w in known) for w, _, _ in ws], [0])])
    mem, mask = model.encode(torch.from_numpy(g), torch.from_numpy(fl))
    prev = [VID["BOS"]]
    for _ in range(MAXOUT - 1):
        lg = model.decode(mem, mask, torch.tensor([prev]))[0, -1]
        want_ptr = prev[-1] == VID["PTR"] or (len(prev) > 1 and prev[-2] == VID["PTR"])
        if want_ptr:
            lg[:V] = -1e9
            if prev[-1] >= V:
                lg[V:prev[-1]] = -1e9
        else:
            lg[V:] = -1e9
        t = int(lg.argmax())
        if t == VID["EOS"]:
            break
        prev.append(t)
    out, i = [], 1
    while i < len(prev):
        if prev[i] == VID["PTR"] and i + 2 < len(prev):
            out.append(f"[{text[ws[prev[i + 1] - V][1]:ws[prev[i + 2] - V][2]]}]")
            i += 3
        else:
            out.append(VOCAB[prev[i]])
            i += 1
    return out


SKIP = re.compile(r"^(the|my|that|this|those) ")


def same(got, want):
    """Exact match, apart from a leading "my" or "the" inside a track name."""
    f = lambda s: [SKIP.sub("", x.lower().strip("[]")) for x in re.findall(r"\[[^\]]*\]|\S+", s.replace("{", "[").replace("}", "]"))]
    return f(got) == f(want)


def score(model, which="dev", verbose=True):
    model.eval()
    rows = [l.split("=>") for l in (HERE / f"eval/{which}.txt").read_text().splitlines() if "=>" in l and l[0] != "#"]
    ok = 0
    for text, want in rows:
        got = " ".join(greedy(model, text.strip()))
        good = same(got, want.strip())
        ok += good
        if verbose and not good:
            print(f"  x {text.strip()}\n      want {want.strip()}\n      got  {got}")
    print(f"{which}: {ok}/{len(rows)}", flush=True)
    model.train()
    return ok / len(rows)


def save(model):
    """Weights as 8-bit numbers with one scale per row, after a JSON header."""
    head, blobs, off = {"dim": DIM, "heads": HEADS, "ff": FF, "enc": ENC, "dec": DEC, "buckets": BUCKETS, "grams": GRAMS,
                        "maxsrc": MAXSRC, "maxout": MAXOUT, "vocab": VOCAB, "tensors": {}}, [], 0
    for name, p in model.state_dict().items():
        a = p.detach().numpy().astype(np.float32)
        if a.ndim == 1:
            raw, kind = a.tobytes(), "f32"
        else:
            s = np.maximum(np.abs(a).max(1, keepdims=True), 1e-8) / 127
            raw, kind = s.astype(np.float32).tobytes() + np.round(a / s).astype(np.int8).tobytes(), "i8"
        raw += b"\0" * (-len(raw) % 4)
        head["tensors"][name] = {"shape": list(a.shape), "kind": kind, "at": off}
        blobs.append(raw)
        off += len(raw)
    h = json.dumps(head).encode()
    h += b" " * (-len(h) % 4)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_bytes(b"AUT1" + struct.pack("<I", len(h)) + h + b"".join(blobs))


def main():
    ckpt = HERE / "autio.pt"
    model = Autio()
    if "--eval" in sys.argv:
        model.load_state_dict(torch.load(ckpt))
        score(model, sys.argv[-1] if sys.argv[-1] in ("dev", "test") else "dev")
        return
    steps = int(sys.argv[1]) if len(sys.argv) > 1 else 14000
    torch.manual_seed(7)
    torch.set_num_threads(3)
    print(f"{sum(p.numel() for p in model.parameters()):,} numbers to learn, {V} meaning words", flush=True)
    opt = torch.optim.AdamW(model.parameters(), lr=1e-3, weight_decay=0.02, betas=(0.9, 0.98))
    peak, warm = 1.6e-3, 400
    if "--more" in sys.argv:  # a few thousand steps on top of the last training, after adding patterns
        model.load_state_dict(torch.load(ckpt))
        peak = 5e-4
    q = mp.Queue(60)
    kids = [mp.Process(target=producer, args=(100 + i, q, 96), daemon=True) for i in range(2)]
    for k in kids:
        k.start()
    avg = {k: v.clone() for k, v in model.state_dict().items()}
    t0, run = time.time(), None
    for step in range(1, steps + 1):
        lr = peak * min(step / warm, max(0.02, 0.5 * (1 + np.cos(np.pi * step / steps))))
        for gr in opt.param_groups:
            gr["lr"] = lr
        g, fl, prev, tgt = (torch.from_numpy(x) for x in q.get())
        mem, mask = model.encode(g, fl)
        lg = model.decode(mem, mask, prev)
        loss = F.cross_entropy(lg.flatten(0, 1), tgt.flatten(), ignore_index=-100)
        opt.zero_grad()
        loss.backward()
        nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        opt.step()
        with torch.no_grad():
            for k, v in model.state_dict().items():
                avg[k].lerp_(v, 0.002)
        run = loss.item() if run is None else 0.98 * run + 0.02 * loss.item()
        if step % 500 == 0:
            print(f"{step} loss {run:.4f} {time.time() - t0:.0f}s", flush=True)
        if step % 2000 == 0 or step == steps:
            best = Autio()
            best.load_state_dict(avg)
            score(best, verbose=step == steps)
            torch.save(avg, ckpt)
    save(best)  # only at the end, so the app never picks up a half-trained model
    for k in kids:
        k.terminate()


if __name__ == "__main__":
    main()
