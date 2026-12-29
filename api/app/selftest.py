# -*- coding: utf-8 -*-
"""在临时工作区验证充电器与旧移动电源的生成、复核和交付流程。"""

import os
import tempfile
import time
from contextlib import closing
from io import BytesIO
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

from fastapi.testclient import TestClient
from openpyxl import load_workbook
from PIL import Image, ImageChops, ImageStat

from app import db, main as server
from app.content import DE_BULLETS, DE_TITLE, US_BULLETS, US_BULLETS_BAD, US_TITLE
from app.rules import check_copy


def headers(user="chen"):
    return {"X-Demo-User": user}


def post(client, path, data=None, *, user="chen", expected=200):
    response = client.post(path, headers=headers(user), json=data)
    assert response.status_code == expected, (path, response.status_code, response.text)
    return response.json()


def generate(client, path):
    post(client, f"{path}/generate")
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        body = client.get(path, headers=headers()).json()
        status = body["task"]["status"]
        if status != "generating":
            assert status == "ready_to_edit", (status, body["cards"])
            return body
        time.sleep(0.05)
    raise AssertionError(f"{path} 生成超时")


def current(body, kind):
    cards = [c for c in body["cards"] if c["type"] == kind and c["status"] == "ready"]
    assert len(cards) == 1, (kind, cards)
    return cards[0]


def assert_no_edit(before, after, files):
    for name in ("cards", "flow_events", "usages"):
        assert after[name] == before[name], name
    for name in ("model_cost", "partial_edit_count"):
        assert after["task"][name] == before["task"][name], name
    assert set(db.FILES.iterdir()) == files


def check_scene_options(client, path, body):
    image = current(body, "image")
    original = image["payload"]
    file_set = set(db.FILES.iterdir())
    options_path = f"{path}/scene-options"
    params = {"card_id": image["id"]}
    response = client.get(options_path, headers=headers(), params=params)
    assert response.status_code == 200, response.text
    options = response.json()
    assert options["card_id"] == image["id"]
    assert options["current_variant"] == original["variant"] == 0
    assert {item["variant"]: item["label"] for item in options["options"]} == {0: "桌面设备", 1: "假日出行", 2: "办公桌"}

    previews = {}
    for option in options["options"]:
        result = client.get(option["url"], headers=headers())
        assert result.status_code == 200, result.status_code
        assert result.headers["content-type"].startswith("image/jpeg")
        previews[option["variant"]] = result.content
    assert len(set(previews.values())) == 3
    mismatched = client.get(options_path, headers=headers(), params={"card_id": current(body, "copy")["id"]})
    assert mismatched.status_code == 409, mismatched.text
    denied = client.get(options_path, headers=headers("lin"), params=params)
    assert denied.status_code == 403, denied.text
    assert_no_edit(body, client.get(path, headers=headers()).json(), file_set)

    choice = {"action": "change_bg", "target": "scene", "variant": 2, "base_card_id": image["id"], "message": "选办公桌场景"}
    post(client, f"{path}/partial", {**choice, "variant": 3}, expected=422)
    changed = post(client, f"{path}/partial", choice)
    updated = current(changed, "image")
    assert updated["payload"]["variant"] == 2
    assert updated["payload"]["hero"] == original["hero"]
    assert updated["payload"]["scene"]["overlay"] == original["scene"]["overlay"]
    assert current(changed, "copy") == current(body, "copy")
    assert updated["version"] == image["version"] + 1
    assert len(changed["usages"]) == len(body["usages"]) + 1
    assert changed["flow_events"][-1]["payload"]["previous_card_id"] == image["id"]
    assert changed["flow_events"][-1]["payload"]["card_id"] == updated["id"]

    # The downloaded scene should match the selected candidate, including its caption.
    new_scene = client.get(f"/v1/files/{updated['payload']['scene']['file_id']}")
    assert new_scene.status_code == 200
    with Image.open(BytesIO(previews[2])) as preview, Image.open(BytesIO(new_scene.content)) as saved:
        assert preview.format == "JPEG" and max(preview.size) < max(saved.size)
        resized = saved.convert("RGB").resize(preview.size, Image.Resampling.LANCZOS)
        error = ImageStat.Stat(ImageChops.difference(preview.convert("RGB"), resized)).mean
        assert max(error) < 8, error

    after_files = set(db.FILES.iterdir())
    assert len(after_files - file_set) == 1
    post(client, f"{path}/partial", {**choice, "variant": 1}, expected=409)
    assert client.get(options_path, headers=headers(), params=params).status_code == 409
    latest_choice = {**choice, "base_card_id": updated["id"]}
    assert_no_edit(changed, post(client, f"{path}/partial", latest_choice), after_files)
    typed = {"action": "change_bg", "target": "scene", "instruction": "换成办公桌场景"}
    assert_no_edit(changed, post(client, f"{path}/partial", typed), after_files)
    return changed


def check_power_bank(client):
    bad = check_copy("amazon_us", US_TITLE, US_BULLETS_BAD, True)
    assert bad, "坏文案应该被规则拦住"
    assert check_copy("amazon_us", US_TITLE, US_BULLETS, True) == []
    assert check_copy("amazon_de", DE_TITLE, DE_BULLETS, True) == []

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
    body = generate(client, f"/v1/tasks/{task_id}")
    types = [c["type"] for c in body["cards"]]
    assert "copy" in types and "image" in types and "auto_review" in types
    review = next(c for c in body["cards"] if c["type"] == "auto_review")
    assert review["payload"]["passed"] is True
    assert body["task"]["model_cost"] > 0 and review["payload"]["retries"]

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
    assert decision.json()["task"]["first_pass"] is False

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
    body = generate(client, f"/v1/tasks/{local_id}")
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


def check_charger(client):
    illustrations = set()
    for name in ("hero", "scene", "office", "travel", "error"):
        preview = client.get(f"/v1/illustrations/charger-{name}.jpg")
        assert preview.status_code == 200 and preview.headers["content-type"] == "image/jpeg"
        with Image.open(BytesIO(preview.content)) as frame:
            assert frame.size == (600, 600)
        illustrations.add(preview.content)
    assert len(illustrations) == 5
    assert client.get("/v1/illustrations/charger-unknown.jpg").status_code == 404

    product = client.get("/v1/bootstrap").json()["product"]
    assert product["sku"] == "CH-03-BK"
    created = post(client, "/v1/tasks", {"sku": product["sku"], "text": "制作美国站标题、五点、长描述和场景图"})
    task_id = created["task"]["id"]
    assert not created["flow_events"]
    path = f"/v1/tasks/{task_id}"
    post(client, f"{path}/generate", expected=400)
    post(client, f"{path}/facts/power/confirm", {"choice": "spec"})
    fact_reply = "按规格书 65W，缺失项不提及"
    confirmed = post(client, f"{path}/facts/missing/confirm", {"choice": "omit", "message": fact_reply})
    assert confirmed["pending_facts"] == 0
    fact_events = confirmed["flow_events"]
    assert [item["name"] for item in fact_events] == ["fact_conflict_confirm"]
    assert fact_events[0]["payload"]["message"] == fact_reply
    facts = {f["name"]: f for f in confirmed["facts"]}
    assert facts["power"]["value"] == "65W"
    assert all(facts[key]["forbid"] for key in ("shared_power", "package_list", "certification"))

    body = check_scene_options(client, path, generate(client, path))
    assert not body["blocking_issues"]
    draft = current(body, "copy")["payload"]
    assert draft["first_draft"]["issues"] and draft["retries"]
    assert "65W" in draft["bullets"][0]["text"] and "USB-C1" in draft["bullets"][0]["text"]
    assert "alone" in draft["bullets"][0]["text"]
    ports = draft["bullets"][1]["text"].lower()
    assert "two usb-c" in ports and "one usb-a" in ports
    assert all("cable included" not in item["text"].lower() for item in draft["bullets"])
    image = current(body, "image")["payload"]
    assert "65W" in image["scene"]["overlay"] and "USB-C1" in image["scene"]["overlay"]
    for kind in ("hero", "scene"):
        photo = client.get(f"/v1/files/{image[kind]['file_id']}")
        assert photo.status_code == 200 and photo.headers["content-type"].startswith("image/")

    # 更改局部后，单口条件缺失或凭空赠线都不能沿用旧审核结论。
    rewrite = {"action": "rewrite", "target": "bullet:1"}
    previous = current(body, "copy")
    for claim in (
        "OUTPUT: Up to 65W.",
        "OUTPUT: Up to 65W on USB-C1 alone. Cable included.",
        "OUTPUT: Three USB-C ports deliver 65W each at the same time.",
    ):
        edited = post(client, f"{path}/partial", {**rewrite, "instruction": claim})
        assert any(item["target"] == "bullet:1" for item in edited["blocking_issues"])
        assert not current(edited, "auto_review")["payload"]["passed"]
        post(client, f"{path}/review/submit", expected=409)
        previous = current(edited, "copy")
    command = {**rewrite, "instruction": "精简这条", "message": "精简第 1 条"}
    edited = post(client, f"{path}/partial", command)
    revised = current(edited, "copy")
    change_event = edited["flow_events"][-1]
    assert change_event["name"] == "partial_edit"
    assert change_event["payload"] == {
        "action": "rewrite", "target": "bullet:1", "card_id": revised["id"], "previous_card_id": previous["id"],
        "user": "chen", "message": "精简第 1 条", "cost": 0.18,
    }
    diff = revised["payload"]["diff"]
    assert diff["before"] == previous["payload"]["bullets"][0]["text"]
    assert diff["after"] == revised["payload"]["bullets"][0]["text"]
    assert revised["payload"]["bullets"][0] != draft["bullets"][0]
    assert revised["payload"]["bullets"][1:] == draft["bullets"][1:]
    assert current(edited, "image")["payload"] == image and not edited["blocking_issues"]
    files_after_edit = set(db.FILES.iterdir())
    assert_no_edit(edited, post(client, f"{path}/partial", {**command, "base_card_id": revised["id"]}), files_after_edit)

    post(client, f"{path}/review/submit")
    params = {"card_id": current(edited, "image")["id"]}
    assert client.get(f"{path}/scene-options", headers=headers(), params=params).status_code == 409
    post(client, f"{path}/review", {"action": "pass"}, expected=403)
    post(client, f"{path}/review", {"action": "reject"}, user="lin", expected=400)
    reason = {"action": "reject", "reason_code": "tone", "note": "场景改成节日布置"}
    rejected = post(client, f"{path}/review", reason, user="lin")
    assert rejected["task"]["status"] == "ready_to_edit"
    post(client, f"{path}/export", {"channel": "xlsx"}, expected=409)
    changed = post(client, f"{path}/partial", {"action": "change_bg", "target": "scene", "instruction": "换节日背景"}, user="zhou")
    assert current(changed, "copy")["id"] == revised["id"]
    assert current(changed, "image")["payload"]["variant"] == 1
    updated_image = current(changed, "image")["payload"]
    assert updated_image["hero"] == image["hero"] and updated_image["scene"]["file_id"] != image["scene"]["file_id"]
    post(client, f"{path}/review/submit")
    approved = post(client, f"{path}/review", {"action": "pass"}, user="lin")
    assert approved["task"]["first_review_result"] == "reject"
    assert approved["task"]["first_pass"] is False
    final = post(client, f"{path}/finalize")
    assert final["task"]["status"] == "finalized"

    response = client.post(f"{path}/export", headers=headers(), json={"channel": "xlsx"})
    assert response.status_code == 200, response.status_code
    history = client.get(path, headers=headers()).json()["flow_events"]
    assert [item["id"] for item in history] == sorted(item["id"] for item in history)
    assert change_event in history
    assert [item["name"] for item in history][-7:] == [
        "review_submit", "review_action", "partial_edit", "review_submit", "review_action", "content_finalize", "content_export",
    ]
    assert history[-1]["payload"]["channel"] == "xlsx"
    workbook = load_workbook(BytesIO(response.content), read_only=True)
    assert "定稿图片" in workbook.sheetnames
    with ZipFile(BytesIO(response.content)) as archive:
        assert len([name for name in archive.namelist() if name.startswith("xl/media/")]) == 2
    columns, values = workbook["Listing"].values
    listing = dict(zip(columns, values))
    assert listing["sku"] == body["task"]["sku"] and listing["site"] == "amazon_us"
    assert listing["title"] == revised["payload"]["title"]
    assert listing["description"] == revised["payload"]["description"]
    for item in revised["payload"]["bullets"]:
        assert listing[f"bullet{item['index']}"] == item["text"]
    evidence = {label: value for label, value, *_ in workbook["商品依据"].values}
    assert evidence[facts["power"]["label"]] == "65W"
    assert evidence[facts["package_list"]["label"]] == "本次不提及"
    workbook.close()

    for kind in ("localize", "refresh_image"):
        followup = post(client, "/v1/tasks", {"task_type": kind, "source_task_id": task_id})
        assert followup["pending_facts"] == 0
        assert {f["name"]: f["value"] for f in followup["facts"]} == {k: f["value"] for k, f in facts.items()}
        target = f"/v1/tasks/{followup['task']['id']}"
        generated = generate(client, target)
        assert not generated["blocking_issues"]
        copy = current(generated, "copy")["payload"]
        if kind == "localize":
            assert generated["task"]["site"] == "amazon_de"
            assert "Ladegerät" in copy["title"]
            assert all(word in copy["description"] for word in ("65W", "USB-C1", "allein"))
            assert not any(call["node"] == "image" for call in generated["usages"])
        else:
            assert copy["bullets"] == revised["payload"]["bullets"]
            assert not any(call["node"] == "copy" for call in generated["usages"])
            assert current(generated, "image")["payload"]["scene"]["file_id"]
            post(client, f"{target}/partial", {**rewrite, "instruction": "精简"}, expected=409)

    session = client.get("/v1/report", headers=headers("zhao")).json()["session"]
    row = next(item for item in session["tasks"] if item["id"] == task_id)
    assert row["rejections"] and row["initial"] != row["latest"]
    assert row["cost"] == round(sum(call["cost"] for call in row["calls"]), 2)
    assert session["cost_per_qualified"] == round(session["total_cost"] / session["qualified"], 2)


def main():
    with tempfile.TemporaryDirectory(prefix="lingxing-test-") as root:
        data = Path(root)
        env = {"LX_DB": str(data / "selftest.db"), "LX_FAST": "1"}
        with (
            patch.dict(os.environ, env),
            patch.object(db, "_CON", None),
            patch.object(db, "_READY", False),
            patch.object(db, "FILES", data / "files"),
            patch.object(server, "DATA", data),
            closing(db.connect()),
            TestClient(server.app) as client,
        ):
            health = client.get("/v1/health").json()
            assert health["ok"]
            check_charger(client)
            check_power_bank(client)
            print("SELFTEST OK", health["graph"])


if __name__ == "__main__":
    main()
