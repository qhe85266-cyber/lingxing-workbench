# -*- coding: utf-8 -*-
"""跑通 V3 主链路：确认冲突、生成、局部修改、审核、定稿、导出、本地化。"""

import os
import tempfile
import time
from pathlib import Path

os.environ["LX_FAST"] = "1"
os.environ["LX_DB"] = str(Path(tempfile.mkdtemp()) / "selftest.db")

from fastapi.testclient import TestClient

from app.main import app
from app.rules import check_copy
from app.content import DE_BULLETS, DE_TITLE, US_BULLETS, US_TITLE


def headers(user="chen"):
    return {"X-Demo-User": user}


def main():
    bad = check_copy("amazon_us", US_TITLE, __import__("app.content", fromlist=["US_BULLETS_BAD"]).US_BULLETS_BAD, True)
    assert bad, "坏文案应该被规则拦住"
    assert check_copy("amazon_us", US_TITLE, US_BULLETS, True) == []
    assert check_copy("amazon_de", DE_TITLE, DE_BULLETS, True) == []

    client = TestClient(app)
    health = client.get("/v1/health").json()
    assert health["ok"]

    denied = client.post("/v1/tasks/task/generate", headers=headers("zhou"))
    # 任务还不存在也会先被角色拦住，或者 404。美工不能开始生成。
    assert denied.status_code in (403, 404, 409)

    created = client.post(
        "/v1/tasks",
        headers=headers(),
        json={"text": "给这个 SKU 做一套美国站 Listing。", "sku": "VL-PB10K", "task_type": "new_listing"},
    )
    assert created.status_code == 200, created.text
    task_id = created.json()["task"]["id"]
    early = client.post(f"/v1/tasks/{task_id}/generate", headers=headers())
    assert early.status_code == 400

    client.post(f"/v1/tasks/{task_id}/facts/power/confirm", headers=headers(), json={"choice": "spec"})
    client.post(f"/v1/tasks/{task_id}/facts/certification/confirm", headers=headers(), json={"choice": "omit"})
    started = client.post(f"/v1/tasks/{task_id}/generate", headers=headers())
    assert started.status_code == 200, started.text

    status = ""
    body = {}
    for _ in range(80):
        body = client.get(f"/v1/tasks/{task_id}", headers=headers()).json()
        status = body["task"]["status"]
        if status == "ready_to_edit":
            break
        time.sleep(0.1)
    assert status == "ready_to_edit", status
    types = [c["type"] for c in body["cards"]]
    assert "copy" in types and "image" in types and "auto_review" in types
    review = next(c for c in body["cards"] if c["type"] == "auto_review")
    assert review["payload"]["passed"] is True
    assert body["task"]["model_cost"] > 3

    edited = client.post(
        f"/v1/tasks/{task_id}/partial",
        headers=headers(),
        json={"action": "rewrite", "target": "bullet:3", "instruction": "TWO DEVICES AT ONCE: One USB-C and one USB-A port charge a phone and a tablet together."},
    )
    assert edited.status_code == 200, edited.text
    bg = client.post(
        f"/v1/tasks/{task_id}/partial",
        headers=headers("zhou"),
        json={"action": "change_bg", "target": "scene"},
    )
    assert bg.status_code == 200, bg.text

    blocked = client.post(f"/v1/tasks/{task_id}/review", headers=headers(), json={"action": "pass"})
    assert blocked.status_code == 403

    submitted = client.post(f"/v1/tasks/{task_id}/review/submit", headers=headers())
    assert submitted.json()["task"]["status"] == "in_review"
    locked = client.post(
        f"/v1/tasks/{task_id}/partial",
        headers=headers(),
        json={"action": "rewrite", "target": "bullet:3", "instruction": "NOPE"},
    )
    assert locked.status_code == 409

    bullet = "CHARGE TWO DEVICES: One USB-C and one USB-A, checked by the reviewer."
    decision = client.post(
        f"/v1/tasks/{task_id}/review",
        headers=headers("lin"),
        json={"action": "revise_pass", "bullet_index": 3, "text": bullet},
    )
    assert decision.status_code == 200, decision.text
    assert decision.json()["task"]["status"] == "approved"
    assert decision.json()["task"]["first_pass"] is True

    final = client.post(f"/v1/tasks/{task_id}/finalize", headers=headers())
    assert final.json()["task"]["status"] == "finalized"
    pushed = client.post(f"/v1/tasks/{task_id}/export", headers=headers(), json={"channel": "erp"})
    assert pushed.status_code == 200, pushed.text
    assert pushed.json()["draft_id"].startswith("LX-")
    exported = client.get(f"/v1/tasks/{task_id}", headers=headers()).json()
    assert exported["task"]["status"] == "exported"

    local = client.post(
        "/v1/tasks",
        headers=headers(),
        json={
            "text": "把已定稿的内容按德国站本地化，不要直译。",
            "task_type": "localize",
            "source_task_id": task_id,
        },
    )
    assert local.status_code == 200, local.text
    local_id = local.json()["task"]["id"]
    assert local.json()["pending_facts"] == 0
    gen = client.post(f"/v1/tasks/{local_id}/generate", headers=headers())
    assert gen.status_code == 200, gen.text
    for _ in range(80):
        body = client.get(f"/v1/tasks/{local_id}", headers=headers()).json()
        if body["task"]["status"] == "ready_to_edit":
            break
        time.sleep(0.1)
    assert body["task"]["status"] == "ready_to_edit"
    assert body["task"]["site"] == "amazon_de"
    copy = next(c for c in body["cards"] if c["type"] == "copy")
    assert "Schnellladen" in copy["payload"]["title"] or "Powerbank" in copy["payload"]["title"]
    assert copy["payload"]["tier"] == "strong"

    report = client.get("/v1/report", headers=headers("zhao")).json()
    assert report["sets"] == 25
    assert abs(report["avg_minutes"] - 20) < 0.2
    assert abs(report["first_pass_rate"] - 0.8) < 0.001
    assert abs(report["model_cost_down"] - 0.35) < 0.01
    assert report["comprehensive_down"] == 0.30
    assert report["delivery_down"] == 0.20

    expert = client.post(
        "/v1/experts",
        headers=headers(),
        json={"name": "岚川语气复核", "duties": ["核对卖点顺序"], "sop": "快充必须放在第一条。"},
    )
    assert expert.status_code == 200
    print("SELFTEST OK", health["graph"])


if __name__ == "__main__":
    main()
