"""Inference for the street-trained detector. Keep aligned with demo/street13.mjs."""
from adaptive_eval import propose, refine
from cone_eval import project
from mobile_metrics import decode

POLICY = dict(side=256, cuts=[0.66, 0.76, 0.64, 0.7], hint=0.6, threshold=0.68,
              budget=500, shop_min=0.08, votes=1)


def landmarks(p, votes, grid, policy):
    w, h = p["box"][2:]
    if p["label"] == "entrance":
        return votes >= min(policy["votes"], .25*grid*grid*w*h)
    if p["label"] == "storefront":
        return min(w, h) >= policy["shop_min"] or p["score"] >= .70
    return True


def predict(image, infer, meta, policy=POLICY):
    if meta["side"] != policy["side"] or meta["thresholds"] != policy["cuts"]:
        raise ValueError("Graph and policy disagree")
    grid = meta["side"]//8
    raw = infer(image, return_raw=True)
    full = decode(raw, policy["cuts"], grid, accept=lambda *args: landmarks(*args, policy))
    crop = propose(raw, grid=grid, hint=policy["hint"])
    if crop is None:
        return full, None
    w, h = image.size
    u, v, s = crop
    found = infer(image, (u*w, v*h, (u+s)*w, (v+s)*h))
    return refine(full, project(found, u, v, s), policy), crop
